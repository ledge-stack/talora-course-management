# Course materials and notifications

## User workflow

1. Select a course in the top bar and open **Materials**. Browse approved notes, past papers, slides, and book links; search and filter within the course.
2. An enrolled student or assigned representative suggests an HTTPS link. If private R2 storage is configured, they may upload a PDF of 10 MB or less directly to R2. Talora records only the metadata in PostgreSQL.
3. A representative assigned to the course (or an institution admin) previews the suggestion and publishes or declines it. Approval creates an in-app notification for students enrolled in that offering. Repeated approval cannot send duplicates.
4. Readers open approved resources. Talora checks the current account and enrollment before returning a link or a one-minute R2 download URL. Past papers also appear in later offerings of the same course unit **within the same institution**; notes and slides stay with their original offering.
5. Students can withdraw their pending suggestions. Reps can remove resources; deletion cleans up linked notifications and, for R2 resources, the object.

The first release delivers in-app notifications. Browser/device push is a separate opt-in feature and is not configured by adding R2.

## Optional Cloudflare R2 configuration

1. Create a **private** R2 bucket in the Standard storage class. Keep public development access off. Create an API token limited to that bucket with object read/write access.
2. Set `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` in the server deployment and locally. Do not use `NEXT_PUBLIC_` for these values.
3. In the bucket's CORS settings, allow your exact Talora web origin, `PUT`, the `Content-Type` request header, and a suitable preflight max age. For local testing, also allow `http://localhost:3000`.

   ```json
   [{"AllowedOrigins":["https://your-talora-domain.example","http://localhost:3000"],"AllowedMethods":["PUT"],"AllowedHeaders":["Content-Type"],"MaxAgeSeconds":3600}]
   ```

4. Deploy the database migration before enabling the UI. Test a PDF upload, representative preview, approval, enrolled download, and an unauthorized request using separate accounts.

Without these four variables the Materials page still supports HTTPS links and hides the PDF option. Files travel directly from the browser to R2 using a two-minute signed upload URL. The server checks object size, declared type, and the PDF signature before approval. The metadata budget of 8 GiB leaves headroom below R2's 10 GB-month free allowance; **it is not a hard Cloudflare billing cap**. Incomplete uploads and signed URL reuse can leave objects outside the metadata budget, so review bucket usage and remove abandoned objects. Set account-level billing alerts, which warn but do not cap spending. Keep independent backups of materials you need to retain.

## Current limitations

- Only PDFs may be uploaded. Other formats can be linked. Talora does not virus-scan files; representative review and the PDF signature check are partial safeguards.
- Search covers the 200 most recent visible records for the selected course in the current release; pagination and full-text search can be added for a larger library.
- Links are outside Talora's control and can be deleted or have their sharing settings changed. Check that you have permission to distribute each uploaded resource or linked paper.
- Upload authorization is short-lived (`120` seconds) and rate-limited (`10` PDF upload requests per hour per user), and download URLs expire after `60` seconds with `Cache-Control: no-store`. Review Cloudflare R2 for unused uploads and remove them periodically. See [STORAGE_SECURITY.md](STORAGE_SECURITY.md) for full storage controls, retention notes, and coordination with #63.
