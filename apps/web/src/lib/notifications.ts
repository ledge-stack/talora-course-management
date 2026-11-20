import type { Prisma } from '@talora/database';
import { createHash } from 'node:crypto';

export const SUPPORTED_NOTIFICATION_CHANNELS = ['IN_APP'] as const;
export type SupportedNotificationChannel = (typeof SUPPORTED_NOTIFICATION_CHANNELS)[number];

export interface InAppNotificationInput {
  userId: string;
  title: string;
  message: string;
  referenceId?: string | null;
  referenceType?: string | null;
  dedupeKey: string;
}

type NotificationTx = Pick<Prisma.TransactionClient, 'notification'>;

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

/**
 * Builds a deterministic, length-bounded deduplication key from event and recipient identifiers.
 * Never embeds free-form notification body content or personal contact details.
 */
export function buildNotificationDedupeKey(parts: readonly string[]): string {
  const normalized = parts.map(part => String(part).trim()).join(':');
  if (normalized.length <= 160) return normalized;
  return `nk:${createHash('sha256').update(normalized).digest('hex')}`;
}

function buildNotificationRecord(input: InAppNotificationInput, now: Date) {
  return {
    userId: input.userId,
    title: input.title,
    message: input.message,
    ...(input.referenceId !== undefined ? { referenceId: input.referenceId } : {}),
    ...(input.referenceType !== undefined ? { referenceType: input.referenceType } : {}),
    isRead: false,
    readAt: null,
    deliveryChannel: 'IN_APP' as const,
    deliveryStatus: 'DELIVERED' as const,
    deliveryAttempts: 1,
    deliveredAt: now,
    lastAttemptAt: now,
    dedupeKey: input.dedupeKey,
  };
}

/**
 * Records a single in-app notification atomically with the caller's transaction.
 * Callers inside PostgreSQL transactions should guard state transitions before invoking
 * or use `recordInAppNotifications` (which uses `ON CONFLICT DO NOTHING` via `skipDuplicates`).
 */
export async function recordInAppNotification(
  tx: NotificationTx,
  input: InAppNotificationInput,
  now: Date = new Date(),
): Promise<{ created: boolean; deduplicated: boolean }> {
  try {
    await tx.notification.create({
      data: buildNotificationRecord(input, now),
    });
    return { created: true, deduplicated: false };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { created: false, deduplicated: true };
    }
    throw error;
  }
}

/**
 * Records a batch of in-app notifications atomically and idempotently using `skipDuplicates`.
 */
export async function recordInAppNotifications(
  tx: NotificationTx,
  inputs: readonly InAppNotificationInput[],
  now: Date = new Date(),
): Promise<{ count: number }> {
  if (inputs.length === 0) return { count: 0 };
  const result = await tx.notification.createMany({
    data: inputs.map(input => buildNotificationRecord(input, now)),
    skipDuplicates: true,
  });
  return { count: result?.count ?? 0 };
}
