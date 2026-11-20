import { S3Client, DeleteObjectCommand, HeadObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const MAX_MATERIAL_SIZE = 10 * 1024 * 1024;
// Stay below the R2 Standard storage free allowance, leaving room for orphaned uploads.
export const MATERIAL_STORAGE_BUDGET = 8 * 1024 * 1024 * 1024;
export const UPLOAD_URL_TTL_SECONDS = 120;
export const DOWNLOAD_URL_TTL_SECONDS = 60;

const UUID_PDF_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/i;

export class MaterialStorageUnavailableError extends Error {
  constructor(message = 'File storage is temporarily unavailable. Try again shortly.') {
    super(message);
    this.name = 'MaterialStorageUnavailableError';
  }
}

export function isValidMaterialStorageKey(key: string | null | undefined, offeringId: string): boolean {
  if (!key || !offeringId || offeringId.includes('/') || offeringId.includes('..') || offeringId.includes('\\')) {
    return false;
  }
  const expectedPrefix = `materials/${offeringId}/`;
  if (!key.startsWith(expectedPrefix)) return false;
  const filePart = key.slice(expectedPrefix.length);
  return UUID_PDF_PATTERN.test(filePart);
}

function isMissingObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.$metadata?.httpStatusCode === 404 ||
    candidate.name === 'NoSuchKey' ||
    candidate.name === 'NotFound' ||
    candidate.Code === 'NoSuchKey' ||
    candidate.code === 'NoSuchKey'
  );
}

function storage() {
  const { R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ACCOUNT_ID || !R2_BUCKET_NAME || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  return {
    bucket: R2_BUCKET_NAME,
    client: new S3Client({
      region: 'auto',
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    }),
  };
}

export function isMaterialStorageReady() {
  return !!(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_BUCKET_NAME &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  );
}

export async function signMaterialUpload(key: string) {
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  try {
    return await getSignedUrl(
      config.client,
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ContentType: 'application/pdf',
      }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS },
    );
  } catch {
    throw new MaterialStorageUnavailableError();
  }
}

export async function signMaterialDownload(key: string) {
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  try {
    return await getSignedUrl(
      config.client,
      new GetObjectCommand({ Bucket: config.bucket, Key: key }),
      { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
    );
  } catch {
    throw new MaterialStorageUnavailableError();
  }
}

export async function verifyMaterialUpload(key: string, expectedSize: number) {
  if (!Number.isInteger(expectedSize) || expectedSize < 5 || expectedSize > MAX_MATERIAL_SIZE) {
    return false;
  }
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  try {
    const result = await config.client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    if (result.ContentLength !== expectedSize || result.ContentType?.toLowerCase() !== 'application/pdf') {
      return false;
    }
    const firstBytes = await config.client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: 'bytes=0-4' }),
    );
    const signature = await firstBytes.Body?.transformToByteArray();
    return signature ? Buffer.from(signature).subarray(0, 5).toString('ascii') === '%PDF-' : false;
  } catch (error) {
    if (isMissingObjectError(error)) return false;
    throw new MaterialStorageUnavailableError();
  }
}

export async function deleteMaterialObject(key: string) {
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  try {
    await config.client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (error) {
    if (isMissingObjectError(error)) return;
    throw new MaterialStorageUnavailableError();
  }
}
