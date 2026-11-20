import {
  S3Client,
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { MATERIAL_FILE_TYPES, type MaterialFileExtension } from './material-validation';

export const MAX_MATERIAL_SIZE = 10 * 1024 * 1024;
// Stay below the R2 Standard storage free allowance, leaving room for orphaned uploads.
export const MATERIAL_STORAGE_BUDGET = 8 * 1024 * 1024 * 1024;
export const UPLOAD_URL_TTL_SECONDS = 120;
export const DOWNLOAD_URL_TTL_SECONDS = 60;

const UUID_MATERIAL_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|md|doc|docx|ppt|pptx)$/i;

const ZIP_HEADER = [0x50, 0x4b, 0x03, 0x04];
const OLE2_HEADER = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ELF_HEADER = [0x7f, 0x45, 0x4c, 0x46];

export class MaterialStorageUnavailableError extends Error {
  constructor(message = 'File storage is temporarily unavailable. Try again shortly.') {
    super(message);
    this.name = 'MaterialStorageUnavailableError';
  }
}

export function getMaterialExtensionFromKey(key: string | null | undefined): MaterialFileExtension | null {
  if (!key) return null;
  const lastSlash = key.lastIndexOf('/');
  const filePart = lastSlash === -1 ? key : key.slice(lastSlash + 1);
  const match = UUID_MATERIAL_PATTERN.exec(filePart);
  return match ? (match[1].toLowerCase() as MaterialFileExtension) : null;
}

export function isValidMaterialStorageKey(key: string | null | undefined, offeringId: string): boolean {
  if (!key || !offeringId || offeringId.includes('/') || offeringId.includes('..') || offeringId.includes('\\')) {
    return false;
  }
  const expectedPrefix = `materials/${offeringId}/`;
  if (!key.startsWith(expectedPrefix)) return false;
  const filePart = key.slice(expectedPrefix.length);
  return UUID_MATERIAL_PATTERN.test(filePart);
}

function sanitizeDownloadSlug(title?: string): string {
  const slug = (title ?? '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'material';
}

function startsWithBytes(buf: Uint8Array, prefix: readonly number[]): boolean {
  if (buf.length < prefix.length) return false;
  return prefix.every((byte, idx) => buf[idx] === byte);
}

function isValidMarkdownSlice(bytes: Uint8Array, expectedSize: number): boolean {
  if (bytes.length === 0) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x00) return false;
  }

  const asciiPrefix = Buffer.from(bytes.subarray(0, 5)).toString('ascii');
  if (
    asciiPrefix === '%PDF-' ||
    startsWithBytes(bytes, ZIP_HEADER) ||
    startsWithBytes(bytes, OLE2_HEADER) ||
    startsWithBytes(bytes, ELF_HEADER) ||
    (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) // MZ executable header
  ) {
    return false;
  }

  let sliceToDecode = bytes;
  // If we capped the range read at 4096 bytes of a larger file, trim any split UTF-8 trailing sequence (max 3 bytes)
  if (expectedSize > 4096 && bytes.length === 4096) {
    let trim = 0;
    while (trim < 3 && bytes.length - trim > 0) {
      const b = bytes[bytes.length - 1 - trim];
      if ((b & 0x80) === 0) break; // ASCII byte
      trim += 1;
      if ((b & 0xc0) === 0xc0) break; // UTF-8 leading byte
    }
    if (trim > 0) {
      const leadByte = bytes[bytes.length - trim];
      const expectedSeqLen =
        (leadByte & 0xe0) === 0xc0 ? 2 : (leadByte & 0xf0) === 0xe0 ? 3 : (leadByte & 0xf8) === 0xf0 ? 4 : 1;
      if (trim < expectedSeqLen) {
        sliceToDecode = bytes.subarray(0, bytes.length - trim);
      }
    }
  }

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(sliceToDecode);
    return true;
  } catch {
    return false;
  }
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

export async function signMaterialUpload(key: string, contentType?: string) {
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  const ext = getMaterialExtensionFromKey(key);
  const spec = ext ? MATERIAL_FILE_TYPES[ext] : null;
  try {
    return await getSignedUrl(
      config.client,
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ContentType: contentType ?? spec?.contentType ?? 'application/pdf',
      }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS },
    );
  } catch {
    throw new MaterialStorageUnavailableError();
  }
}

export async function signMaterialDownload(key: string, title?: string) {
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  const ext = getMaterialExtensionFromKey(key);
  const spec = ext ? MATERIAL_FILE_TYPES[ext] : null;
  const slug = sanitizeDownloadSlug(title);
  try {
    return await getSignedUrl(
      config.client,
      new GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
        ...(spec
          ? {
              ResponseContentType: spec.contentType,
              ResponseContentDisposition: `${spec.disposition}; filename="${slug}.${spec.extension}"`,
            }
          : {}),
      }),
      { expiresIn: DOWNLOAD_URL_TTL_SECONDS },
    );
  } catch {
    throw new MaterialStorageUnavailableError();
  }
}

export async function verifyMaterialUpload(key: string, expectedSize: number) {
  const ext = getMaterialExtensionFromKey(key);
  const spec = ext ? MATERIAL_FILE_TYPES[ext] : null;
  if (!spec || !Number.isInteger(expectedSize) || expectedSize < spec.minSizeBytes || expectedSize > MAX_MATERIAL_SIZE) {
    return false;
  }
  const config = storage();
  if (!config) throw new MaterialStorageUnavailableError('R2 storage is not configured');
  try {
    const result = await config.client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    const actualType = result.ContentType?.split(';')[0].trim().toLowerCase();
    if (result.ContentLength !== expectedSize || actualType !== spec.contentType) {
      return false;
    }

    const range =
      spec.extension === 'pdf'
        ? 'bytes=0-4'
        : spec.extension === 'docx' || spec.extension === 'pptx'
          ? 'bytes=0-3'
          : spec.extension === 'doc' || spec.extension === 'ppt'
            ? 'bytes=0-7'
            : `bytes=0-${Math.min(expectedSize - 1, 4095)}`;

    const firstBytes = await config.client.send(
      new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: range }),
    );
    const raw = await firstBytes.Body?.transformToByteArray();
    if (!raw) return false;
    const bytes = new Uint8Array(raw);

    if (spec.extension === 'pdf') {
      return Buffer.from(bytes).subarray(0, 5).toString('ascii') === '%PDF-';
    }
    if (spec.extension === 'docx' || spec.extension === 'pptx') {
      return startsWithBytes(bytes, ZIP_HEADER);
    }
    if (spec.extension === 'doc' || spec.extension === 'ppt') {
      return startsWithBytes(bytes, OLE2_HEADER);
    }
    return isValidMarkdownSlice(bytes, expectedSize);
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
