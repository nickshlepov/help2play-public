# Help2Play — Personal Data Breach Response Procedure

**Version:** 1.3
**Effective:** November 24, 2026
**Owner:** Premier Training Limited — Help2Play
**Privacy contact:** contact@help2play.ca

## 1. Purpose

This procedure applies to suspected or confirmed unauthorized access, disclosure, loss, alteration or exposure of personal information held by Help2Play.

The priorities are to contain the incident, protect affected people, assess notification obligations and maintain an accurate record.

## 2. First-hour response — contain and coordinate

1. **Secure the system.** If personal information is still exposed, restrict access immediately. Put the site into maintenance mode or take it offline if necessary to stop an ongoing exposure.
2. **Preserve evidence.** Secure relevant logs, timestamps, alerts and other evidence before making changes that could destroy or overwrite them.
3. **Restrict compromised access.** Where indicated, rotate affected credentials and secrets (including Supabase service credentials, Brevo SMTP/API keys and Google Cloud credentials), revoke affected user sessions and suspend compromised or malicious accounts.
4. **Contact the response team.** Notify the operator and developer. Involve the backup contact and relevant service providers as needed.
5. **Record actions and times.** Keep a chronological record of what was discovered, who was contacted and what was done.

Do not delay containment while trying to establish every detail.

## 3. Establish what happened

Determine and record, as far as reasonably possible:

- When the incident occurred and when it was discovered.
- Which systems, accounts or service providers were involved.
- What personal information may have been affected.
- How many people may be affected.
- Whether the exposure is continuing and whether information may have been accessed or misused.
- What containment and corrective actions have been taken.

Help2Play information requiring particular attention includes phone numbers, private messages, uploaded photos and club membership information. Consider the sensitivity of information about minors in the context of the incident. Help2Play does not process payment-card information.

Contact the relevant service provider if its systems may be involved. Confirm the provider's incident-notification obligations and request relevant information and assistance.

## 4. Assess harm and notification

Where PIPEDA applies, assess whether the breach creates a **real risk of significant harm (RROSH)**.

Consider both:

- **Sensitivity:** the nature and context of the personal information involved.
- **Probability of misuse:** the likelihood that the information has been, is being or will be misused.

Significant harm can include bodily harm, humiliation, damage to reputation or relationships, financial loss and identity theft.

If the breach presents a real risk of significant harm, report it to the Office of the Privacy Commissioner of Canada (OPC) and notify affected individuals as soon as feasible. Notify another organization or government institution where the law requires it or where it may help reduce or mitigate harm.

Document the assessment and the reasons for the decision, including why notification was or was not made.

If PIPEDA does not apply, identify and follow the applicable privacy law and notification requirements. Help2Play will use this assessment and documentation process as its operational standard regardless.

## 5. Notify and support affected people

Where notification is required, communicate clearly and promptly. Explain:

- What happened and when, to the extent known.
- What personal information was involved.
- What Help2Play has done to contain the incident.
- What affected people can do to reduce potential harm.
- How to contact Help2Play with questions.

Where appropriate, inform any other organisation whose cooperation is needed to contain the incident or reduce harm, sharing no more personal information than necessary.

## 6. Incident record and retention

Maintain a record of every personal-information breach, including incidents that do not meet the notification threshold.

The record must include the incident details, affected information and people, the harm assessment, the reasons for notification decisions, actions taken, communications and closure.

**Access control:** Restrict access to incident records to authorised personnel who need the information to manage the incident, meet legal obligations or oversee the response.

**Retention:** Keep breach records for at least 24 months from the date the organization determines that the breach occurred. This follows the PIPEDA regulatory retention period and will be Help2Play's operational minimum, subject to any longer applicable legal requirement.

## 7. Recovery and review

Confirm that the exposure has stopped, affected systems are secure and corrective actions have been completed. Record lessons learned and update safeguards or procedures where necessary.

The operator coordinates the response. The developer and service providers provide technical assistance.

---

## Response contact sheet 

| Role | Contact |
|---|---|
| Operator | Name / direct contact: __________________ |
| Developer | Name / direct contact: __________________ |
| Backup contact | Name / direct contact: __________________ |
| Supabase support | Account support route: __________________ |
| Brevo support | Account support route: __________________ |
| Google Cloud (Vision) support | Account support route: __________________ |
| OPC — breach reporting | https://www.priv.gc.ca/en/report-a-concern/report-a-privacy-breach-at-your-organization/report-a-privacy-breach-at-your-business/ |

*This is an internal operational procedure, not legal advice. It is owner-approved for Pilot 1.0 on the basis of PIPEDA guidance. Formal legal review is to be revisited before Help2Play 2.0.*
