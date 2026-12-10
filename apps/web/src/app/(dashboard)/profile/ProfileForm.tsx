'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ProfileForm({ user }: { user: { id: string; fullName: string; studentNumber: string | null; registrationNumber: string | null; phoneNumber: string | null } }) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  
  const [formData, setFormData] = useState({
    fullName: user.fullName,
    studentNumber: user.studentNumber || '',
    registrationNumber: user.registrationNumber || '',
    phoneNumber: user.phoneNumber || ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess('');

    try {
      const res = await fetch(`/api/v1/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });

      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to update profile');
      }

      if (data.emailChanged) {
        // If email changed, they've been logged out. Redirect to login.
        router.push('/login');
        return;
      }

      if (res.status === 202) {
        setSuccess(data.message || 'Your identifier change was sent to your institution administrator for review.');
      }

      setIsEditing(false);
      router.refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!isEditing) {
    return (
      <div className="ledger-panel" style={{ padding: '1.5rem', position: 'relative' }}>
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="btn-ghost"
          style={{ position: 'absolute', top: '1.5rem', right: '1.5rem', padding: '0.4rem' }}
          title="Edit profile"
          aria-label="Edit profile"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
        </button>
        
        <h2 style={{ marginTop: 0, marginBottom: '1.25rem' }}>Personal details</h2>
        {success && <p role="status" aria-live="polite" style={{ padding: '0.75rem', background: 'var(--color-success-bg)', color: 'var(--color-success)', borderRadius: '8px' }}>{success}</p>}
        
        <dl className="profile-details">
          <div><dt>Full name</dt><dd>{user.fullName}</dd></div>
          <div><dt>Phone number</dt><dd>{user.phoneNumber || 'Not set'}</dd></div>
          <div><dt>Student number</dt><dd>{user.studentNumber || 'Not set'}</dd></div>
          <div><dt>Registration number</dt><dd>{user.registrationNumber || 'Not set'}</dd></div>
        </dl>
      </div>
    );
  }

  return (
    <div className="ledger-panel" style={{ padding: '1.5rem' }}>
      <h2 id="edit-profile-heading">Edit profile</h2>
      
      {error && (
        <div role="alert" style={{ padding: '0.75rem', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderRadius: '8px', fontSize: '0.875rem', marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      <form aria-labelledby="edit-profile-heading" className="profile-form-limit" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label htmlFor="profile-full-name" style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)' }}>Full name</label>
          <input
            id="profile-full-name"
            name="fullName"
            autoComplete="name"
            type="text"
            className="input"
            value={formData.fullName}
            onChange={e => setFormData({...formData, fullName: e.target.value})}
            required
          />
        </div>
        <div>
          <label htmlFor="profile-student-number" style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)' }}>Student number</label>
          <input
            id="profile-student-number"
            name="studentNumber"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            type="text"
            className="input"
            value={formData.studentNumber}
            onChange={e => setFormData({...formData, studentNumber: e.target.value})}
            required
          />
        </div>
        <div>
          <label htmlFor="profile-registration-number" style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)' }}>Registration number</label>
          <input
            id="profile-registration-number"
            name="registrationNumber"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            type="text"
            className="input"
            value={formData.registrationNumber}
            onChange={e => setFormData({...formData, registrationNumber: e.target.value.toUpperCase()})}
            required
          />
        </div>
        <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', margin: 0 }}>If a number is already in use, your change will be sent to an institution administrator for review. School email verification confirms mailbox access only.</p>
        <div>
          <span style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)' }}>Phone number</span>
          <p className="reg-number" style={{ margin: 0 }}>{formData.phoneNumber || 'Not set'}</p>
          <small style={{ color: 'var(--color-text-secondary)' }}>Phone numbers are verified separately and required for student accounts.</small>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
          <button type="button" onClick={() => setIsEditing(false)} className="btn-secondary">Cancel</button>
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
