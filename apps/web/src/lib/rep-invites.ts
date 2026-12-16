import { createHmac, randomBytes } from 'crypto';
import { safeRedirectPath } from '@/lib/safe-redirect';

export { safeRedirectPath };

export const REP_INVITE_MIN_HOURS = 1;
export const REP_INVITE_MAX_HOURS = 168;
export const REP_INVITE_DEFAULT_HOURS = 72;
export const REP_INVITE_MAX_NOTE_LENGTH = 120;

export type RepInviteStatus = 'ACTIVE' | 'CLAIMED' | 'REVOKED' | 'EXPIRED';

export function createRepInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRepInviteToken(rawToken: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be configured');
  }
  return createHmac('sha256', secret)
    .update(`rep-invite:${rawToken.trim()}`)
    .digest('hex');
}

export function deriveRepInviteStatus(
  invite: { claimedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): RepInviteStatus {
  if (invite.claimedAt) return 'CLAIMED';
  if (invite.revokedAt) return 'REVOKED';
  if (invite.expiresAt <= now) return 'EXPIRED';
  return 'ACTIVE';
}

export function getRequestOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall back to request URL origin when NEXT_PUBLIC_APP_URL is invalid.
    }
  }
  return new URL(request.url).origin;
}

export function buildRepInvitePath(rawToken: string): string {
  return `/invite/rep/${encodeURIComponent(rawToken)}`;
}
