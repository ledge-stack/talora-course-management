'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function EnrollPage() {
  const router = useRouter();
  const [offerings, setOfferings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [enrolledOffering, setEnrolledOffering] = useState<any | null>(null);
  const [activeOfferingNotice, setActiveOfferingNotice] = useState('');
  
  useEffect(() => {
    const fetchOfferings = async () => {
      try {
        const res = await fetch('/api/v1/offerings?available=true');
        const data = await res.json();
        if (res.ok) {
          setOfferings(data.data || []);
        } else {
          setError(data.error || 'Failed to fetch offerings');
        }
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    fetchOfferings();
  }, []);

  const handleEnroll = async (offeringId: string) => {
    setEnrollingId(offeringId);
    setError('');
    try {
      const res = await fetch('/api/v1/me/enrollments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId })
      });
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to enroll');
      }

      setEnrolledOffering(offerings.find((offering) => offering.id === offeringId) || { id: offeringId });

      // Set the offering as active when possible; enrollment itself has already succeeded.
      try {
        const activeOfferingResponse = await fetch('/api/v1/active-offering', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offeringId })
        });
        if (activeOfferingResponse.ok) {
          router.refresh();
        } else {
          setActiveOfferingNotice('Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.');
        }
      } catch {
        setActiveOfferingNotice('Your enrollment is complete. Select this course from the course switcher if it does not become active automatically.');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <div className="flex flex-col gap-8 max-w-4xl mx-auto pt-4 sm:pt-8">
      <header className="page-header">
        <div>
          <h1>Choose your units</h1>
          <p className="text-text-secondary text-sm">Select the course units you intend to study this semester.</p>
          <p className="mt-2 text-sm text-text-secondary">Enrollment is immediate for available courses.</p>
        </div>
      </header>

      {error && (
        <div className="p-4 bg-danger-bg text-danger rounded-md text-sm border border-danger/20">
          {error}
        </div>
      )}

      {enrolledOffering && (
        <section className="ledger-panel p-5" role="status" aria-live="polite">
          <h2 className="text-lg font-semibold text-text-primary">You’re enrolled</h2>
          <p className="mt-1 text-sm text-text-secondary">
            {enrolledOffering.unit
              ? `${enrolledOffering.unit.code} — ${enrolledOffering.unit.title} has been added to your courses.`
              : 'This course has been added to your courses.'}
          </p>
          <button className="btn-primary mt-4" onClick={() => router.push('/')}>
            Go to my courses
          </button>
          {activeOfferingNotice && <p className="mt-3 text-sm text-text-secondary">{activeOfferingNotice}</p>}
        </section>
      )}

      {loading ? (
        <div className="text-center text-text-muted p-8">Loading available courses…</div>
      ) : (
        <div className="flex flex-col gap-4">
          {offerings.map(offering => (
            <div key={offering.id} className="ledger-panel p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1">
                <div className="text-lg font-semibold text-text-primary mb-1" style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>
                  {offering.unit.code} — {offering.unit.title}
                </div>
                <div className="text-sm text-text-secondary">
                  {offering.term.name} • Class: {offering.class.name}
                </div>
                {offering.unit.lecturerName && (
                  <div className="reg-number mt-2">
                    Lecturer: {offering.unit.lecturerName}
                  </div>
                )}
              </div>
              <button 
                className="btn-primary w-full sm:w-auto" 
                onClick={() => handleEnroll(offering.id)}
                disabled={enrollingId !== null || enrolledOffering?.id === offering.id}
              >
                {enrollingId === offering.id ? 'Enrolling…' : enrolledOffering?.id === offering.id ? 'Enrolled' : 'Enroll'}
              </button>
            </div>
          ))}

          {offerings.length === 0 && (
            <div className="text-center p-12 ledger-panel text-text-muted">
              No available courses found to enroll in.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
