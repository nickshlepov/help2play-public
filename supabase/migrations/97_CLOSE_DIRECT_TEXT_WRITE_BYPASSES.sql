-- Help2Play Migration 97
-- CLOSE DIRECT TEXT-WRITE BYPASSES
--
-- Reviewed against the Help2Play repository ZIP supplied on 2026-11-27.
-- The latest existing migration is 96_REQUIRE_PARENT_LAST_NAME.sql.
--
-- Purpose:
--   Close authenticated direct database/RPC write paths that can bypass
--   the shared Text Safety v1.2 validation in app/api/text-safety/route.ts.
--
-- Prerequisite:
--   Migrations 87, 88 and 89 are already part of the applied database
--   baseline. The corresponding Text Safety API routes and trusted RPC
--   wrappers must be deployed before this migration is executed.
--
-- This migration does not add a second profanity/content validator.
-- It makes the existing server-side validator the required write path.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Conversation messages
--
-- Authenticated clients must not insert directly into cleat_messages.
-- Initial requests, acceptance messages and conversation messages are
-- created through the validated server route and service-role-only
-- trusted RPC wrappers.
-- ---------------------------------------------------------------------------
REVOKE INSERT ON TABLE public.cleat_messages
    FROM PUBLIC, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 2. Listing content
--
-- Authenticated clients must not create or edit listing rows directly.
-- Draft creation and listing edits use the validated server route and
-- trusted_create_cleat_listing_draft / trusted_update_cleat_listing.
--
-- SELECT and DELETE permissions are intentionally unchanged.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON TABLE public.cleat_listings
    FROM PUBLIC, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 3. Legacy RPCs that accept user-authored text or create messages
--
-- Both create_rate_limited_cleat_request overloads are revoked. Migration
-- 94 recreated the legacy two-argument overload after migration 75, so
-- migration 75 alone is not sufficient protection.
--
-- The trusted_* wrappers remain available to service_role. Their calls to
-- these canonical functions execute as the function owner.
-- ---------------------------------------------------------------------------

-- Legacy request creation overload (reintroduced in migration 94).
REVOKE ALL ON FUNCTION public.create_rate_limited_cleat_request(
    uuid, text
) FROM PUBLIC, anon, authenticated;

-- Current request creation overload.
REVOKE ALL ON FUNCTION public.create_rate_limited_cleat_request(
    uuid, text, text
) FROM PUBLIC, anon, authenticated;

-- Legacy acceptance overload.
REVOKE ALL ON FUNCTION public.accept_cleat_request(
    uuid, text
) FROM PUBLIC, anon, authenticated;

-- Current acceptance overload.
REVOKE ALL ON FUNCTION public.accept_cleat_request(
    uuid, text, text
) FROM PUBLIC, anon, authenticated;

-- Listing edit can insert a conversation message for a reserved listing.
REVOKE ALL ON FUNCTION public.update_cleat_listing(
    uuid, text, text, text, text, text[], text
) FROM PUBLIC, anon, authenticated;

-- Withdrawal/release operations can create user-authored conversation text.
REVOKE ALL ON FUNCTION public.withdraw_cleat_listing(
    uuid, text
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.release_cleat_reservation(
    uuid, text
) FROM PUBLIC, anon, authenticated;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verification (run separately after successful execution):
--
-- 1. authenticated must not have INSERT on public.cleat_messages.
-- 2. authenticated must not have INSERT or UPDATE on public.cleat_listings.
-- 3. anon/authenticated/PUBLIC must not be able to execute the legacy
--    text-writing RPC signatures listed above.
-- 4. service_role must retain EXECUTE on the trusted_* wrappers from
--    migrations 88 and 89.
--
-- The application must continue to create listings, requests, acceptance
-- messages, conversation messages, listing edits, withdrawals and releases
-- through /api/text-safety. Test those production flows after deployment.
-- ---------------------------------------------------------------------------
