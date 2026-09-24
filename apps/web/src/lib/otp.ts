import { createHmac, randomInt, timingSafeEqual } from 'crypto';

export function createOtp(): string {
  return randomInt(100000, 1000000).toString();
}

export function hashOtp(code: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be configured');
  return createHmac('sha256', secret).update(code).digest('hex');
}

export function matchesOtp(stored: string | null, supplied: string): boolean {
  if (!stored || !/^\d{6}$/.test(supplied)) return false;
  const expected = Buffer.from(hashOtp(supplied), 'hex');
  const actual = Buffer.from(stored, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
