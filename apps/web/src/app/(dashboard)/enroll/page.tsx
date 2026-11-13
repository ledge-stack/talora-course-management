'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Offering = {
  id: string;
  unit: { code: string; title: string; lecturerName?: string | null };
  class: { name: string };
  term: { name: string };
  requiresEnrollmentApproval: boolean;
  reapplicationRequiresApproval: boolean;
  enrollment: { id: string; status: EnrollmentStatus; decisionReason: string | null } | null;
};

type EnrollmentStatus = 'PENDING' | 'ACTIVE' | 'DENIED' | 'WITHDRAWN' | 'REMOVED';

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

  const loadPageData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError('');
    try {
      const [offeringResponse, profileResponse] = await Promise.all([
        fetch('/api/v1/offerings?view=participation'),
        fetch('/api/v1/me'),
      ]);
      if (!offeringResponse.ok || !profileResponse.ok) throw new Error('Could not load your courses and verification status.');
      const [offeringPayload, payload] = await Promise.all([offeringResponse.json(), profileResponse.json()]);
      if (!Array.isArray(offeringPayload.data) || !payload.user) throw new Error('Could not read your courses and verification status.');
      setOfferings(offeringPayload.data);
      setSchoolEmailVerified(Boolean(payload.user?.schoolEmailVerified));
      setPhoneVerified(Boolean(payload.user?.phoneVerified));
      setHasFreshList(true);
    } catch {
      setHasFreshList(false);
      setLoadError('Could not load your courses and verification status. Check your connection and try again.');
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPageData();
  }, [loadPageData]);

  const handleEnroll = async (offeringId: string) => {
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
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not enroll in this course. Try again.');

      const offering = offerings.find(item => item.id === offeringId);
      if (!offering) throw new Error('This course offering is no longer available. Reload the page and try again.');
      const status = data.data?.status;
      if (status !== 'PENDING' && status !== 'ACTIVE') throw new Error('Enrollment was saved, but its status could not be read. Reload your courses.');
      setOfferings(current => current.map(item => item.id === offeringId
        ? { ...item, enrollment: { id: data.data.id, status, decisionReason: null } }
        : item));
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
          else setActiveOfferingNotice('Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.');
        } catch {
          setActiveOfferingNotice('Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.');
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not enroll in this course. Try again.');
    } finally {
      setEnrollingId(null);
    }
  };

  const withdraw = async (offeringId: string) => {
    setWithdrawingId(offeringId);
    setError('');
    try {
      const response = await fetch(`/api/v1/me/enrollments/${offeringId}`, { method: 'DELETE' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not withdraw from this course. Try again.');
      if (payload.status !== 'WITHDRAWN') throw new Error('Withdrawal was saved, but its status could not be read. Reload your courses.');
      const withdrawn = offerings.find(item => item.id === offeringId);
      setOfferings(current => current.map(item => item.id === offeringId && item.enrollment
        ? { ...item, enrollment: { ...item.enrollment, status: 'WITHDRAWN', decisionReason: null } }
        : item));
      setEnrolledOffering(null);
      setActiveOfferingNotice('');
      setWithdrawalNotice(withdrawn
        ? `You withdrew from ${withdrawn.unit.code}. You can enroll again from your course history.`
        : 'You withdrew from this course. You can enroll again from the course list.');
      setConfirmWithdrawId(null);
      await loadPageData(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not withdraw from this course. Try again.');
    } finally {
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
    <div className="flex flex-col gap-8 max-w-4xl mx-auto pt-4 sm:pt-8">
      <header className="page-header">
        <div>
          <h1>Choose your units</h1>
          <p className="text-text-secondary text-sm">Select the course units you intend to study for a class and term.</p>
          <p className="mt-2 text-sm text-text-secondary">Choose each course separately. Some offerings may require representative approval.</p>
          <p className="mt-2 text-sm text-text-secondary">
            {schoolEmailVerified && phoneVerified
              ? <>Your school email and phone are verified. You can access private course information after enrollment is active. Manage verification in your <a className="underline underline-offset-4" href="/profile">profile</a>.</>
              : <>You can enroll with your personal email. Private course, group, and assignment information unlocks after your school email and phone are verified in your <a className="underline underline-offset-4" href="/profile">profile</a>.</>}
          </p>
        </div>
      </header>

      {error && <div className="p-4 bg-danger-bg text-danger rounded-md text-sm border border-danger/20" role="alert">{error}</div>}
      {loadError && <div className="p-4 bg-danger-bg text-danger rounded-md text-sm border border-danger/20" role="alert">
        <p>{loadError}</p>
        <button className="btn-secondary mt-3" onClick={() => void loadPageData()} disabled={loading}>{loading ? 'Retrying…' : 'Try again'}</button>
      </div>}
      {withdrawalNotice && <p className="text-sm text-success" role="status" aria-live="polite">{withdrawalNotice}</p>}

      {enrolledOffering && (
        <section className="ledger-panel p-5" role="status" aria-live="polite">
          <h2 className="text-lg font-semibold text-text-primary">{enrolledOffering.status === 'PENDING' ? 'Request sent' : 'You’re enrolled'}</h2>
          <p className="mt-1 text-sm text-text-secondary">
            {enrolledOffering.status === 'PENDING'
              ? 'Your class representative or institution administrator must approve this request. Private course information also requires verified school email and phone.'
              : `${enrolledOffering.unit.code} — ${enrolledOffering.unit.title} has been added to your courses.${schoolEmailVerified && phoneVerified ? '' : ' Private course information stays locked until you verify your school email and phone in your profile.'}`}
          </p>
          {enrolledOffering.status === 'ACTIVE' && <button className="btn-primary mt-4" onClick={() => router.push('/')}>Go to my courses</button>}
          {activeOfferingNotice && <p className="mt-3 text-sm text-text-secondary">{activeOfferingNotice}</p>}
        </section>
      )}

      {loading ? (
        <div className="text-center text-text-muted p-8" role="status" aria-live="polite" aria-busy="true">Loading your courses…</div>
      ) : hasFreshList ? (
        <div className="flex flex-col gap-6">
          <label className="flex flex-col gap-2">
            <span>Find a course</span>
            <input className="input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search course, class, or term" />
          </label>
          <section aria-labelledby="available-offerings-title" className="flex flex-col gap-4">
            <h2 id="available-offerings-title" className="text-lg font-semibold">Available offerings</h2>
            {availableOfferings.map(offering => <div key={offering.id} className="ledger-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1">
                <h3 className="text-lg font-semibold text-text-primary mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>{offering.unit.code} — {offering.unit.title}</h3>
                <p className="text-sm text-text-secondary">{offering.class.name} · {offering.term.name}</p>
                <p className="mt-2 text-sm text-text-secondary">{offering.requiresEnrollmentApproval ? 'Request approval before joining this offering.' : 'Enrollment is accepted automatically.'}</p>
                {offering.unit.lecturerName && <p className="reg-number mt-2">Lecturer: {offering.unit.lecturerName}</p>}
              </div>
              <button className="btn-primary w-full sm:w-auto" onClick={() => void handleEnroll(offering.id)} disabled={enrollingId !== null}>
                {enrollingId === offering.id ? 'Saving…' : offering.requiresEnrollmentApproval ? 'Request to enroll' : 'Enroll'}
              </button>
            </div>)}
            {availableOfferings.length === 0 && <div className="text-center p-8 ledger-panel text-text-muted">
              {search ? 'No available offerings match that search.' : 'No more offerings are available. Your saved courses and requests appear below.'}
            </div>}
          </section>
          {myEnrollments.length > 0 && <section className="ledger-panel p-5" aria-labelledby="my-enrollments-title">
            <h2 id="my-enrollments-title" className="text-lg font-semibold">Your courses and requests</h2>
            <ul className="divide-y divide-border-subtle">
              {myEnrollments.map(offering => {
                const enrollment = offering.enrollment!;
                const active = enrollment.status === 'ACTIVE';
                const pending = enrollment.status === 'PENDING';
                return <li key={offering.id} className="py-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{offering.unit.code} — {offering.unit.title}</h3>
                    <p className="text-sm text-text-secondary">{offering.class.name} · {offering.term.name}</p>
                    <p className="text-sm" role={pending ? 'status' : undefined}>
                      {active ? 'Enrolled' : pending ? 'Awaiting representative or administrator approval' : enrollment.status === 'DENIED' ? `Request denied${enrollment.decisionReason ? `: ${enrollment.decisionReason}` : ''}` : enrollment.status === 'WITHDRAWN' ? 'Withdrawn' : 'Removed by a representative or administrator'}
                    </p>
                    {!active && !pending && <p className="text-sm text-text-secondary">{offering.reapplicationRequiresApproval ? 'Approval is required after a previous denial or removal, even when this offering normally accepts students automatically.' : `Current rule: ${offering.requiresEnrollmentApproval ? 'approval required' : 'automatic acceptance'}.`}</p>}
                  </div>
                  {(active || pending) ? (confirmWithdrawId === offering.id ? (
                    <div role="group" aria-label={`Confirm withdrawal from ${offering.unit.code}`} className="flex flex-wrap gap-2">
                      <span className="text-sm text-text-secondary">Leaving removes course and group access.</span>
                      <button className="btn-secondary" onClick={() => setConfirmWithdrawId(null)} disabled={withdrawingId === offering.id}>Keep course</button>
                      <button className="btn-primary" onClick={() => void withdraw(offering.id)} disabled={withdrawingId === offering.id}>{withdrawingId === offering.id ? 'Withdrawing…' : 'Confirm withdrawal'}</button>
                    </div>
                  ) : <div className="flex flex-wrap gap-2">
                    {active && <button className="btn-secondary" onClick={() => router.push('/')}>Go to my courses</button>}
                    <button className="btn-secondary" onClick={() => setConfirmWithdrawId(offering.id)}>Withdraw</button>
                  </div>) : <button className="btn-secondary" onClick={() => void handleEnroll(offering.id)} disabled={enrollingId !== null}>{enrollingId === offering.id ? 'Saving…' : offering.requiresEnrollmentApproval ? 'Request enrollment again' : 'Try enrollment again'}</button>}
                </li>;
              })}
            </ul>
          </section>}
        </div>
      ) : null}
    </div>
  );
}
