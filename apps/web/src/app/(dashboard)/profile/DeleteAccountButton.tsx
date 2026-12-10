'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function DeleteAccountButton({ userId }: { userId: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function deleteAccount() {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`/api/v1/users/${userId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error();
      router.replace('/login');
      router.refresh();
    } catch {
      setError('Could not delete your account. Try again.');
      inFlight.current = false;
      setLoading(false);
    }
  }

  return (
    <>
      <button type="button" className="btn-secondary profile-delete" onClick={() => {
        setError('');
        dialog.current?.showModal();
      }}>Delete account</button>
      <dialog ref={dialog} className="ledger-panel profile-delete-dialog" aria-labelledby="delete-account-heading"
        aria-describedby="delete-account-description" onCancel={event => {
          if (inFlight.current) event.preventDefault();
        }}>
        <h2 id="delete-account-heading">Delete your account?</h2>
        <p id="delete-account-description">This permanently closes your Talora account.</p>
        {error && <p role="alert">{error}</p>}
        <div className="profile-confirm-actions">
          <button type="button" autoFocus className="btn-secondary" disabled={loading} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="btn-secondary profile-delete" disabled={loading} onClick={() => void deleteAccount()}>
            {loading ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </dialog>
    </>
  );
}
