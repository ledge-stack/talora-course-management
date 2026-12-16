'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  describeEnrollmentState,
  type EnrollmentParticipationStatus,
} from '@/lib/activation-state';

type Offering = {
  id: string;
  unit: { code: string; title: string; lecturerName?: string | null };
  class: { name: string };
  term: { name: string };
  requiresEnrollmentApproval: boolean;
  reapplicationRequiresApproval: boolean;
  enrollment: { id: string; status: EnrollmentParticipationStatus; decisionReason: string | null } | null;
};

type FilteredClass = {
  id: string;
  name: string;
  year: number;
};

type EnrollmentResult = Offering & { status: 'ACTIVE' | 'PENDING' };

export default function EnrollPage() {
  const router = useRouter();
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [enrolledOffering, setEnrolledOffering] = useState<EnrollmentResult | null>(null);
  const [activeOfferingNotice, setActiveOfferingNotice] = useState('');
  const [hasFreshList, setHasFreshList] = useState(false);
  const [search, setSearch] = useState('');
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [withdrawalNotice, setWithdrawalNotice] = useState('');
  const [schoolEmailVerified, setSchoolEmailVerified] = useState<boolean | null>(null);
  const [phoneVerified, setPhoneVerified] = useState<boolean | null>(null);
  const [classFilterId, setClassFilterId] = useState<string | null>(null);
  const [classFilterReady, setClassFilterReady] = useState(false);
  const [filteredClass, setFilteredClass] = useState<FilteredClass | null>(null);

  const actionBusyRef = useRef(false);
  const confirmHeadingRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (confirmWithdrawId) {
      confirmHeadingRef.current?.focus();
    }
  }, [confirmWithdrawId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedClass = params.get('class')?.trim() || null;
    setClassFilterId(requestedClass);
    setClassFilterReady(true);
  }, []);

  const loadPageData = useCallback(async (showLoading = true, activeClassId: string | null = classFilterId) => {
    if (showLoading) setLoading(true);
    setLoadError('');
    try {
      const offeringsUrl = activeClassId
        ? `/api/v1/offerings?view=participation&classId=${encodeURIComponent(activeClassId)}`
        : '/api/v1/offerings?view=participation';
      const [offeringResponse, profileResponse] = await Promise.all([
        fetch(offeringsUrl),
        fetch('/api/v1/me'),
      ]);
      if (!offeringResponse.ok || !profileResponse.ok) {
        throw new Error('Could not load your courses and verification status.');
      }
      const [offeringPayload, payload] = await Promise.all([offeringResponse.json(), profileResponse.json()]);
      if (!Array.isArray(offeringPayload.data) || !payload.user) {
        throw new Error('Could not read your courses and verification status.');
      }
      setOfferings(offeringPayload.data);
      setFilteredClass(offeringPayload.filteredClass ?? null);
      setSchoolEmailVerified(Boolean(payload.user?.schoolEmailVerified));
      setPhoneVerified(Boolean(payload.user?.phoneVerified));
      setHasFreshList(true);
    } catch {
      setHasFreshList(false);
      setLoadError('Could not load your courses and verification status. Check your connection and try again.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [classFilterId]);

  useEffect(() => {
    if (!classFilterReady) return;
    void loadPageData(true, classFilterId);
  }, [classFilterReady, classFilterId, loadPageData]);

  const handleClearClassFilter = () => {
    setClassFilterId(null);
    setFilteredClass(null);
    router.replace('/enroll');
  };

  const handleEnroll = async (offeringId: string) => {
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    setEnrollingId(offeringId);
    setError('');
    setWithdrawalNotice('');
    try {
      const res = await fetch('/api/v1/me/enrollments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Could not enroll in this course. Try again.');
      }

      const offering = offerings.find(item => item.id === offeringId);
      if (!offering) {
        throw new Error('This course offering is no longer available. Reload the page and try again.');
      }
      const status = data.data?.status;
      if (status !== 'PENDING' && status !== 'ACTIVE') {
        throw new Error('Enrollment was saved, but its status could not be read. Reload your courses.');
      }
      setOfferings(current =>
        current.map(item =>
          item.id === offeringId ? { ...item, enrollment: { id: data.data.id, status, decisionReason: null } } : item,
        ),
      );
      setEnrolledOffering({ ...offering, status });
      await loadPageData(false);

      if (status === 'ACTIVE') {
        try {
          const activeOfferingResponse = await fetch('/api/v1/active-offering', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offeringId }),
          });
          if (activeOfferingResponse.ok) router.refresh();
          else {
            setActiveOfferingNotice(
              'Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.',
            );
          }
        } catch {
          setActiveOfferingNotice(
            'Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.',
          );
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not enroll in this course. Try again.');
    } finally {
      actionBusyRef.current = false;
      setEnrollingId(null);
    }
  };

  const withdraw = async (offeringId: string) => {
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    setWithdrawingId(offeringId);
    setError('');
    try {
      const response = await fetch(`/api/v1/me/enrollments/${offeringId}`, { method: 'DELETE' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not withdraw from this course. Try again.');
      }
      if (payload.status !== 'WITHDRAWN') {
        throw new Error('Withdrawal was saved, but its status could not be read. Reload your courses.');
      }
      const withdrawn = offerings.find(item => item.id === offeringId);
      const wasPending = withdrawn?.enrollment?.status === 'PENDING';
      setOfferings(current =>
        current.map(item =>
          item.id === offeringId && item.enrollment
            ? { ...item, enrollment: { ...item.enrollment, status: 'WITHDRAWN', decisionReason: null } }
            : item,
        ),
      );
      setEnrolledOffering(null);
      setActiveOfferingNotice('');
      setWithdrawalNotice(
        withdrawn
          ? wasPending
            ? `Your pending request for ${withdrawn.unit.code} was withdrawn.`
            : `You withdrew from ${withdrawn.unit.code}. Course and active group access was removed while keeping your history.`
          : 'You withdrew from this course. You can enroll again from the course list.',
      );
      setConfirmWithdrawId(null);
      await loadPageData(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not withdraw from this course. Try again.');
    } finally {
      actionBusyRef.current = false;
      setWithdrawingId(null);
    }
  };

  const visibleOfferings = offerings.filter(offering => {
    const text = `${offering.unit.code} ${offering.unit.title} ${offering.class.name} ${offering.term.name}`.toLowerCase();
    return text.includes(search.trim().toLowerCase());
  });
  const availableOfferings = visibleOfferings.filter(offering => !offering.enrollment);
  const myEnrollments = visibleOfferings.filter(offering => offering.enrollment);

  return (
    <div className="flex flex-col gap-6 max-w-4xl mx-auto pt-2 sm:pt-6">
      <header className="page-header">
        <div>
          <h1>Choose your units</h1>
          <p className="text-text-secondary text-sm">Select the course units you intend to study for a class and term.</p>
          <p className="mt-2 text-sm text-text-secondary">
            Choose each course separately. Effective approval rules are shown on each offering before you submit.
          </p>
          <p className="mt-2 text-sm text-text-secondary">
            {schoolEmailVerified && phoneVerified ? (
              <>
                Your school email and phone are verified. Private course, group, and assignment views unlock as soon as enrollment is active. Manage details in your{' '}
                <a className="underline underline-offset-4" href="/profile">
                  profile
                </a>
                .
              </>
            ) : (
              <>
                You can enroll with your personal email. Private course, group, and assignment information stays locked until your school email and phone are verified in your{' '}
                <a className="underline underline-offset-4" href="/profile">
                  profile
                </a>
                .
              </>
            )}
          </p>
        </div>
      </header>

      {error && (
        <div className="p-4 bg-danger-bg text-danger rounded-md text-sm border border-danger/20" role="alert">
          {error}
        </div>
      )}
      {loadError && (
        <div className="p-4 bg-danger-bg text-danger rounded-md text-sm border border-danger/20" role="alert">
          <p>{loadError}</p>
          <button
            type="button"
            className="btn-secondary mt-3 min-h-[44px] w-full sm:w-auto"
            onClick={() => void loadPageData()}
            disabled={loading}
          >
            {loading ? 'Retrying…' : 'Try again'}
          </button>
        </div>
      )}
      {withdrawalNotice && (
        <p className="text-sm text-success ledger-panel p-4" role="status" aria-live="polite">
          {withdrawalNotice}
        </p>
      )}

      {enrolledOffering && (
        <section className="ledger-panel p-5" role="status" aria-live="polite">
          <h2 className="text-lg font-semibold text-text-primary">
            {enrolledOffering.status === 'PENDING' ? 'Request sent' : 'You’re enrolled'}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {enrolledOffering.status === 'PENDING'
              ? 'Your class representative or institution administrator must approve this request. Private course information also requires verified school email and phone.'
              : `${enrolledOffering.unit.code} — ${enrolledOffering.unit.title} has been added to your courses.${
                  schoolEmailVerified && phoneVerified
                    ? ''
                    : ' Private course information stays locked until you verify your school email and phone in your profile.'
                }`}
          </p>
          {enrolledOffering.status === 'ACTIVE' && (
            <button type="button" className="btn-primary mt-4 min-h-[44px] w-full sm:w-auto" onClick={() => router.push('/')}>
              Go to my courses
            </button>
          )}
          {activeOfferingNotice && <p className="mt-3 text-sm text-text-secondary">{activeOfferingNotice}</p>}
        </section>
      )}

      {loading ? (
        <div className="text-center text-text-muted p-8" role="status" aria-live="polite" aria-busy="true">
          Loading your courses…
        </div>
      ) : hasFreshList ? (
        <div className="flex flex-col gap-6">
          {classFilterId && filteredClass && (
            <div
              className="ledger-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              style={{ borderColor: 'var(--color-info)' }}
            >
              <div>
                <div
                  className="eyebrow"
                  style={{ color: 'var(--color-info)', marginBottom: '0.25rem' }}
                >
                  Class enrollment link · Cohort {filteredClass.year}
                </div>
                <h2
                  className="text-lg font-semibold m-0 text-text-primary"
                  style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}
                >
                  {filteredClass.name}
                </h2>
                <p className="text-sm text-text-secondary mt-1 mb-0">
                  Showing course offerings for this class cohort only.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary min-h-[44px] w-full sm:w-auto"
                onClick={handleClearClassFilter}
              >
                Show all institution courses
              </button>
            </div>
          )}

          {classFilterId && !filteredClass && (
            <div
              className="ledger-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              role="status"
              style={{ borderColor: 'var(--color-warning)' }}
            >
              <div>
                <p className="text-sm font-medium text-text-primary m-0">
                  This class enrollment link does not match an available class in your institution.
                </p>
                <p className="text-sm text-text-secondary mt-1 mb-0">
                  Browse the full course catalog for your institution below instead.
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary min-h-[44px] w-full sm:w-auto"
                onClick={handleClearClassFilter}
              >
                Browse all available courses
              </button>
            </div>
          )}

          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium text-text-secondary">Find a course</span>
            <input
              className="input min-h-[44px] text-base"
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Search course, class, or term"
            />
          </label>
          <section aria-labelledby="available-offerings-title" className="flex flex-col gap-4">
            <h2 id="available-offerings-title" className="text-lg font-semibold">
              Available offerings
            </h2>
            {availableOfferings.map(offering => (
              <div key={offering.id} className="ledger-panel p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <h3
                    className="text-lg font-semibold text-text-primary mb-1 break-words"
                    style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}
                  >
                    {offering.unit.code} — {offering.unit.title}
                  </h3>
                  <p className="text-sm text-text-secondary">
                    {offering.class.name} · {offering.term.name}
                  </p>
                  <p className="mt-2 text-sm text-text-secondary">
                    {offering.requiresEnrollmentApproval
                      ? 'Representative approval required before joining this offering.'
                      : 'Enrollment is accepted automatically.'}
                  </p>
                  {offering.unit.lecturerName && <p className="reg-number mt-2">Lecturer: {offering.unit.lecturerName}</p>}
                </div>
                <button
                  type="button"
                  className="btn-primary min-h-[44px] w-full sm:w-auto"
                  onClick={() => void handleEnroll(offering.id)}
                  disabled={enrollingId !== null || withdrawingId !== null}
                >
                  {enrollingId === offering.id
                    ? 'Saving…'
                    : offering.requiresEnrollmentApproval
                      ? 'Request to enroll'
                      : 'Enroll'}
                </button>
              </div>
            ))}
            {availableOfferings.length === 0 && (
              <div className="text-center p-8 ledger-panel text-text-muted">
                {search
                  ? 'No available offerings match that search.'
                  : classFilterId && !filteredClass
                    ? 'Use “Browse all available courses” above to view institution offerings.'
                    : classFilterId && filteredClass && myEnrollments.length === 0
                      ? `No open offerings are listed for ${filteredClass.name} right now.`
                      : 'No more offerings are available. Your saved courses and requests appear below.'}
              </div>
            )}
          </section>
          {myEnrollments.length > 0 && (
            <section className="ledger-panel p-4 sm:p-5" aria-labelledby="my-enrollments-title">
              <h2 id="my-enrollments-title" className="text-lg font-semibold mb-2">
                Your courses and requests
              </h2>
              <ul className="divide-y divide-border-subtle">
                {myEnrollments.map(offering => {
                  const enrollment = offering.enrollment!;
                  const state = describeEnrollmentState(
                    enrollment.status,
                    enrollment.decisionReason,
                    offering.reapplicationRequiresApproval,
                    offering.requiresEnrollmentApproval,
                  );
                  const active = enrollment.status === 'ACTIVE';
                  const pending = enrollment.status === 'PENDING';
                  const reapplyingAfterBlock = !active && !pending && offering.reapplicationRequiresApproval;

                  return (
                    <li key={offering.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <h3 className="font-semibold break-words m-0">
                            {offering.unit.code} — {offering.unit.title}
                          </h3>
                          <span className={`badge ${state.badgeClass}`}>{state.label}</span>
                        </div>
                        <p className="text-sm text-text-secondary">
                          {offering.class.name} · {offering.term.name}
                        </p>
                        <p className="text-sm mt-1" role={pending ? 'status' : undefined}>
                          {state.detail}
                        </p>
                        {!active && !pending && (
                          <p className="text-sm text-text-secondary mt-1">{state.nextRule}</p>
                        )}
                      </div>

                      {active || pending ? (
                        confirmWithdrawId === offering.id ? (
                          <div
                            ref={confirmHeadingRef}
                            tabIndex={-1}
                            role="group"
                            aria-label={`Confirm withdrawal from ${offering.unit.code}`}
                            className="flex flex-col gap-2 w-full sm:w-auto sm:max-w-xs"
                          >
                            <span className="text-sm text-text-secondary">{state.withdrawConsequence}</span>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="btn-secondary min-h-[44px] flex-1 sm:flex-initial"
                                onClick={() => setConfirmWithdrawId(null)}
                                disabled={withdrawingId === offering.id}
                              >
                                Keep {pending ? 'request' : 'course'}
                              </button>
                              <button
                                type="button"
                                className="btn-primary min-h-[44px] flex-1 sm:flex-initial"
                                onClick={() => void withdraw(offering.id)}
                                disabled={withdrawingId === offering.id}
                              >
                                {withdrawingId === offering.id ? 'Withdrawing…' : 'Confirm withdrawal'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                            {active && (
                              <button
                                type="button"
                                className="btn-secondary min-h-[44px] flex-1 sm:flex-initial"
                                onClick={() => router.push('/')}
                              >
                                Go to my courses
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-secondary min-h-[44px] flex-1 sm:flex-initial"
                              onClick={() => setConfirmWithdrawId(offering.id)}
                              disabled={enrollingId !== null || withdrawingId !== null}
                            >
                              {pending ? 'Withdraw request' : 'Withdraw'}
                            </button>
                          </div>
                        )
                      ) : (
                        <button
                          type="button"
                          className="btn-secondary min-h-[44px] w-full sm:w-auto"
                          onClick={() => void handleEnroll(offering.id)}
                          disabled={enrollingId !== null || withdrawingId !== null}
                        >
                          {enrollingId === offering.id
                            ? 'Saving…'
                            : reapplyingAfterBlock || offering.requiresEnrollmentApproval
                              ? 'Request enrollment again'
                              : 'Enroll again'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
