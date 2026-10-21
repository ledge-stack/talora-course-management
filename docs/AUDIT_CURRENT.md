# Talora implementation status

Updated for the web implementation review (October 2026). This is a code status document, not a production security certification.

## Implemented

- Registration uses a Firebase phone ID token. Password resets use a six-digit email code stored as a keyed digest. Imported accounts are inactive until the email holder claims them through password reset.
- The web API authenticates its session cookie in middleware. Protected API and dashboard reads reload active status, session version and current roles from PostgreSQL.
- Representatives may manage only offerings in their assigned classes and institution. Student access is tied to enrollment. Admin identity changes require an administrator.
- Group joins check enrollment, maximum membership plus reservations, and insertion under a serializable transaction. The database constrains a membership to an enrollment and matching group offering.
- Spreadsheet preview/import requires a managed offering; section-based parsing sends roster data to an external AI service only after the operator opts in. Uploads are limited to 2 MB and 2,000 rows.
- CI covers web tests and typechecking, fresh migrations, and schema drift.

## Deployment precautions and remaining work

- The web institution page is a read-only, tenant-scoped summary. Institution creation and academic structure setup are not exposed as web workflows.
- Apply the migration to a disposable copy of the real database before production. Old rows lacking announcement authors, submission groups, or issue offerings require explicit repair; the migration aborts rather than inventing their attribution. Installations previously changed through `prisma db push` need their migration history reconciled.
- Rotate or disable any old worker-created accounts with the historical shared temporary password. A code change cannot invalidate already issued credentials without a database operation.
- Roster import remains sequential per row. It reports failures but can partially import a file. A durable queued job with validated, resumable row results is a separate project.
- Academic identity is not independently checked against a registrar at public sign-up. A verified phone proves control of that phone, not ownership of a student number.
- Group capacity is checked in transactional join and transfer paths, but other batch writes should eventually call one shared domain service. Audit orphan records before enabling the new database constraints in a populated database.
- Set an explicit retention and consent policy for phone numbers, assignment URLs, imported spreadsheets, and notifications. Group contact data is now restricted to enrolled users and managers.
- The Flutter application is intentionally outside this branch.
