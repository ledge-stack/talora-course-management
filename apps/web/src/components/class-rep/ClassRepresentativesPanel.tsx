'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ShieldCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';

export interface ClassRepPerson {
  id: string;
  fullName: string;
  studentNumber: string | null;
  registrationNumber: string | null;
  isCurrentUser?: boolean;
}

interface ClassRepresentativesPanelProps {
  classId: string;
  className: string;
}

function formatIdentifiers(person: Pick<ClassRepPerson, 'studentNumber' | 'registrationNumber'>): string {
  const parts = [person.studentNumber, person.registrationNumber].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(' · ') : 'Verified student';
}

export function ClassRepresentativesPanel({ classId, className }: ClassRepresentativesPanelProps) {
  const [representatives, setRepresentatives] = useState<ClassRepPerson[]>([]);
  const [eligibleStudents, setEligibleStudents] = useState<ClassRepPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [filterQuery, setFilterQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectError, setSelectError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [pendingRemove, setPendingRemove] = useState<ClassRepPerson | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const selectRef = useRef<HTMLSelectElement | null>(null);
  const filterInputId = useId();
  const selectId = useId();
  const selectErrorId = useId();

  const loadRepresentatives = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`/api/v1/classes/${encodeURIComponent(classId)}/representatives`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Unable to load class representatives.');
      }
      setRepresentatives(Array.isArray(data?.representatives) ? (data.representatives as ClassRepPerson[]) : []);
      setEligibleStudents(Array.isArray(data?.eligibleStudents) ? (data.eligibleStudents as ClassRepPerson[]) : []);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load class representatives.');
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    setSelectedUserId('');
    setSelectError('');
    setSubmitError('');
    setFilterQuery('');
    void loadRepresentatives();
  }, [loadRepresentatives]);

  const filteredCandidates = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return eligibleStudents;
    return eligibleStudents.filter((student) => {
      const hay = `${student.fullName} ${student.studentNumber ?? ''} ${student.registrationNumber ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [eligibleStudents, filterQuery]);

  const handleAppoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!selectedUserId) {
      setSelectError('Select a verified classmate from this cohort before appointing.');
      selectRef.current?.focus();
      return;
    }

    setSelectError('');
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/classes/${encodeURIComponent(classId)}/representatives`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selectedUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Could not appoint co-representative.');
      }

      const appointedName =
        typeof data?.representative?.fullName === 'string' ? data.representative.fullName : 'Student';
      toast.success(`${appointedName} appointed as co-representative for ${className}.`);
      setSelectedUserId('');
      setFilterQuery('');
      await loadRepresentatives();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not appoint co-representative.';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (rep: ClassRepPerson) => {
    setRemovingId(rep.id);
    try {
      const res = await fetch(
        `/api/v1/classes/${encodeURIComponent(classId)}/representatives/${encodeURIComponent(rep.id)}`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data?.message === 'string' ? data.message : 'Could not remove representative.');
      }

      if (data?.selfRemoved) {
        toast.success('You stepped down as class representative. Redirecting to sign in…');
        window.location.assign('/login');
        return;
      }

      toast.success(`Removed ${rep.fullName} from ${className} representatives.`);
      await loadRepresentatives();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not remove representative.');
    } finally {
      setRemovingId(null);
    }
  };

  const onlyOneRepLeft = representatives.length <= 1;

  return (
    <section
      className="study-panel"
      aria-labelledby="class-reps-heading"
      style={{ display: 'flex', flexDirection: 'column', gap: '1.125rem', padding: '1.25rem' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.25rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--color-info)' }} />
            Same-class co-rep delegation
          </div>
          <h2
            id="class-reps-heading"
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontStyle: 'italic',
              fontWeight: 700,
              fontSize: '1.25rem',
              color: 'var(--color-text-primary)',
            }}
          >
            Class representatives · {className}
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            Appoint or remove co-representatives strictly within this class cohort. Only verified students actively enrolled in this class appear below.
          </p>
        </div>

        <span
          className="badge"
          style={{
            background: 'var(--color-info-bg)',
            color: 'var(--color-info)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.75rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
          }}
        >
          <Users size={13} strokeWidth={1.75} aria-hidden="true" />
          {representatives.length} active
        </span>
      </div>

      {loadError && (
        <div
          role="alert"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            background: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger)',
            color: 'var(--color-danger)',
            fontSize: '0.85rem',
          }}
        >
          {loadError}
        </div>
      )}

      {loading ? (
        <div role="status" aria-live="polite" style={{ padding: '0.75rem 0', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
          Loading class representatives…
        </div>
      ) : (
        <>
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'grid',
              gap: '0.625rem',
            }}
          >
            {representatives.map((rep) => {
              const disabledRemove = onlyOneRepLeft || removingId === rep.id;
              return (
                <li
                  key={rep.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    flexWrap: 'wrap',
                    padding: '0.75rem 0.875rem',
                    borderRadius: '8px',
                    background: 'var(--color-bg-surface-hover)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.9375rem', color: 'var(--color-text-primary)' }}>
                        {rep.fullName}
                      </strong>
                      {rep.isCurrentUser && (
                        <span
                          className="badge"
                          style={{
                            background: 'var(--color-info-bg)',
                            color: 'var(--color-info)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.7rem',
                          }}
                        >
                          You
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        marginTop: '0.2rem',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.75rem',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {formatIdentifiers(rep)}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={disabledRemove}
                    onClick={() => setPendingRemove(rep)}
                    style={{
                      minHeight: '44px',
                      color: disabledRemove ? 'var(--color-text-muted)' : 'var(--color-danger)',
                      gap: '0.35rem',
                      fontSize: '0.8125rem',
                      cursor: disabledRemove ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <UserMinus size={15} strokeWidth={1.75} aria-hidden="true" />
                    {rep.isCurrentUser ? 'Step down' : 'Remove'}
                  </button>
                </li>
              );
            })}
          </ul>

          {onlyOneRepLeft && representatives.length === 1 && (
            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
              At least one representative must remain active for this class. Appoint a co-rep before stepping down.
            </p>
          )}

          <form
            onSubmit={handleAppoint}
            noValidate
            style={{
              paddingTop: '0.875rem',
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            {eligibleStudents.length > 5 && (
              <div>
                <label htmlFor={filterInputId} className="label">
                  Filter verified classmates
                </label>
                <input
                  id={filterInputId}
                  type="text"
                  className="input"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter by name, student no., or reg. no."
                  style={{ minHeight: '44px' }}
                />
              </div>
            )}

            <div
              style={{
                display: 'flex',
                gap: '0.75rem',
                alignItems: 'flex-end',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <label htmlFor={selectId} className="label">
                  Appoint a co-representative
                </label>
                <select
                  ref={selectRef}
                  id={selectId}
                  required
                  className="select"
                  value={selectedUserId}
                  aria-invalid={selectError ? 'true' : 'false'}
                  aria-describedby={selectError ? selectErrorId : undefined}
                  disabled={submitting || eligibleStudents.length === 0}
                  onChange={(e) => {
                    setSelectedUserId(e.target.value);
                    if (e.target.value) setSelectError('');
                  }}
                  style={{
                    width: '100%',
                    minHeight: '44px',
                    borderColor: selectError ? 'var(--color-danger)' : undefined,
                  }}
                >
                  <option value="" disabled>
                    {eligibleStudents.length === 0
                      ? 'No additional verified classmates available'
                      : filteredCandidates.length === 0
                        ? 'No classmates match your filter'
                        : 'Select an enrolled classmate…'}
                  </option>
                  {filteredCandidates.map((student) => (
                    <option key={student.id} value={student.id}>
                      {student.fullName} ({formatIdentifiers(student)})
                    </option>
                  ))}
                </select>
                {selectError && (
                  <p id={selectErrorId} style={{ margin: '0.35rem 0 0', fontSize: '0.78rem', color: 'var(--color-danger)' }}>
                    {selectError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                className="btn-primary"
                disabled={submitting || eligibleStudents.length === 0}
                style={{ minHeight: '44px', gap: '0.45rem', flexShrink: 0 }}
              >
                <UserPlus size={16} strokeWidth={1.75} aria-hidden="true" />
                {submitting ? 'Appointing…' : 'Appoint co-rep'}
              </button>
            </div>

            {submitError && (
              <div
                role="alert"
                style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '8px',
                  background: 'var(--color-danger-bg)',
                  color: 'var(--color-danger)',
                  fontSize: '0.85rem',
                }}
              >
                {submitError}
              </div>
            )}
          </form>
        </>
      )}

      <ConfirmModal
        isOpen={pendingRemove !== null}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => {
          if (pendingRemove) {
            void handleRemove(pendingRemove);
          }
        }}
        title={
          pendingRemove?.isCurrentUser
            ? `Step down from ${className}?`
            : `Remove ${pendingRemove?.fullName ?? 'representative'}?`
        }
        description={
          pendingRemove?.isCurrentUser
            ? 'Your Class Representative permissions for this cohort will end immediately and your active session will sign out.'
            : `${pendingRemove?.fullName ?? 'This student'} will lose Class Representative permissions for ${className} immediately while remaining an enrolled student.`
        }
        confirmText={pendingRemove?.isCurrentUser ? 'Step down' : 'Remove representative'}
        destructive
      />
    </section>
  );
}
