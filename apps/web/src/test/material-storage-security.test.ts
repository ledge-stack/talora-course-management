import { beforeEach, describe, expect, it, vi } from 'vitest';

const s3State = vi.hoisted(() => ({
  send: vi.fn(),
  getSignedUrl: vi.fn(),
}));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: class MockS3Client {
    send = s3State.send;
  },
  PutObjectCommand: class MockPutObjectCommand {
    constructor(public input: unknown) {}
  },
  GetObjectCommand: class MockGetObjectCommand {
    constructor(public input: unknown) {}
  },
  HeadObjectCommand: class MockHeadObjectCommand {
    constructor(public input: unknown) {}
  },
  DeleteObjectCommand: class MockDeleteObjectCommand {
    constructor(public input: unknown) {}
  },
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: s3State.getSignedUrl,
}));

vi.mock('@talora/database', () => ({
  db: {
    courseMaterial: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      aggregate: vi.fn(),
    },
    courseOffering: { findUnique: vi.fn() },
    enrollment: { findMany: vi.fn() },
    notification: { createMany: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/authorization', () => ({
  canViewOffering: vi.fn(),
  canManageOffering: vi.fn(),
  loadCurrentScope: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

vi.mock('@/lib/material-access', () => ({
  canReadPublishedMaterial: vi.fn(),
}));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(),
}));

import { canManageOffering, canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { canReadPublishedMaterial } from '@/lib/material-access';
import {
  DOWNLOAD_URL_TTL_SECONDS,
  getMaterialExtensionFromKey,
  isValidMaterialStorageKey,
  MaterialStorageUnavailableError,
  MAX_MATERIAL_SIZE,
  signMaterialDownload,
  UPLOAD_URL_TTL_SECONDS,
  verifyMaterialUpload,
} from '@/lib/material-storage';
import { resolveMaterialFileType } from '@/lib/material-validation';
import { rateLimit } from '@/lib/rateLimit';
import { db } from '@talora/database';
import { DELETE as deleteMaterial, GET as downloadMaterial, PATCH as reviewMaterial } from '../app/api/v1/materials/[id]/route';
import { POST as createMaterial } from '../app/api/v1/materials/route';

const VALID_UUID = '11111111-2222-4333-8444-555555555555';

describe('storage access security and R2 resilience (#26)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.R2_ACCOUNT_ID = 'synthetic-r2-account';
    process.env.R2_BUCKET_NAME = 'talora-private-bucket';
    process.env.R2_ACCESS_KEY_ID = 'synthetic-access-key';
    process.env.R2_SECRET_ACCESS_KEY = 'synthetic-secret-key';

    vi.mocked(loadCurrentScope).mockResolvedValue({
      userId: 'user-1',
      roles: [{ role: 'CLASS_REPRESENTATIVE', classId: 'class-1' }],
    } as never);
    vi.mocked(canViewOffering).mockResolvedValue(true);
    vi.mocked(canManageOffering).mockResolvedValue(true);
    vi.mocked(canReadPublishedMaterial).mockResolvedValue(true);
    vi.mocked(rateLimit).mockResolvedValue({
      success: true,
      limit: 10,
      remaining: 9,
      reset: Date.now() + 3600_000,
    });
    vi.mocked(db.courseMaterial.aggregate).mockResolvedValue({ _sum: { sizeBytes: 0 } } as never);
    vi.mocked(db.$transaction).mockImplementation(async (fn: any) => fn(db));
    s3State.getSignedUrl.mockResolvedValue('https://signed.example.test/presigned');
  });

  it('validates scoped R2 storage keys strictly per offering and allowed extension', () => {
    for (const ext of ['pdf', 'md', 'doc', 'docx', 'ppt', 'pptx'] as const) {
      expect(isValidMaterialStorageKey(`materials/off-1/${VALID_UUID}.${ext}`, 'off-1')).toBe(true);
      expect(getMaterialExtensionFromKey(`materials/off-1/${VALID_UUID}.${ext}`)).toBe(ext);
    }
    expect(isValidMaterialStorageKey(`materials/off-2/${VALID_UUID}.pdf`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/../off-2/${VALID_UUID}.pdf`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/not-a-uuid.exe`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/${VALID_UUID}.html`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/${VALID_UUID}.svg`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/${VALID_UUID}.js`, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(null, 'off-1')).toBe(false);
    expect(isValidMaterialStorageKey(`materials/off-1/${VALID_UUID}.pdf`, '../escape')).toBe(false);
  });

  it('resolves supported material extensions safely while rejecting mismatched or unsafe types', () => {
    expect(resolveMaterialFileType({ fileName: 'notes.md', mimeType: '' })?.extension).toBe('md');
    expect(resolveMaterialFileType({ fileName: 'notes.markdown', mimeType: 'text/plain' })?.contentType).toBe(
      'text/markdown',
    );
    expect(
      resolveMaterialFileType({
        fileName: 'syllabus.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })?.extension,
    ).toBe('docx');
    expect(resolveMaterialFileType({ fileName: 'handout.doc', mimeType: 'application/msword' })?.extension).toBe('doc');
    expect(resolveMaterialFileType({ fileName: 'deck.ppt', mimeType: 'application/vnd.ms-powerpoint' })?.extension).toBe(
      'ppt',
    );
    expect(
      resolveMaterialFileType({
        fileName: 'deck.pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      })?.extension,
    ).toBe('pptx');
    expect(resolveMaterialFileType({ mimeType: 'application/pdf' })?.extension).toBe('pdf');

    // Reject unsafe or spoofed combinations
    expect(resolveMaterialFileType({ fileName: 'payload.html', mimeType: 'text/markdown' })).toBeNull();
    expect(resolveMaterialFileType({ fileName: 'binary.exe', mimeType: 'application/octet-stream' })).toBeNull();
    expect(resolveMaterialFileType({ fileName: 'notes.pdf', mimeType: 'text/html' })).toBeNull();
    expect(resolveMaterialFileType({ mimeType: 'application/octet-stream' })).toBeNull();
    expect(resolveMaterialFileType({ mimeType: 'text/plain' })).toBeNull();
  });

  it('verifies file magic headers and UTF-8 Markdown content across all supported upload formats', async () => {
    s3State.send
      .mockResolvedValueOnce({ ContentLength: 128, ContentType: 'text/markdown' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from('# Lecture 1\n\nSummary notes.', 'utf8') },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.md`, 128)).resolves.toBe(true);

    // Reject NUL bytes or disguised binaries uploaded as .md
    s3State.send
      .mockResolvedValueOnce({ ContentLength: 128, ContentType: 'text/markdown' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from('%PDF-1.7 disguised') },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.md`, 128)).resolves.toBe(false);

    s3State.send
      .mockResolvedValueOnce({ ContentLength: 64, ContentType: 'text/markdown' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from([0x4d, 0x5a, 0x00, 0x90]) },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.md`, 64)).resolves.toBe(false);

    // Valid OOXML (.docx / .pptx) ZIP header
    s3State.send
      .mockResolvedValueOnce({
        ContentLength: 2048,
        ContentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from([0x50, 0x4b, 0x03, 0x04]) },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.pptx`, 2048)).resolves.toBe(true);

    // Reject wrong magic bytes for .docx
    s3State.send
      .mockResolvedValueOnce({
        ContentLength: 2048,
        ContentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from('not-zip') },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.docx`, 2048)).resolves.toBe(false);

    // Valid legacy OLE2 (.doc / .ppt)
    s3State.send
      .mockResolvedValueOnce({ ContentLength: 4096, ContentType: 'application/msword' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.doc`, 4096)).resolves.toBe(true);
  });

  it('distinguishes missing/malformed R2 objects from storage outages in verifyMaterialUpload', async () => {
    s3State.send.mockRejectedValueOnce({ name: 'NoSuchKey', $metadata: { httpStatusCode: 404 } });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.pdf`, 1024)).resolves.toBe(false);

    s3State.send.mockResolvedValueOnce({
      ContentLength: 1024,
      ContentType: 'text/html',
    });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.pdf`, 1024)).resolves.toBe(false);

    s3State.send
      .mockResolvedValueOnce({ ContentLength: 1024, ContentType: 'application/pdf' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from('MZ900') },
      });
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.pdf`, 1024)).resolves.toBe(false);

    s3State.send.mockRejectedValueOnce(new Error('ECONNRESET r2.cloudflarestorage.com secret'));
    await expect(verifyMaterialUpload(`materials/off-1/${VALID_UUID}.pdf`, 1024)).rejects.toBeInstanceOf(
      MaterialStorageUnavailableError,
    );
  });

  it('enforces offering scope, malformed input limits, upload rate limiting, and outage handling on POST', async () => {
    vi.mocked(canViewOffering).mockResolvedValueOnce(false);
    const wrongOffering = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'foreign-off',
          title: 'Notes',
          category: 'NOTE',
          source: 'R2',
          sizeBytes: 1024,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(wrongOffering.status).toBe(403);

    const badJson = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: '{invalid-json',
      }),
    );
    expect(badJson.status).toBe(400);

    const tooSmall = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Empty file',
          category: 'NOTE',
          source: 'R2',
          sizeBytes: 3,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(tooSmall.status).toBe(400);

    const tooLarge = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Huge file',
          category: 'NOTE',
          source: 'R2',
          sizeBytes: MAX_MATERIAL_SIZE + 1,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(tooLarge.status).toBe(400);

    vi.mocked(rateLimit).mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: Date.now() + 120_000,
    });
    const rateLimited = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Week 1 Slides',
          category: 'SLIDES',
          source: 'R2',
          sizeBytes: 4096,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.headers.get('Retry-After')).toBeTruthy();

    s3State.getSignedUrl.mockRejectedValueOnce(new Error('R2 timeout with synthetic-secret-key'));
    const outage = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Week 1 Slides',
          category: 'SLIDES',
          source: 'R2',
          sizeBytes: 4096,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(outage.status).toBe(503);
    const outageJson = await outage.json();
    expect(outageJson.code).toBe('STORAGE_UNAVAILABLE');
    expect(JSON.stringify(outageJson)).not.toContain('synthetic-secret-key');
    expect(db.courseMaterial.create).not.toHaveBeenCalled();

    vi.mocked(db.courseMaterial.create).mockResolvedValueOnce({ id: 'mat-1', offeringId: 'off-1' } as never);
    const created = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Week 1 Slides',
          category: 'SLIDES',
          source: 'R2',
          sizeBytes: 4096,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(created.status).toBe(201);
    expect(created.headers.get('Cache-Control')).toBe('no-store');
    expect(created.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const createdBody = await created.json();
    expect(createdBody.expiresInSeconds).toBe(UPLOAD_URL_TTL_SECONDS);
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'MATERIAL_UPLOAD_INITIATED' }),
      }),
    );
  });

  it('guards downloads, invalid storage keys, and storage outages cleanly across GET/PATCH/DELETE', async () => {
    vi.mocked(db.courseMaterial.findUnique).mockResolvedValueOnce({
      id: 'mat-bad-key',
      offeringId: 'off-1',
      source: 'R2',
      status: 'APPROVED',
      storageKey: `materials/off-other/${VALID_UUID}.pdf`,
    } as never);
    const badKeyDownload = await downloadMaterial(
      new Request('https://talora.test/api/v1/materials/mat-bad-key', {
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'mat-bad-key' }) },
    );
    expect(badKeyDownload.status).toBe(404);
    expect(s3State.getSignedUrl).not.toHaveBeenCalled();

    vi.mocked(db.courseMaterial.findUnique).mockResolvedValueOnce({
      id: 'mat-good',
      offeringId: 'off-1',
      source: 'R2',
      status: 'APPROVED',
      storageKey: `materials/off-1/${VALID_UUID}.pdf`,
    } as never);
    const okDownload = await downloadMaterial(
      new Request('https://talora.test/api/v1/materials/mat-good', {
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'mat-good' }) },
    );
    expect(okDownload.status).toBe(200);
    expect(okDownload.headers.get('Cache-Control')).toBe('no-store');
    expect(okDownload.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await okDownload.json()).toEqual({
      url: 'https://signed.example.test/presigned',
      expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      fileExtension: 'pdf',
    });

    const lastGetCmd = s3State.getSignedUrl.mock.calls.at(-1)?.[1] as { input?: Record<string, unknown> };
    expect(lastGetCmd?.input?.ResponseContentDisposition).toMatch(/^inline; filename=".*\.pdf"$/);

    await signMaterialDownload(`materials/off-1/${VALID_UUID}.pptx`, 'Week 2 Slides: Concurrency');
    const pptxCmd = s3State.getSignedUrl.mock.calls.at(-1)?.[1] as { input?: Record<string, unknown> };
    expect(pptxCmd?.input?.ResponseContentType).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    expect(pptxCmd?.input?.ResponseContentDisposition).toBe(
      'attachment; filename="Week-2-Slides-Concurrency.pptx"',
    );

    vi.mocked(db.courseMaterial.create)
      .mockResolvedValueOnce({ id: 'mat-md', offeringId: 'off-1' } as never)
      .mockResolvedValueOnce({ id: 'mat-pptx', offeringId: 'off-1' } as never)
      .mockResolvedValueOnce({ id: 'mat-docx', offeringId: 'off-1' } as never);

    const mdRes = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Lecture Notes',
          category: 'NOTE',
          source: 'R2',
          fileName: 'lecture-1.md',
          sizeBytes: 256,
          mimeType: '',
        }),
      }),
    );
    expect(mdRes.status).toBe(201);
    const mdBody = await mdRes.json();
    expect(mdBody.fileExtension).toBe('md');
    expect(mdBody.contentType).toBe('text/markdown');

    const pptxRes = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Week 2 Deck',
          category: 'SLIDES',
          source: 'R2',
          fileName: 'week2.pptx',
          sizeBytes: 4096,
          mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        }),
      }),
    );
    expect(pptxRes.status).toBe(201);
    expect((await pptxRes.json()).fileExtension).toBe('pptx');

    const docxRes = await createMaterial(
      new Request('https://talora.test/api/v1/materials', {
        method: 'POST',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({
          offeringId: 'off-1',
          title: 'Assignment Rubric',
          category: 'NOTE',
          source: 'R2',
          fileName: 'rubric.docx',
          sizeBytes: 4096,
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      }),
    );
    expect(docxRes.status).toBe(201);
    expect((await docxRes.json()).fileExtension).toBe('docx');

    vi.mocked(db.courseMaterial.findUnique).mockResolvedValueOnce({
      id: 'mat-pending',
      offeringId: 'off-1',
      title: 'Past Paper 2025',
      category: 'PAST_PAPER',
      source: 'R2',
      status: 'PENDING',
      sizeBytes: 1024,
      storageKey: `materials/off-1/${VALID_UUID}.pdf`,
    } as never);
    s3State.send
      .mockResolvedValueOnce({ ContentLength: 1024, ContentType: 'application/pdf' })
      .mockResolvedValueOnce({
        Body: { transformToByteArray: async () => Buffer.from('%PDF-') },
      });
    vi.mocked(db.courseMaterial.updateMany).mockResolvedValueOnce({ count: 1 } as never);
    vi.mocked(db.enrollment.findMany).mockResolvedValueOnce([{ studentId: 's-1' }] as never);
    vi.mocked(db.courseMaterial.findUnique).mockResolvedValueOnce({
      id: 'mat-pending',
      status: 'APPROVED',
    } as never);

    const approved = await reviewMaterial(
      new Request('https://talora.test/api/v1/materials/mat-pending', {
        method: 'PATCH',
        headers: { 'x-user-scope': 'scope', 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'APPROVED' }),
      }),
      { params: Promise.resolve({ id: 'mat-pending' }) },
    );
    expect(approved.status).toBe(200);
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'MATERIAL_APPROVED' }),
      }),
    );
    expect(db.notification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 's-1',
          referenceId: 'mat-pending',
          referenceType: 'MATERIAL',
          dedupeKey: 'material:mat-pending:s-1',
        }),
      ],
      skipDuplicates: true,
    });

    vi.mocked(db.courseMaterial.findUnique).mockResolvedValueOnce({
      id: 'mat-del',
      offeringId: 'off-1',
      uploaderId: 'user-1',
      source: 'R2',
      category: 'NOTE',
      status: 'PENDING',
      storageKey: `materials/off-1/${VALID_UUID}.pdf`,
    } as never);
    s3State.send.mockRejectedValueOnce(new Error('503 R2 unavailable'));
    const delOutage = await deleteMaterial(
      new Request('https://talora.test/api/v1/materials/mat-del', {
        method: 'DELETE',
        headers: { 'x-user-scope': 'scope' },
      }),
      { params: Promise.resolve({ id: 'mat-del' }) },
    );
    expect(delOutage.status).toBe(503);
    expect(db.courseMaterial.delete).not.toHaveBeenCalled();
  });
});
