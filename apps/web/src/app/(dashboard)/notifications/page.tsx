import { loadCurrentScope } from '@/lib/authorization';
import { logError } from '@talora/observability';
import React from 'react';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { cookies } from 'next/headers';
import { db } from '@talora/database';
import { headers } from 'next/headers';
import NotificationActionButtons from './NotificationActionButtons';
import Link from 'next/link';

const destination: Record<string, string> = {
  MATERIAL: '/materials', ANNOUNCEMENT: '/announcements', ASSIGNMENT: '/assignments',
  ISSUE: '/issues', GROUP_CHANGE_REQUEST: '/groups/requests', GROUP_ARCHIVED: '/groups',
};

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const scopeHeader = (await headers()).get('x-user-scope');
  let notifications: any[] = [];
  const { page: requestedPage } = await searchParams;
  const page = Math.max(1, Number.parseInt(requestedPage || '1', 10) || 1);
  let hasMore = false;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);

      const dbNotifications = await db.notification.findMany({
        where: { userId: payload.userId, deliveryStatus: 'DELIVERED' },
        orderBy: { createdAt: 'desc' }, skip: (page - 1) * 30, take: 31,
      });
      hasMore = dbNotifications.length > 30;

      notifications = dbNotifications.slice(0, 30).map(n => ({
        id: n.id,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        href: n.referenceType ? destination[n.referenceType] : undefined,
        date: new Date(n.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      }));
    } catch (e) {
      logError('Failed to load notifications page', e, { module: 'Notifications', action: 'SSR_LOAD' });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
      {/* Header */}
      <header className="page-header">
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>Notifications</div>
          <h1>Stay in the loop</h1>
          <p>Course resources, group changes, assignments, and announcements land here</p>
        </div>
      </header>

      {/* Main Content Card */}
      <div className="ledger-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '1.5rem' }}>
          {notifications.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
              {page > 1 ? 'No older notifications on this page.' : "You're all caught up — no notifications."}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {notifications.map((notif) => (
                <div key={notif.id} style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', padding: '1rem', borderRadius: '8px', background: notif.isRead ? 'transparent' : 'var(--color-bg-surface-hover)', boxShadow: notif.isRead ? 'none' : 'inset 3px 0 0 var(--color-primary)' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.25rem' }}>
                      <div style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontWeight: 600, color: notif.isRead ? 'var(--color-text-secondary)' : 'var(--color-text-primary)' }}>
                        {notif.title}
                      </div>
                      <div className="reg-number">
                        {notif.date}
                      </div>
                    </div>
                    <div style={{ fontSize: '0.875rem', color: notif.isRead ? 'var(--color-text-muted)' : 'var(--color-text-secondary)' }}>
                      {notif.message}
                    </div>
                    {notif.href && <Link href={notif.href} style={{ color: 'var(--color-primary)', fontSize: '0.8125rem', display: 'inline-block', marginTop: '0.5rem' }}>View details →</Link>}
                  </div>
                  {!notif.isRead && (
                    <NotificationActionButtons notificationId={notif.id} />
                  )}
                </div>
              ))}
            </div>
          )}
          {(page > 1 || hasMore) && <nav aria-label="Notification pages" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.5rem' }}>
            {page > 1 ? <Link href={`/notifications?page=${page - 1}`}>← Newer</Link> : <span />}
            {hasMore && <Link href={`/notifications?page=${page + 1}`}>Older →</Link>}
          </nav>}
        </div>
      </div>
    </div>
  );
}
