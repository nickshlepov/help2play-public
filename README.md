# Help2Play

Help2Play is a free, private community exchange where families pass on outgrown youth soccer cleats to other families. There is no money, no pricing and no shipping. The giving family chooses who receives a pair, and the two families meet in person at a club practice or another public place.

This repository holds the web application: **Help2Play 1.0, Pilot 1**, live at [help2play.ca](https://help2play.ca) since December 1, 2026. It is operated by Premier Training Limited.

**Who built it.** Help2Play was designed and led by Nick Shlepov, from the idea and product decisions to safety rules, testing and launch. The code was built by directing AI coding agents, with every change reviewed, tested and verified on the live site.

> **Public source, not open source.** This code is published so people can see how Help2Play is built. It is proprietary and not licensed for copying, reuse or redistribution. See [LICENSE](LICENSE). This repository is a snapshot of the production code; pull requests and issues are not accepted. The full development history is kept in a private repository and is available on request.

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [npm scripts](#npm-scripts)
- [Project structure](#project-structure)
- [Database and migrations](#database-and-migrations)
- [Scheduled jobs](#scheduled-jobs)
- [Integrations](#integrations)
- [Safety and moderation](#safety-and-moderation)
- [Administration](#administration)
- [How it was tested](#how-it-was-tested)
- [Deployment](#deployment)
- [Security](#security)
- [Contributing](#contributing)

---

## Features

- **Sign-in with a six-digit email code**, with no password. The same flow serves new and returning members, and an account is created on first sign-in.
- **Profile:** first and last name (both required), an optional 10-digit phone number, and adult consent. The member's club is set by the server.
- **Listings:** size (Youth `Y`, Men's `M`, Women's `W`), condition, brand, notes, handover methods (weekday practice, weekend practice, public place) and one photo. Every photo is checked automatically before it is saved.
- **Requests:** a requester sends a short message and confirms the Safety Notice. The giver then accepts or declines. Accepting one request automatically declines the others for that pair. Rate limits apply, and a member can't request the same pair twice.
- **Private messaging:** each request has its own conversation, with realtime updates and unread indicators. Contact details are blocked until a request is accepted.
- **Handover lifecycle:** both families confirm the handover. If only one family confirms, the exchange completes automatically after 72 hours.
- **Personal invitation links** (`/i/A000NN`) with referral attribution and a welcome pop-up.
- **Reporting** of listings, photos and messages. A listing reported by three members is hidden automatically.
- **Admin area** protected by MFA: a report queue, moderation decisions (warning, suspension, ban), restriction management and an append-only audit log.
- **Self-service account deletion.** Exchange history is kept with the member's personal details removed.
- **Inactivity sign-out** after 8 hours.

**Statuses** (don't add new ones without a migration and a review):

- Listings: `draft`, `available`, `reserved`, `completed`, `withdrawn`
- Reservations: `pending`, `accepted`, `declined`, `cancelled`, `completed`, `expired`

---

## Tech stack

| Area | Technology |
|---|---|
| Framework | [Next.js](https://nextjs.org) 16 (App Router), React 19, TypeScript 5 |
| Styling | Tailwind CSS 4 |
| Content | Markdown in `content/`, rendered with `react-markdown` and `remark-gfm` |
| Backend | [Supabase](https://supabase.com): Postgres, Auth, Storage, Realtime, `pg_cron` |
| Hosting | [Vercel](https://vercel.com) (Pro plan, needed for the 15-minute cron) |
| Email | [Brevo](https://www.brevo.com): transactional API for app emails, and SMTP for Supabase Auth emails |
| Photo safety | Google Cloud Vision (Safe Search and Face Detection) |
| Image processing | `sharp` |
| Text safety | `@2toad/profanity` plus project rules in `lib/text-safety/validator.ts` |
| Linting | ESLint 9 with `eslint-config-next` |

> **Next.js 16 note:** this version has breaking changes compared with earlier releases. See `AGENTS.md`, and read the guides in `node_modules/next/dist/docs/` before changing framework-level code.

---

## Architecture

```
Browser
  │ HTTPS
  ▼
Vercel ── Next.js app (pages + API routes) ── Vercel Cron (every 15 min)
  │              │                 │
  │              │                 └──► Google Cloud Vision (photo checks)
  │              └──► Brevo API (app emails)
  ▼
Supabase
  • Auth: email OTP, admin MFA, bans ──► Brevo SMTP (auth emails)
  • Postgres: RLS on every table, trusted SECURITY DEFINER functions, triggers
  • pg_cron: database jobs
  • Storage: private bucket "cleat-photos" (signed URLs)
  • Realtime: conversation updates
```

### Trusted write pattern

Browsers never write user-authored text straight to the database. All of these operations go through `app/api/text-safety/route.ts`:

- `profile`
- `listing-draft` and `listing-update`
- `request`, `message`, `accept`, `decline`, `withdraw` and `release`

For each operation, the route does three things in order:

1. It takes the member's ID from the verified Supabase session. It never reads the ID from the request body.
2. It runs the shared text-safety validator.
3. It calls a `trusted_*` database function through the server-only service-role client.

Direct insert and update paths on listings and messages are revoked in the database by migration 97. **Do not reintroduce direct browser writes.**

Two server clients are used:

- `lib/supabase/server.ts` is the session client, using cookies.
- `lib/supabase/admin.ts` is the service-role client. It is marked `server-only` and must never be imported into a client component.

---

## Getting started

### Prerequisites

- **Node.js 22 or later.** Next.js 16 needs Node 20.9 or later, and the text-safety test runner uses `--experimental-strip-types`, which needs Node 22.6 or later.
- npm (the repository uses `package-lock.json`).
- Access to a Supabase project, a Brevo account and a Google Cloud service account with the Vision API enabled. Use a development or staging project, never production, for local work.

### Install and run

```bash
git clone <repository-url> help2play
cd help2play
npm ci
cp .env.example .env.local   # then fill in the values (see below)
npm run dev
```

Open http://localhost:3000.

On Windows PowerShell, use `npm.cmd` in place of `npm` if script execution policy blocks `npm`.

`supabase/config.toml` is for the local Supabase CLI only. Production Auth settings, such as code length and expiry, rate limits and email templates, are set in the Supabase dashboard and may differ from this file.

---

## Environment variables

Copy `.env.example` to `.env.local` for local development. Set the same variables in the Vercel project settings for production. `.env*` files are git-ignored. **Never commit values.**

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL for the browser and session clients |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase publishable (anon) key |
| `SUPABASE_URL` | Server only | Supabase project URL for the service-role client |
| `SUPABASE_SECRET_KEY` | Server only | Supabase service-role secret key |
| `BREVO_API_KEY` | Server only | Brevo transactional email API |
| `GOOGLE_CLOUD_VISION_CREDENTIALS` | Server only | Google service-account JSON, as one string (`client_email`, `private_key`, optional `token_uri`) |
| `CRON_SECRET` | Server only | Bearer token required by the cron route |
| `NEXT_PUBLIC_SITE_URL` | Public | Site base URL, used for links in emails |
| `ADMIN_ALERT_EMAILS` | Server only | Comma-separated recipients of urgent safety-report alerts (falls back to the admin mailbox) |
| `ADMIN_BOOTSTRAP_USER_IDS` | Server only | Comma-separated Supabase user IDs allowed to reach the admin MFA step (admin rights still need `help2play_admin_users` and MFA) |

Supabase Auth's SMTP settings (sending through Brevo) are configured in the Supabase dashboard, not in this repository.

---

## npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |
| `npm run test:text-safety` | Run the text-safety tests (`tests/text-safety.test.mjs`, Node's built-in test runner) |
| `npm run cleanup:listing-photos` | Manual run of the photo cleanup queue against the project in `.env.local` (`-- --dry-run` to preview) |
| `npm run reconcile:listing-photos` | Find orphan Storage photos and quarantine them (`-- --dry-run`, `-- --restore-recent`, `-- --restore-all`) |

The two photo scripts use the service-role key and act on whichever project `.env.local` points to. Always use `--dry-run` first. Routine cleanup is done by the scheduled job, so there is no need to run these by hand.

---

## Project structure

```
app/
  page.tsx                  Home: browse listings, filters
  listings/[id]/            Listing detail, request, report
  offer/                    Create a listing
  account/                  My Account: listings, requests, conversations, handover, deletion
  profile/                  Edit profile, email change
  login/                    Six-digit code sign-in
  i/[code]/                 Invitation link handler
  auth/                     Auth callback and email-change confirmation routes
  admin/                    Admin home, reports, restrictions, MFA setup and challenge
  about/ faq/ contact/ privacy-policy/ terms-of-use/ safety-notice/
  api/
    text-safety/            Trusted user writes (see Architecture)
    listing-photos/         Photo upload, processing and Vision check
    notifications/          "New request" email; notifications/accepted: "Request accepted" email
    reports/                Submit a report; reporter's own markers
    admin/                  Report queue, moderation decisions, restriction list (MFA required)
    restrictions/           Restriction list and Lift / Change expiry (MFA required)
    account/                Account deletion; restriction status
    listings/[id]/snapshot/ Listing snapshot
    cron/listing-photo-cleanup/  Scheduled photo cleanup
components/                 Header, footer, session timeout, dialogs; account/, admin/, listings/
content/                    about.md, faq.md, legal/ (privacy policy, terms of use, safety notice)
lib/
  admin/                    MFA/admin authorisation, audit log helper
  auth/                     Safe redirect helper
  listings/constants.ts     Conditions, handover options, sizes
  notifications/            Email interface
  providers/brevo.ts        Brevo implementation (all app email goes through here)
  supabase/                 Server (session) and admin (service-role) clients
  text-safety/validator.ts  Shared text-safety rules
scripts/                    Photo cleanup and orphan reconciliation tools
supabase/
  config.toml               Local CLI configuration only
  migrations/               Baseline + numbered migrations (see below)
  schemas/                  Declarative export of the baseline schema only
tests/                      text-safety.test.mjs
vercel.json                 Cron schedule
```

The route `app/api/moderation-decisions/` is an older copy of the admin decision route. The admin interface calls `app/api/admin/moderation-decisions/`.

---

## Database and migrations

### Layout

```
supabase/migrations/
  20261111152212_remote_schema.sql   Baseline: full schema pulled on 2026-11-11
  74_ENFORCE_HELP2PLAY_LEGAL_ACKNOWLEDGEMENTS.sql
  ...
  97_CLOSE_DIRECT_TEXT_WRITE_BYPASSES.sql
```

- **Baseline:** `20261111152212_remote_schema.sql` holds the core tables, functions, RLS policies, triggers and the reservation auto-completion job.
- **Numbered migrations 74 to 97** (24 files). **All have been applied to the production database.** They are history, not pending work.
- `supabase/schemas/` reflects the **baseline only**. It does not contain the objects added by migrations 74 to 97, so don't use it as the current schema.

| Range | Topic |
|---|---|
| 74–75 | Legal acknowledgement ledger; consent-aware request and accept functions |
| 76 | Personal invitation codes and referral attribution |
| 77–85 | Reporting, admin foundation, moderation decisions, restrictions enforcement, listing removal |
| 86, 96 | Profile validation: phone normalisation, mandatory last name |
| 87–89, 97 | Text safety: rejection log (90-day retention), trusted write functions, direct-write closure |
| 90–91 | Photo moderation fields; listing creation limits and duplicate checks |
| 92–93 | Account deletion that keeps exchange history |
| 94 | Manual decline; no repeat requests for the same pair |
| 95 | Server-controlled club on the profile (replaces the legacy `team` field) |

### Rules for new migrations

1. **The next migration is `98_<DESCRIPTIVE_NAME>.sql`.** Never reuse a number, and never edit or rerun an applied migration.
2. Write the migration so that it is safe against live data. Check preconditions first, and keep changes additive where possible.
3. Writing the file, running it in Supabase and verifying the result are three separate steps. Record each one.
4. Never run `supabase db reset`, destructive remote pushes or broad deletes against production.
5. If the repository and production appear to disagree, stop and investigate before reconciling.
6. Keep RLS enabled on every table. New user-facing writes go through a `trusted_*` function called from the server.

### Main tables

| Area | Tables |
|---|---|
| Profiles | `parent_contacts` |
| Exchange | `cleat_listings`, `cleat_reservations`, `cleat_messages`, `cleat_listing_creation_attempts` |
| Photos | `listing_photos`, `listing_photo_cleanup_queue`, `listing_photo_quarantine`, `listing_photo_quarantine_settings` |
| Consent | `help2play_legal_acknowledgements` |
| Invitations | `user_invitation_codes`, `invitation_visits`, `user_referrals` |
| Safety and admin | `help2play_reports`, `help2play_moderation_decisions`, `help2play_moderation_message_evidence`, `help2play_admin_users`, `help2play_admin_audit_log`, `help2play_admin_notifications`, `help2play_text_safety_rejections` |

`request_action_tokens` and `request_email_verifications` come from an earlier design. No application code uses them.

---

## Scheduled jobs

| Job | Runs in | Schedule | Purpose |
|---|---|---|---|
| `complete-due-cleat-reservations` | Supabase `pg_cron` | Every 15 minutes | Completes exchanges 72 hours after the first handover confirmation |
| `help2play-text-safety-rejection-retention` | Supabase `pg_cron` | Daily at 03:17 UTC | Deletes text-safety rejection records older than 90 days |
| Listing photo cleanup | Vercel Cron → `GET /api/cron/listing-photo-cleanup` | `*/15 * * * *` (`vercel.json`) | Deletes queued Storage photos in batches of 50. It skips photos still in use, checks that each deletion succeeded and retries failures with backoff. Needs `Authorization: Bearer $CRON_SECRET`. |

**Never** clear the photo cleanup queue or delete Storage objects by hand. Let the scheduled job do it.

---

## Integrations

### Email (Brevo)

- **Auth emails** (sign-in codes and email-change confirmations) are sent by Supabase Auth through Brevo SMTP.
- **App emails** all go through `lib/providers/brevo.ts`, behind the interface in `lib/notifications/index.ts`. Sender: `Help2Play <no-reply@help2play.ca>`.

| Email | Sent by |
|---|---|
| New request (to the giver) | `app/api/notifications/route.ts` |
| Request accepted (to the requester) | `app/api/notifications/accepted/route.ts` |
| Urgent safety report (to administrators) | `app/api/reports/route.ts` |
| Warning, temporary suspension, permanent ban (to the member) | `app/api/admin/moderation-decisions/route.ts` |

There are deliberately no emails for declined requests or chat messages. Emails never include another member's phone number or email address. Brevo's daily sending limit depends on the plan, so check it before adding new email types.

### Photo safety (Google Cloud Vision)

`app/api/listing-photos/route.ts` handles each upload in this order:

1. Checks the session and listing ownership.
2. Accepts JPEG, PNG or WebP up to 3 MB.
3. Auto-rotates the image, resizes it to fit within 1000×1000 and re-encodes it as WebP with `sharp`. Re-encoding removes EXIF and GPS data.
4. Calls Vision `SAFE_SEARCH_DETECTION` and `FACE_DETECTION`. The photo is rejected if any Safe Search category is above `UNLIKELY` or if any face is found.
5. Stores only approved photos in the private `cleat-photos` bucket and records the moderation result in `listing_photos`.

---

## Safety and moderation

- **Text safety** (`lib/text-safety/validator.ts`) blocks four kinds of content:
  - abusive language
  - payment and price wording
  - contact details before acceptance (phone numbers as digits or words, emails including "at … dot …" forms, URLs and social handles)
  - impersonation terms in names

  It also protects against false positives on ordinary words and real surnames. Run `npm run test:text-safety` after any change to it.
- **Safety Notice** acknowledgement is recorded at request and at acceptance. Privacy Policy and Terms of Use acknowledgements are recorded at profile save. The current internal version of all three is `1.0`.
- **Reports:** a "safety concern" report emails administrators immediately. The email carries no report details.
- **Auto-hide:** a listing reported, as a listing or as a photo, by three distinct members with completed profiles is hidden automatically.
- **Restrictions** use Supabase Auth bans. A suspension or ban also hides and permanently removes the member's active listings and open requests. Completed exchange history is kept.

---

## Administration

- Admin access needs both of the following, checked on every privileged request in `lib/admin/auth.ts`:
  - an explicit row in `help2play_admin_users`
  - an MFA session at assurance level AAL2 (TOTP)
- First-time setup: `/admin/setup` enrols a TOTP authenticator. Later sessions go through `/admin/mfa`.
- Hiding a page or button is not an authorisation boundary. Every admin API route calls `requireHelp2PlayAdmin()`.
- Administrators are added by inserting the user's UUID into `help2play_admin_users` in Supabase. No migration assigns administrators.
- Admin accounts can't be deleted through self-service.
- `/admin/restrictions` offers **Lift restriction**, which takes effect immediately, and **Change expiry** for temporary suspensions. Both require a comment and are written to the audit log. Lifting does not restore removed listings or requests, and no "lifted" email is sent.

---

## How it was tested

- **Independent reviews.** Review rounds covered UX, safety, security and privacy. Each finding was tagged must-fix, worth fixing or nice-to-have, and the owner decided each one.
- **Two pre-launch test rounds** against written test reports: the UX Test Report V2, then the Round 2 Pre-Launch Test Report, which became the final specification for 1.0. All critical items were fixed before launch.
- **Automated checks.** `npm run test:text-safety` (Node's built-in test runner) checks the contact-detail filter: numeric and spelled-out phone numbers, spoken email addresses and disguised social handles are blocked before a request is accepted and allowed after. `npm run lint` and `npm run build` run before every commit.
- **Database changes.** Each of the 24 migrations (74 to 97) was written, run in Supabase and verified as three separate steps.
- **End-to-end test in production** (December 1, 2026): administrator sign-in with MFA, a photo report, a message report, the urgent safety email, a temporary suspension and a permanent ban, each with its email. All worked. The 15-minute photo-cleanup job was verified running.
- **Every deployment** is smoke-tested on the live site. Nothing is marked done without observed evidence.
- **Incident readiness.** A personal-data breach response procedure is in place, and a dry run has been completed.
- **Before publication**, this public snapshot was checked for keys, tokens and personal data.

---

## Deployment

- **Production branch:** `master`. Pushing to `master` triggers a Vercel production build and deployment.
- Environment variables are managed in the Vercel project settings.
- The cron schedule is defined in `vercel.json`.
- Database migrations are **not** applied by the deployment. They are run separately in Supabase (see [Database and migrations](#database-and-migrations)), in the order each migration's header describes. Some migrations require the matching application code to be deployed first.
- After every deployment, check the affected flows on the production site.

---

## Security

- Never commit secrets. `.env*` is git-ignored. Use `.env.local` locally and Vercel environment variables in production.
- The service-role client (`lib/supabase/admin.ts`) is server-only. Never expose it, its key or its results directly to the browser.
- Always take user identity from the verified session (`auth.getUser()`), never from request input.
- API responses that carry personal data send `Cache-Control: private, no-store`.
- Keep RLS on every table. Keep user writes behind trusted functions.
- Photos are private and served with signed URLs.
- Report security concerns privately to `contact@help2play.ca`. Don't open a public issue.

---

## Contributing

1. Read the exact files you will change, and understand the current behaviour first.
2. Make the smallest change that meets the requirement. Don't refactor or restyle unrelated code.
3. Before committing, run:

   ```bash
   npm run test:text-safety   # when text-safety code changes
   npm run lint
   npm run build
   ```

4. Review the diff and stage only the files you intend to change. `materials/` and `tmp/` are git-ignored working folders; never force-add them.
5. Commit with a clear message and push. Vercel deploys from `master`.
6. Verify the change on production and record the result.
7. Database changes follow the [rules for new migrations](#rules-for-new-migrations).

Keep user-facing wording neutral and general (don't hard-code a specific club name in new text). Spell user-facing text in Canadian English (for example "cancelled", "behaviour").

---

© 2026 Premier Training Limited. All rights reserved.
