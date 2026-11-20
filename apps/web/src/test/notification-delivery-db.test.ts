import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '@talora/database';
import { buildNotificationDedupeKey, recordInAppNotification, recordInAppNotifications } from '../lib/notifications';
import { recoverPendingInAppNotifications, type WorkerPrismaClient } from '../../../worker/src/jobs';

const enabled = process.env.TALORA_IMPORT_DB_TEST === '1';
if (enabled) {
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/talora_import_test') {
    throw new Error('Database tests require the dedicated local talora_import_test database.');
  }
}

describe.skipIf(!enabled)('notification delivery and worker recovery against disposable PostgreSQL', () => {
  const id = randomUUID();
  let institutionId = '';
  let userId = '';

  beforeAll(async () => {
    const inst = await db.institution.create({
      data: { name: 'Synthetic Notif Institution', code: `notif-${id}` },
    });
    institutionId = inst.id;
    const user = await db.user.create({
      data: {
        institutionId,
        email: `notif-${id}@synthetic.example.test`,
        fullName: 'Synthetic Notif Student',
        passwordHash: 'synthetic-hash',
      },
    });
    userId = user.id;
  }, 30_000);

  afterAll(async () => {
    if (userId) await db.notification.deleteMany({ where: { userId } });
    if (institutionId) {
      await db.user.deleteMany({ where: { institutionId } });
      await db.institution.deleteMany({ where: { id: institutionId } });
    }
    await db.$disconnect();
  }, 30_000);

  it('rolls back notification writes on transaction abort and deduplicates retries in Postgres', async () => {
    const rolledBackKey = buildNotificationDedupeKey(['rollback', id, userId]);
    await expect(
      db.$transaction(async tx => {
        await recordInAppNotification(tx, {
          userId,
          title: 'Transient event',
          message: 'Should roll back cleanly',
          referenceId: id,
          referenceType: 'ANNOUNCEMENT',
          dedupeKey: rolledBackKey,
        });
        throw new Error('forced rollback');
      }),
    ).rejects.toThrow('forced rollback');

    expect(await db.notification.count({ where: { dedupeKey: rolledBackKey } })).toBe(0);

    const retryKey = buildNotificationDedupeKey(['announcement', id, userId]);
    await db.$transaction(async tx => {
      const first = await recordInAppNotifications(tx, [
        {
          userId,
          title: 'Lab Move',
          message: 'Room 4B',
          referenceId: id,
          referenceType: 'ANNOUNCEMENT',
          dedupeKey: retryKey,
        },
      ]);
      const second = await recordInAppNotifications(tx, [
        {
          userId,
          title: 'Lab Move',
          message: 'Room 4B',
          referenceId: id,
          referenceType: 'ANNOUNCEMENT',
          dedupeKey: retryKey,
        },
      ]);
      expect(first.count).toBe(1);
      expect(second.count).toBe(0);
    });

    expect(await db.notification.count({ where: { dedupeKey: retryKey } })).toBe(1);
  });

  it('recovers stale pending IN_APP rows and transitions exhausted rows to FAILED once', async () => {
    const past = new Date(Date.now() - 120_000);
    const pendingKey = buildNotificationDedupeKey(['pending-recover', id, userId]);
    const maxedKey = buildNotificationDedupeKey(['pending-fail', id, userId]);

    await db.notification.createMany({
      data: [
        {
          userId,
          title: 'Pending recovery',
          message: 'Should recover',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'PENDING',
          deliveryAttempts: 1,
          deliveredAt: null,
          dedupeKey: pendingKey,
          createdAt: past,
        },
        {
          userId,
          title: 'Pending exhausted',
          message: 'Should fail cleanly',
          deliveryChannel: 'IN_APP',
          deliveryStatus: 'PENDING',
          deliveryAttempts: 5,
          deliveredAt: null,
          dedupeKey: maxedKey,
          createdAt: past,
        },
      ],
    });

    const firstRun = await recoverPendingInAppNotifications(db as unknown as WorkerPrismaClient, new Date());
    expect(firstRun.recovered).toBeGreaterThanOrEqual(1);
    expect(firstRun.failed).toBeGreaterThanOrEqual(1);

    const recoveredRow = await db.notification.findUniqueOrThrow({ where: { dedupeKey: pendingKey } });
    expect(recoveredRow.deliveryStatus).toBe('DELIVERED');
    expect(recoveredRow.deliveryAttempts).toBe(2);
    expect(recoveredRow.deliveredAt).toBeTruthy();

    const failedRow = await db.notification.findUniqueOrThrow({ where: { dedupeKey: maxedKey } });
    expect(failedRow.deliveryStatus).toBe('FAILED');
    expect(failedRow.lastErrorCode).toBe('MAX_ATTEMPTS_EXCEEDED');

    const secondRun = await recoverPendingInAppNotifications(db as unknown as WorkerPrismaClient, new Date());
    expect(secondRun.scanned).toBe(0);
  });
});
