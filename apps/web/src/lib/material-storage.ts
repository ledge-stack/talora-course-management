import { S3Client, DeleteObjectCommand, HeadObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const MAX_MATERIAL_SIZE = 10 * 1024 * 1024;
// Stay below the R2 Standard storage free allowance, leaving room for orphaned uploads.
export const MATERIAL_STORAGE_BUDGET = 8 * 1024 * 1024 * 1024;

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
  return !!(process.env.R2_ACCOUNT_ID && process.env.R2_BUCKET_NAME &&
    process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY);
}

export async function signMaterialUpload(key: string) {
  const config = storage();
  if (!config) throw new Error('R2 storage is not configured');
  return getSignedUrl(config.client, new PutObjectCommand({
    Bucket: config.bucket, Key: key, ContentType: 'application/pdf',
  }), { expiresIn: 120 });
}

export async function signMaterialDownload(key: string) {
  const config = storage();
  if (!config) throw new Error('R2 storage is not configured');
  return getSignedUrl(config.client, new GetObjectCommand({ Bucket: config.bucket, Key: key }), { expiresIn: 60 });
}

export async function verifyMaterialUpload(key: string, expectedSize: number) {
  const config = storage();
  if (!config) throw new Error('R2 storage is not configured');
  const result = await config.client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
  if (result.ContentLength !== expectedSize || expectedSize < 5 || expectedSize > MAX_MATERIAL_SIZE ||
      result.ContentType?.toLowerCase() !== 'application/pdf') return false;
  const firstBytes = await config.client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: 'bytes=0-4' }));
  const signature = await firstBytes.Body?.transformToByteArray();
  return signature ? Buffer.from(signature).toString('ascii') === '%PDF-' : false;
}

export async function deleteMaterialObject(key: string) {
  const config = storage();
  if (!config) throw new Error('R2 storage is not configured');
  await config.client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
}
