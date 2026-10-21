# Talora privacy notice (approval draft)

**Status: not approved for institutional rollout.** The institution must name its privacy contact, confirm the lawful basis and academic-record schedule, and approve this text before students rely on it.

## Information Talora uses

| Information | Why it is used | Expected access |
| --- | --- | --- |
| Name, personal email, password hash, and sign-in/security state | Create an account, authenticate, recover access, and protect accounts | The account holder; authorized institution administrators for support and administration |
| Phone number and phone-verification state | Confirm control of the contact number and support account/course coordination | The account holder and authorized administrators; a verified group leader’s phone may be shown to students in the same enrolled offering when they view that group |
| School webmail and mailbox-verification state | Confirm access to the institution mailbox and unlock private course information within the student’s authorized enrollment scope | The account holder and authorized institution administrators; mailbox verification does not verify student or registration numbers |
| Student number and registration number | Display and maintain the institutional roster, scoped to the institution | The account holder, authorized institution administrators, and representatives with scoped roster access |
| Institution, class, course, term, enrollment, group, and timetable records | Operate the academic structure and coordinate enrollment, groups, and schedules | The account holder and institution roles permitted for the relevant institution, class, and offering |
| Announcements, issues, notifications, assignments, and submission links | Coordinate course work, report issues, notify participants, and retain submission records | The author and recipients plus representatives/administrators with permission for the relevant offering |
| Import previews, audit records, and security/rate-limit data | Process roster changes, resolve disputes, protect the service, and investigate authorized support requests | Authorized institution administrators and the limited Talora operators who maintain the service |

Phone verification, personal-email verification, school-mailbox verification, and student-entered identifiers are separate facts. Verifying contact access does not establish academic identity.

## Processors and external services

The repository currently configures or references:

- **Vercel** for web hosting and deployment.
- **Neon Postgres** for application data.
- **Firebase Authentication/Admin** for phone verification.
- **SMTP email delivery** for account messages; the default relay host in code is Brevo, and deployment configuration can select another SMTP provider.
- **External file storage links** supplied by users or course staff may be stored as URLs. Talora does not establish the storage provider from the URL alone.

No analytics or AI roster processor is identified in the reviewed web code. The service owner must confirm the deployed Vercel/Neon/Firebase/email configuration, contracts, regions, subprocessors, and whether any file provider receives student data. Do not upload rosters to an AI service unless a separately approved, opt-in workflow is introduced.

## Retention, requests, and contact

Talora does not yet have an institution-approved retention schedule for account identifiers, phone/email verification records, rosters, enrollment/group history, submissions and their URLs, notifications, audit logs, or backups. The current terms page’s broad post-semester deletion wording is not a defined schedule and must not be treated as one.

Before rollout, the institution and service owner must publish a retention period for each category, identify what academic records must be preserved, set backup expiration, and define the response timeframe for access, correction, export, and deletion requests. Requests should be verified through the institution’s approved identity-check process; any dispute over an academic record must be referred to its authorized owner and recorded without exposing another student’s account.

**Institution privacy/data contact:** not supplied.
**Talora service operator:** not assigned in repository.
Do not import real student data until both contacts and the request channel are approved and published.

## Consent record limitation

The current application stores a boolean `acceptedTerms` value. It does not yet store the accepted text version and timestamp as a separate consent record. That gap must be addressed before relying on versioned consent for institutional rollout.
