# Security Policy

## Reporting Vulnerabilities
Report security vulnerabilities by opening a private issue or contacting the project maintainers directly. Do not include sensitive data or exploitation steps in public issues.

## Security Practices
- **Authentication & Authorization:** Enforced on server via role-based and scope-based access controls (`packages/auth`).
- **Data Protection:** Database transactions maintain relational integrity; protected uploads use signed expiring URLs.
- **Spreadsheet Security:** Formula injection protection is enforced on all roster imports/exports.
- **Observability:** Sensitive credentials, student/registration numbers, phone numbers, emails, and tokens are redacted from structured logs (`packages/observability`).
- **Privacy & Operations:** Retention schedules, user-rights handling, deployed processor inventory, and incident/backup runbooks are documented in [`docs/PRIVACY_AND_RETENTION.md`](docs/PRIVACY_AND_RETENTION.md) and [`docs/OPERATIONS_RUNBOOK.md`](docs/OPERATIONS_RUNBOOK.md). Destructive and maintenance database scripts live exclusively under [`scripts/ops/`](scripts/ops/README.md) with dry-run defaults and fail-closed production guards.
