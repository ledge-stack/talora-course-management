export const POLICY_VERSION = '2026-11-20';
export const POLICY_EFFECTIVE_DATE = '20 November 2026';

export const PRIVACY_CONTACT_CHANNEL =
  process.env.NEXT_PUBLIC_PRIVACY_CONTACT?.trim() ||
  'your institution administrator or designated privacy contact';

export interface PolicyDataCategory {
  readonly id: string;
  readonly category: string;
  readonly examples: string;
  readonly purpose: string;
  readonly visibility: string;
  readonly retention: string;
}

export interface PolicyDataProcessor {
  readonly id: string;
  readonly service: string;
  readonly providerRole: string;
  readonly dataSent: string;
  readonly triggerAndBounds: string;
}

export const DATA_CATEGORIES: readonly PolicyDataCategory[] = [
  {
    id: 'account-identity',
    category: 'Account identity & primary email',
    examples: 'Full name, primary email address, hashed password, account status, consent version record',
    purpose: 'Sign-in authentication, account recovery, and role/institution scoping',
    visibility: 'Signed-in user, scoped institution administrators, and authorized class representatives for managed cohorts',
    retention: 'Retained while account is active; deactivated upon deletion request unless academic-record retention requires retaining historical attribution',
  },
  {
    id: 'school-webmail',
    category: 'School webmail & verification state',
    examples: 'School webmail address matching trusted institution domains, verification timestamp',
    purpose: 'Confirms control of a school mailbox separately from personal email to unlock private course, group, and assignment views',
    visibility: 'Signed-in user and scoped institution administrators/representatives checking activation status',
    retention: 'Retained with the account; personal-email accounts hold null school webmail until verified',
  },
  {
    id: 'roster-identifiers',
    category: 'Student & registration numbers',
    examples: 'Student-provided student number, registration number, duplicate-identifier claim records',
    purpose: 'Roster matching and academic export formatting within an institution (not used as login credentials or verified by webmail)',
    visibility: 'Signed-in user, group members in the same active group (name/identifiers in rosters as permitted), and scoped reps/admins',
    retention: 'Retained across institutional academic records; duplicate claims and decisions retained for audit traceability',
  },
  {
    id: 'phone-verification',
    category: 'Phone number & SMS proof',
    examples: 'Verified phone number and verification timestamp (stored separately from email proofs)',
    purpose: 'Account security verification and optional contact with a group leader during course group join/request review',
    visibility: 'Private by default; ONLY a group leader’s verified phone number is displayed in the group join/request context to students enrolled in that offering',
    retention: 'Retained while account is active; cleared on user-requested deletion unless blocked by active safety/audit holds',
  },
  {
    id: 'auth-tokens-sessions',
    category: 'Verification codes, resets & mobile sessions',
    examples: 'Hashed 6-digit email OTPs, pending email-change requests, password-reset tokens, mobile session refresh records, rate-limit counters',
    purpose: 'Single-use code verification, session revocation, and abuse prevention',
    visibility: 'Server-side only; plaintext secrets and OTPs are never logged or exposed in responses',
    retention: 'Verification/reset codes expire after 15 minutes and are purged on cleanup; expired/revoked mobile sessions and rate-limit buckets purged after grace period (30 days)',
  },
  {
    id: 'enrollments-groups',
    category: 'Enrollments, groups & change requests',
    examples: 'Offering enrollments, lifecycle events, offering-scoped group numbers/names, memberships, archived groups, join requests',
    purpose: 'Class coordination, atomic group numbering without reuse, and recoverable group history',
    visibility: 'Students see their own enrollments and active group members; scoped reps and admins manage offering rosters and requests',
    retention: 'Preserved across academic terms to maintain institutional academic continuity (groups are archived rather than hard-deleted)',
  },
  {
    id: 'coursework-materials',
    category: 'Assignments, submissions & course materials',
    examples: 'Submission URLs, timestamps, approved HTTPS links, and uploaded course materials (PDF, PPTX, DOCX, MD)',
    purpose: 'Coursework submission tracking and shared class material repository within authorized offerings',
    visibility: 'Submitter/group members and scoped reps/admins for assignments; enrolled offering students (school-webmail verified) for approved materials',
    retention: 'Assignments/submissions preserved with offering history; deleted/rejected material objects removed from private storage immediately',
  },
  {
    id: 'roster-spreadsheets',
    category: 'Imported & exported spreadsheets',
    examples: 'Uploaded XLSX/CSV roster workbooks and generated XLSX roster/group exports',
    purpose: 'Bulk class roster onboarding and synchronous authenticated export download',
    visibility: 'Scoped class representatives and institution administrators only',
    retention: 'Processed strictly in memory during the request (2 MB / 2,000-row limit) and NEVER persisted to object storage; exports stream with no-store headers',
  },
  {
    id: 'notifications-logs',
    category: 'Notifications, audit logs & DB backups',
    examples: 'In-app delivery records, redacted security/consent AuditLog entries, encrypted PostgreSQL snapshots',
    purpose: 'Reliable delivery tracking, accountability for role/identifier/consent changes, and disaster recovery',
    visibility: 'Users see their own notifications; institution admins review audit trails containing synthetic IDs rather than raw PII/secrets',
    retention: 'Read notifications purged after 180 days; audit trails retained >= 365 days; automated Neon/Postgres snapshots expire per host backup window (7–30 days)',
  },
];

