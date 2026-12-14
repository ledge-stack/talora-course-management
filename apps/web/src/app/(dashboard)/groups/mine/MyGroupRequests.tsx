'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { ConfirmGroupCancellation, PendingGroupRequests, type PendingGroupRow } from '../PendingGroupRequests';
import { cancelPendingGroupRequest, loadPendingGroupLeaderContact } from '../pending-request-actions';

export default function MyGroupRequests({ rows, groupsHref }: { rows: PendingGroupRow[]; groupsHref: string }) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLElement>(null);
  const cancelling = useRef(false);
  const [target, setTarget] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [contacts, setContacts] = useState<Record<string, string | null>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadingContact, setLoadingContact] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<string[]>([]);
  const [error, setError] = useState('');
  const remaining = rows.filter(row => !row.requestId || !cancelled.includes(row.requestId));

  useEffect(() => {
    if (target) confirmation.current?.focus();
    else if (cancelled.length) heading.current?.focus();
  }, [target, cancelled]);

  async function showContact(groupId: string) {
    if (loadingContact) return;
    setLoadingContact(groupId);
    setErrors(current => ({ ...current, [groupId]: '' }));
    try {
      const phoneNumber = await loadPendingGroupLeaderContact(groupId);
      setContacts(current => ({ ...current, [groupId]: phoneNumber }));
    } catch (cause) {
      setErrors(current => ({ ...current, [groupId]: cause instanceof Error ? cause.message : 'Could not load leader contact.' }));
    } finally {
      setLoadingContact(null);
    }
  }

  async function cancel() {
    if (!target || cancelling.current) return;
    cancelling.current = true;
    setLoading(true);
    setError('');
    try {
      await cancelPendingGroupRequest(target);
      setCancelled(current => [...current, target]);
      setTarget(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel the request. Try again.');
    } finally {
      cancelling.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="my-group-empty my-group">
      {remaining.length > 0 ? (
        <PendingGroupRequests rows={remaining} isUserInGroup={false} headingRef={heading}
          leaderContacts={contacts} contactErrors={errors} loadingContactFor={loadingContact}
          loading={loading} onContact={id => void showContact(id)} onCancel={id => { setError(''); setTarget(id); }}
          title="Join request pending" />
      ) : (
        <section className="my-group-panel my-group-empty-state ledger-panel">
          <span className="my-group-empty-icon" aria-hidden="true">
            <Users size={20} strokeWidth={1.75} />
          </span>
          <h2 ref={heading} tabIndex={-1}>You haven’t joined a group</h2>
          <p className="my-group-muted">Browse open groups or request to join a group that reviews new members.</p>
          <Link href={groupsHref} className="btn-primary min-h-[44px]">Find a group</Link>
        </section>
      )}
      {cancelled.length > 0 && <p role="status" className="my-group-muted">Request cancelled.</p>}
      <ConfirmGroupCancellation confirming={!!target} confirmationRef={confirmation}
        isUserInGroup={false} loading={loading} onConfirm={() => void cancel()}
        onKeep={() => { setTarget(null); heading.current?.focus(); }} />
      {error && <p role="alert" className="my-group-overdue">{error}</p>}
    </div>
  );
}
