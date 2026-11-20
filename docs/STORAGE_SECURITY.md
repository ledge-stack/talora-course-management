# Storage Access & Security Architecture (#26)

## Storage Flows in Production Use

Talora supports two file workflows in the web application:

1. **Course Materials (`/api/v1/materials`, `/api/v1/materials/[id]`)**
   - Supports external HTTPS `LINK` resources and direct-to-private-R2 document uploads (`R2` source: `pdf`, `md`, `doc`, `docx`, `ppt`, `pptx`) via Cloudflare R2.
   - **No public bucket access**: R2 bucket remains private; clients receive short-lived S3-compatible presigned URLs only after server-side session, institution, and offering authorization checks pass.
2. **Roster & Group Exports (`/api/v1/offerings/[id]/export`, `/api/v1/offerings/[id]/groups/export`)**
   - Generated synchronously on demand and streamed directly over authenticated HTTPS responses with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` (not persisted to R2 or disk).
3. **Roster Imports (`/api/v1/roster-import/preview`, `/api/v1/roster-import/execute`)**
   - Parsed in memory during the request lifecycle (2 MB / 2,000 row caps) without persisting raw spreadsheet files to object storage.

## Authorization & Key Scoping

- **Offering/Institution scope**: Every read, upload initiation, approval/rejection, download sign, and deletion re-evaluates `loadCurrentScope` and `canViewOffering` / `canManageOffering` server-side (`PAST_PAPER` cross-term sharing is strictly constrained to active/authorized offerings of the same `unitId` inside the same `institutionId`).
- **Storage key invariant**: Every R2 key MUST match `materials/<offeringId>/<uuid>.pdf` (`isValidMaterialStorageKey`), preventing cross-offering key injection or path traversal.
- **No credential/URL logging**: Storage errors map to `MaterialStorageUnavailableError` (`503 STORAGE_UNAVAILABLE`), keeping `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`, and signed query strings out of logs and error bodies.
- **Audit trail**: `MATERIAL_LINK_SUBMITTED`, `MATERIAL_UPLOAD_INITIATED`, `MATERIAL_APPROVED`, `MATERIAL_REJECTED`, and `MATERIAL_DELETED` are recorded atomically with database mutations (`AuditLog`).

## Limits, Short-Lived Access & Headers

| Control | Value |
| --- | --- |
| Allowed uploaded MIME / signature | `PDF` (`application/pdf` + `%PDF-`), `MD`, `DOC`/`PPT` (OLE header), `DOCX`/`PPTX` (ZIP container) validated on upload & download |
| Uploaded file size bounds | `1` byte (`MD`) / `5` bytes (`PDF`) / `8` bytes (`DOC`/`DOCX`/`PPT`/`PPTX`) to `10 MB` (`MAX_MATERIAL_SIZE`) |
| R2 metadata soft budget | `8 GiB` (`MATERIAL_STORAGE_BUDGET`) |
| Presigned upload URL TTL | `120` seconds (`PUT`) |
| Presigned download URL TTL | `60` seconds (`GET`) |
| Upload rate limit | `10` file upload requests / hour / user (`429` + `Retry-After`) |
| API response headers (download/sign) | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` |

## R2 Bucket CORS Profile

Restrict bucket CORS strictly to deployed web origins and local development, allowing only presigned `PUT` with `Content-Type` header (`MaxAgeSeconds: 3600`). Do not enable anonymous `GET` CORS or public r2.dev subdomains.

## Retention, Cleanup & Coordination with #63

- Rejecting or deleting a material removes the R2 object (`DeleteObjectCommand`, treating 404/`NoSuchKey` idempotently) and cleans linked notifications.
- Failed/abandoned client uploads where the browser fails before PUT cleanup are bounded by short `120s` upload TTLs; periodic R2 lifecycle expiration on unreferenced/temporary prefixes should be reviewed alongside Cloudflare bucket lifecycle rules (suggested 24–72 hour incomplete-multipart cleanup rule in bucket configuration).
- Sub-processor documentation and privacy notices (#63 — see [Privacy Operations & Retention](PRIVACY_AND_RETENTION.md)) list Cloudflare R2 exclusively for authorized course materials; student rosters and credentials are never written to R2.
