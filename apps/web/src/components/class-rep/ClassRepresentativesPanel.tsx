'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ShieldCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Alert, AlertDescription } from '@/components/ui/alert';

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
    <Card aria-labelledby="class-reps-heading">
      <CardContent className="flex flex-col gap-4.5 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="eyebrow mb-1 inline-flex items-center gap-1.5">
              <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" className="text-info" />
              Same-class co-rep delegation
            </div>
            <h2
              id="class-reps-heading"
              className="m-0 font-bold text-xl text-text-primary"
            >
              Class representatives · {className}
            </h2>
            <p className="mt-1 mb-0 text-[0.85rem] text-text-secondary">
              Appoint or remove co-representatives strictly within this class cohort. Only verified students actively enrolled in this class appear below.
            </p>
          </div>

          <Badge variant="info" className="text-xs px-2.5 py-1">
            <Users size={13} strokeWidth={1.75} aria-hidden="true" />
            {representatives.length} active
          </Badge>
        </div>

        {loadError && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div role="status" aria-live="polite" className="py-3 text-sm text-text-secondary">
            Loading class representatives…
          </div>
        ) : (
          <>
            <ul className="m-0 grid list-none gap-2.5 p-0">
              {representatives.map((rep) => {
                const disabledRemove = onlyOneRepLeft || removingId === rep.id;
                return (
                  <li
                    key={rep.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-bg-surface-hover px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-[0.9375rem] text-text-primary">
                          {rep.fullName}
                        </strong>
                        {rep.isCurrentUser && (
                          <Badge variant="info">You</Badge>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-text-secondary">
                        {formatIdentifiers(rep)}
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      disabled={disabledRemove}
                      onClick={() => setPendingRemove(rep)}
                      className={disabledRemove ? 'text-text-muted text-[0.8125rem]' : 'text-danger text-[0.8125rem] hover:bg-danger-bg'}
                    >
                      <UserMinus size={15} strokeWidth={1.75} aria-hidden="true" />
                      {rep.isCurrentUser ? 'Step down' : 'Remove'}
                    </Button>
                  </li>
                );
              })}
            </ul>

            {onlyOneRepLeft && representatives.length === 1 && (
              <p className="m-0 text-[0.8rem] text-text-muted">
                At least one representative must remain active for this class. Appoint a co-rep before stepping down.
              </p>
            )}

            <form
              onSubmit={handleAppoint}
              noValidate
              className="flex flex-col gap-3 border-t border-border-subtle pt-3.5"
            >
              {eligibleStudents.length > 5 && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={filterInputId}>
                    Filter verified classmates
                  </Label>
                  <Input
                    id={filterInputId}
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Filter by name, student no., or reg. no."
                  />
                </div>
              )}

              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-[1_1_260px] flex flex-col gap-1.5">
                  <Label htmlFor={selectId}>
                    Appoint a co-representative
                  </Label>
                  <NativeSelect
                    ref={selectRef}
                    id={selectId}
                    required
                    value={selectedUserId}
                    aria-invalid={selectError ? 'true' : 'false'}
                    aria-describedby={selectError ? selectErrorId : undefined}
                    disabled={submitting || eligibleStudents.length === 0}
                    onChange={(e) => {
                      setSelectedUserId(e.target.value);
                      if (e.target.value) setSelectError('');
                    }}
                    className={selectError ? 'border-danger' : undefined}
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
                  </NativeSelect>
                  {selectError && (
                    <p id={selectErrorId} className="mt-1 mb-0 text-[0.78rem] text-danger">
                      {selectError}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="w-full sm:w-auto shrink-0"
                  disabled={submitting || eligibleStudents.length === 0}
                >
                  <UserPlus size={16} strokeWidth={1.75} aria-hidden="true" />
                  {submitting ? 'Appointing…' : 'Appoint co-rep'}
                </Button>
              </div>

              {submitError && (
                <Alert role="alert" variant="destructive">
                  <AlertDescription>{submitError}</AlertDescription>
                </Alert>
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
      </CardContent>
    </Card>
  );
}