export const DATA_PROCESSORS: readonly PolicyDataProcessor[] = [
  {
    id: 'postgres',
    service: 'Managed PostgreSQL (Neon or self-hosted Postgres)',
    providerRole: 'Primary system-of-record database',
    dataSent: 'Account records, enrollments, groups, coursework metadata, audit trails, rate-limit counters',
    triggerAndBounds: 'Required on every authenticated request and backup snapshot; encrypted in transit and at rest',
  },
  {
    id: 'vercel',
    service: 'Vercel Web Hosting',
    providerRole: 'Next.js web application and API compute host',
    dataSent: 'Authenticated HTTPS requests/responses and server runtime logs',
    triggerAndBounds: 'Required to serve web pages and API endpoints; request logs use structured PII/credential redaction',
  },
  {
    id: 'smtp',
    service: 'Transactional Email Relay (SMTP / Brevo)',
    providerRole: 'Account verification, reset, and assignment notice email delivery',
    dataSent: 'Recipient email address, user display name, OTP/action HTML content (assignment digests sent via BCC)',
    triggerAndBounds: 'Triggered only for verification, email-change, password reset, and explicit assignment announcements',
  },
  {
    id: 'firebase',
    service: 'Google Firebase Authentication (Phone OTP)',
    providerRole: 'Phone number SMS possession proof & RS256 token verification',
    dataSent: 'User-entered E.164 phone number (client SDK) and public Google JWKS token verification (server)',
    triggerAndBounds: 'Triggered during phone verification flows only; server verifies signed token without shipping Firebase admin keys',
  },
  {
    id: 'cloudflare-r2',
    service: 'Cloudflare R2 Object Storage',
    providerRole: 'Private storage for uploaded course materials',
    dataSent: 'Approved/pending PDF, PPTX, DOCX, and MD instructional files uploaded by authorized users',
    triggerAndBounds: 'Used exclusively for course materials via short-lived (120s PUT / 60s GET) signed URLs; student rosters and credentials are never stored in R2',
  },
  {
    id: 'gemini-optional',
    service: 'Google Gemini API (Strict Opt-In Only)',
    providerRole: 'Optional parser for irregular section-based roster spreadsheets',
    dataSent: 'Bounded spreadsheet cell extract (capped at 30 sample rows on preview and max 250 rows / 50 KB on execution)',
    triggerAndBounds: 'Disabled by default; sent ONLY when a representative explicitly checks allowExternalAI=true and GEMINI_API_KEY is configured',
  },
  {
    id: 'redis-optional',
    service: 'Redis (Optional Legacy Worker Queue)',
    providerRole: 'Background queue broker when the standalone legacy worker runs',
    dataSent: 'Job identifiers and queue metadata when worker jobs are enabled',
    triggerAndBounds: 'Not used in standard synchronous web roster imports or auth rate limiting',
  },
];
