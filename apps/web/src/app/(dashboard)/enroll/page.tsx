'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type Offering = {
  id: string;
  unit: { code: string; title: string; lecturerName?: string | null };
  class: { name: string };
  term: { name: string };
  requiresEnrollmentApproval: boolean;
};

type Enrollment = {
  id: string;
  offeringId: string;
  status: 'PENDING' | 'ACTIVE' | 'DENIED' | 'WITHDRAWN' | 'REMOVED';
  decisionReason?: string | null;
  offering: Offering;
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
  const [myEnrollments, setMyEnrollments] = useState<Enrollment[]>([]);
  const [search, setSearch] = useState('');
  const [confirmWithdrawId, setConfirmWithdrawId] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [withdrawalNotice, setWithdrawalNotice] = useState('');
  const [schoolEmailVerified, setSchoolEmailVerified] = useState<boolean | null>(null);
  const [phoneVerified, setPhoneVerified] = useState<boolean | null>(null);

  const loadPageData = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError('');
    const results = await Promise.allSettled([
      fetch('/api/v1/offerings?available=true'),
      fetch('/api/v1/me/enrollments'),
      fetch('/api/v1/me'),
    ]);
    const failures: string[] = [];

    if (results[0].status === 'fulfilled' && results[0].value.ok) {
      const payload = await results[0].value.json();
      setOfferings(payload.data ?? []);
    } else {
      failures.push('Could not load available course offerings.');
    }
    if (results[1].status === 'fulfilled' && results[1].value.ok) {
      const payload = await results[1].value.json();
      setMyEnrollments(payload.data ?? []);
    } else {
      failures.push('Could not load your enrollment status.');
    }
    if (results[2].status === 'fulfilled' && results[2].value.ok) {
      const payload = await results[2].value.json();
      setSchoolEmailVerified(Boolean(payload.user?.schoolEmailVerified));
      setPhoneVerified(Boolean(payload.user?.phoneVerified));
    } else {
      failures.push('Could not check your school email verification status.');
    }
    setLoadError(failures.join(' '));
    if (showLoading) setLoading(false);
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
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.message || 'Could not enroll in this course. Try again.');

      const offering = offerings.find(item => item.id === offeringId);
      if (!offering) throw new Error('This course offering is no longer available. Reload the page and try again.');
      const status = data.data?.status === 'PENDING' ? 'PENDING' : 'ACTIVE';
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
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not withdraw from this course. Try again.');
      const withdrawn = myEnrollments.find(item => item.offeringId === offeringId);
      setMyEnrollments(current => current.map(item => item.offeringId === offeringId ? { ...item, status: 'WITHDRAWN' } : item));
      setWithdrawalNotice(withdrawn
        ? `You withdrew from ${withdrawn.offering.unit.code}. You can enroll again from the course list.`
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
  const deniedOfferingIds = new Set(myEnrollments.filter(item => item.status === 'DENIED').map(item => item.offeringId));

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
        <div className="text-center text-text-muted p-8" role="status" aria-live="polite" aria-busy="true">Loading available courses…</div>
      ) : (
        <div className="flex flex-col gap-4" aria-busy={loading}>
          <label className="flex flex-col gap-2">
            <span>Find a course</span>
            <input className="input" type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search course, class, or term" />
          </label>
          {visibleOfferings.map(offering => (
            <div key={offering.id} className="ledger-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1">
                <div className="text-lg font-semibold text-text-primary mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                  {offering.unit.code} — {offering.unit.title}
                </div>
                <div className="text-sm text-text-secondary">{offering.term.name} • Class: {offering.class.name}</div>
                <p className="mt-2 text-sm text-text-secondary">
                  {offering.requiresEnrollmentApproval ? 'Request approval before joining this course.' : 'Enrollment is accepted automatically.'}
                </p>
                {offering.unit.lecturerName && <div className="reg-number mt-2">Lecturer: {offering.unit.lecturerName}</div>}
              </div>
              <button
                className="btn-primary w-full sm:w-auto"
                onClick={() => void handleEnroll(offering.id)}
                disabled={enrollingId !== null}
              >
                {enrollingId === offering.id ? 'Saving…' : deniedOfferingIds.has(offering.id) ? 'Request again' : offering.requiresEnrollmentApproval ? 'Request to enroll' : 'Enroll'}
              </button>
            </div>
          ))}

          {visibleOfferings.length === 0 && (
            <div className="text-center p-12 ledger-panel text-text-muted">
              {offerings.length ? 'No offerings match that search.' : 'No available courses found to enroll in.'}
            </div>
          )}
        </div>
      )}

      {myEnrollments.some(item => ['ACTIVE', 'PENDING', 'DENIED'].includes(item.status)) && (
        <section className="ledger-panel p-5" aria-labelledby="my-enrollments-title">
          <h2 id="my-enrollments-title" className="text-lg font-semibold">My enrollment requests and courses</h2>
          <ul className="divide-y divide-border-subtle">
            {myEnrollments.filter(item => ['ACTIVE', 'PENDING', 'DENIED'].includes(item.status)).map(item => (
              <li key={item.id} className="py-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{item.offering.unit.code} — {item.offering.unit.title}</h3>
                  <p className="text-sm text-text-secondary">{item.offering.class.name} · {item.offering.term.name}</p>
                  <p className="text-sm" role={item.status === 'PENDING' ? 'status' : undefined}>
                    {item.status === 'ACTIVE' ? 'Enrolled' : item.status === 'PENDING' ? 'Awaiting representative or administrator approval' : `Request denied${item.decisionReason ? `: ${item.decisionReason}` : ''}`}
                  </p>
                </div>
                {item.status !== 'DENIED' && (confirmWithdrawId === item.offeringId ? (
                  <div role="group" aria-label={`Confirm withdrawal from ${item.offering.unit.code}`} className="flex flex-wrap gap-2">
                    <span className="text-sm text-text-secondary">Leaving removes course and group access.</span>
                    <button className="btn-secondary" onClick={() => setConfirmWithdrawId(null)} disabled={withdrawingId === item.offeringId}>Keep course</button>
                    <button className="btn-primary" onClick={() => void withdraw(item.offeringId)} disabled={withdrawingId === item.offeringId}>{withdrawingId === item.offeringId ? 'Withdrawing…' : 'Confirm withdrawal'}</button>
                  </div>
                ) : (
                  <button className="btn-secondary" onClick={() => setConfirmWithdrawId(item.offeringId)}>Withdraw</button>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
