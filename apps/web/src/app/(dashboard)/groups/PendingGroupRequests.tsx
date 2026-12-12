'use client';

import type { Ref } from 'react';

export type PendingGroupRow = {
  groupId: string;
  label: string;
  leader?: string;
  requestId?: string;
  showContact?: boolean;
};

export function PendingGroupRequests({
  rows, isUserInGroup, headingRef, leaderContacts, contactErrors, loadingContactFor,
  loading, onContact, onCancel, title = 'Your pending group requests',
}: {
  rows: PendingGroupRow[];
  isUserInGroup: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
  leaderContacts: Record<string, string | null>;
  contactErrors: Record<string, string>;
  loadingContactFor: string | null;
  loading: boolean;
  onContact: (id: string) => void;
  onCancel: (id: string) => void;
  title?: string;
}) {
  return (
    <>
      {rows.length > 0 && <section className="ledger-panel p-4" id="pending-group-requests" aria-label="Your pending requests">
        <h2 ref={headingRef} tabIndex={-1} className="font-sans text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-text-secondary">
          {isUserInGroup ? 'You stay in your current group while a request is under review.' : 'You can cancel a request while it’s under review.'}
        </p>
        <ul>{rows.map(({ groupId, label, leader, requestId, showContact }) => {
          const contact = leaderContacts[groupId];
          const contactLoaded = Object.prototype.hasOwnProperty.call(leaderContacts, groupId);
          return (
            <li key={requestId ?? groupId} className="py-2 border-t border-border-subtle first:border-t-0">
              <div className="font-medium break-words">
                {label} — Pending
              </div>
              {leader && <div className="text-xs text-text-secondary">Leader: {leader}</div>}
              <div className="groups-request-actions">
                {showContact && (!contactLoaded ? (
                  <button type="button" className="btn-secondary" onClick={() => onContact(groupId)}
                    disabled={loadingContactFor === groupId}>
                    {loadingContactFor === groupId ? 'Loading contact…' : 'Show leader contact'}
                  </button>
                ) : contact && (
                  <a href={`tel:${contact}`} className="btn-secondary">Call leader ({contact})</a>
                ))}
                {requestId && (
                  <button type="button" className="btn-ghost groups-cancel-request" disabled={loading}
                    onClick={() => onCancel(requestId)}>
                    Cancel request
                  </button>
                )}
              </div>
              {showContact && contactLoaded && !contact && <p role="status" className="mt-2 text-xs text-text-secondary">No verified phone number available.</p>}
              {showContact && contactErrors[groupId] && <p role="status" className="mt-2 text-xs text-text-secondary">{contactErrors[groupId]}</p>}
            </li>
          );
        })}</ul>
      </section>}
    </>
  );
}

export function ConfirmGroupCancellation({
  confirming, confirmationRef, isUserInGroup, loading, onConfirm, onKeep,
}: {
  confirming: boolean;
  confirmationRef: Ref<HTMLElement>;
  isUserInGroup: boolean;
  loading: boolean;
  onConfirm: () => void;
  onKeep: () => void;
}) {
  return (
    <>
      {confirming && <section ref={confirmationRef} tabIndex={-1} className="ledger-panel p-4" aria-label="Confirm request cancellation">
        <h2 className="text-lg font-semibold">Cancel this pending request?</h2>
        <p>{isUserInGroup ? 'Your current membership stays the same. ' : ''}You can submit a new request later.</p>
        <div className="flex flex-wrap gap-2 mt-3"><button type="button" className="btn-primary" style={{ minHeight: '44px' }} disabled={loading} onClick={() => onConfirm()}>{loading ? 'Cancelling…' : 'Confirm cancellation'}</button><button type="button" className="btn-secondary" style={{ minHeight: '44px' }} disabled={loading} onClick={onKeep}>Keep request</button></div>
      </section>}
    </>
  );
}
