'use client';

import { useEffect, useRef } from 'react';
import styles from './ArchiveGroupDialog.module.css';

export default function ArchiveGroupDialog({ name, hasMembers, busy, error, onConfirm, onClose }: {
  name: string;
  hasMembers: boolean;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);

  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="archive-title" aria-describedby="archive-description"
    onCancel={event => { if (busy) event.preventDefault(); }} onClose={onClose}>
    <h2 id="archive-title" className="text-xl font-semibold">Archive {name}?</h2>
    <p id="archive-description" className="text-text-secondary mt-3">
      This group will disappear from active lists and pending requests will be closed. Its membership and assignment history will be retained, and other groups will keep their numbers.
    </p>
    {hasMembers && <p className="text-text-secondary mt-3">Current members will be released to join another active group while this group&apos;s membership and assignment history is preserved.</p>}
    {error && <p role="alert" className="text-danger mt-3">{error}</p>}
    <div className="flex flex-wrap justify-end gap-3 mt-5">
      <button type="button" className="btn-secondary" style={{ minHeight: '44px' }} autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Keep group</button>
      <button type="button" className="btn-primary" style={{ minHeight: '44px' }} disabled={busy} onClick={onConfirm}>{busy ? 'Archiving…' : 'Archive group'}</button>
    </div>
  </dialog>;
}
