'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpenCheck, CalendarDays, ExternalLink, Info, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';
import type { CocisCatalogPreview, CocisProvisionResult } from '@/lib/cocis-catalog-provisioning';

interface CocisCatalogProvisionCardProps {
  onProvisioned?: () => void;
}

export function CocisCatalogProvisionCard({ onProvisioned }: CocisCatalogProvisionCardProps) {
  const [preview, setPreview] = useState<CocisCatalogPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [markSemester2Current, setMarkSemester2Current] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [result, setResult] = useState<CocisProvisionResult | null>(null);

  const checkboxId = useId();
  const onProvisionedRef = useRef(onProvisioned);
  onProvisionedRef.current = onProvisioned;

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/v1/admin/academic-planning/catalogs/cocis', {
        cache: 'no-store',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.data) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Could not load CoCIS catalog preview.');
      }
      setPreview(payload.data as CocisCatalogPreview);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Could not load CoCIS catalog preview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleProvision = async () => {
    setApplying(true);
    setApplyError('');
    try {
      const res = await fetch('/api/v1/admin/academic-planning/catalogs/cocis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markSemester2Current }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.data) {
        throw new Error(typeof payload?.error === 'string' ? payload.error : 'Failed to provision CoCIS catalog.');
      }
      const nextResult = payload.data as CocisProvisionResult;
      setResult(nextResult);
      toast.success(
        `Provisioned ${nextResult.created.semester2Offerings} Semester 2 offerings and ${nextResult.created.courseUnits} official course units.`,
      );
      await loadPreview();
      onProvisionedRef.current?.();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to provision CoCIS catalog.';
      setApplyError(message);
      toast.error(message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <section
      aria-labelledby="cocis-catalog-heading"
      style={{
        padding: '1.125rem',
        borderRadius: '12px',
        border: '1px solid var(--color-info)',
        background: 'var(--color-bg-surface-hover)',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <div
            className="eyebrow"
            style={{
              color: 'var(--color-info)',
              marginBottom: '0.25rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <BookOpenCheck size={14} strokeWidth={1.75} aria-hidden="true" />
            Makerere CoCIS · Official Catalog
          </div>
          <h3
            id="cocis-catalog-heading"
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontStyle: 'italic',
              fontWeight: 700,
              fontSize: '1.2rem',
              color: 'var(--color-text-primary)',
            }}
          >
            SCIT &amp; EASLIS Semester 2 (2026/2027) catalog
          </h3>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--color-text-secondary)' }}>
            Idempotently provisions official SCIT programs, unit codes, active cohorts, and Semester 2 offerings from{' '}
            <a
              href="https://cocis.mak.ac.ug/academics/academic-programs/undergraduate-programs/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--color-info)', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
            >
              cocis.mak.ac.ug
              <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
            </a>
            .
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
          <CalendarDays size={13} strokeWidth={1.75} aria-hidden="true" />
          Semester 2: 16 Jan 2027 – 16 May 2027
        </span>
      </div>

      {loadError && (
        <div role="alert" style={{ padding: '0.75rem', borderRadius: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.85rem' }}>
          {loadError}
        </div>
      )}

      {loading ? (
        <div role="status" aria-live="polite" style={{ fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
          Inspecting official CoCIS catalog state…
        </div>
      ) : preview ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr))', gap: '0.75rem' }}>
            {[
              { label: 'Programs', total: preview.counts.programsTotal, toCreate: preview.counts.programsToCreate },
              { label: 'Verified SCIT Units', total: preview.counts.courseUnitsTotal, toCreate: preview.counts.courseUnitsToCreate },
              { label: 'Active Cohorts', total: preview.counts.classCohortsTotal, toCreate: preview.counts.classCohortsToCreate },
              { label: 'Semester 2 Offerings', total: preview.counts.semester2OfferingsTotal, toCreate: preview.counts.semester2OfferingsToCreate },
            ].map((stat) => (
              <div
                key={stat.label}
                style={{
                  padding: '0.75rem',
                  borderRadius: '8px',
                  background: 'var(--color-bg-surface)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', fontFamily: 'var(--font-mono)' }}>
                  {stat.label}
                </div>
                <div style={{ marginTop: '0.25rem', fontSize: '1.25rem', fontWeight: 700, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums', color: 'var(--color-text-primary)' }}>
                  {stat.total}
                </div>
                <div style={{ marginTop: '0.125rem', fontSize: '0.78rem', color: stat.toCreate > 0 ? 'var(--color-info)' : 'var(--color-success)' }}>
                  {stat.toCreate > 0 ? `${stat.toCreate} to create` : 'All provisioned'}
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {preview.programs.map((program) => {
              const verified = program.curriculumStatus === 'VERIFIED_OFFICIAL';
              return (
                <span
                  key={program.code}
                  className="badge"
                  style={{
                    background: verified ? 'var(--color-info-bg)' : 'var(--color-warning-bg)',
                    color: verified ? 'var(--color-info)' : 'var(--color-warning)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.72rem',
                  }}
                >
                  {program.code} · {program.durationYears}y · {verified ? `${program.semester2UnitCount} Sem 2 units` : 'Cohorts only'}
                </span>
              );
            })}
          </div>

          <div
            style={{
              padding: '0.75rem 0.875rem',
              borderRadius: '8px',
              background: 'var(--color-warning-bg)',
              border: '1px solid var(--color-warning)',
              color: 'var(--color-text-primary)',
              fontSize: '0.8125rem',
              lineHeight: 1.5,
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.5rem',
            }}
          >
            <Info size={16} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px', color: 'var(--color-warning)' }} />
            <div>
              <strong>EASLIS transparency note (BLIS &amp; BRAM):</strong>{' '}
              <code>cocis.mak.ac.ug</code> currently lists <em>&ldquo;details coming soon..&rdquo;</em> for BLIS and BRAM without official unit tables. Their programs and Year 1–3 cohorts are created cleanly without inventing unit codes so EASLIS reps or admins can add verified units manually.
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.875rem', flexWrap: 'wrap' }}>
            <label
              htmlFor={checkboxId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                minHeight: '44px',
                cursor: 'pointer',
                fontSize: '0.875rem',
                color: 'var(--color-text-primary)',
              }}
            >
              <input
                id={checkboxId}
                type="checkbox"
                checked={markSemester2Current}
                onChange={(e) => setMarkSemester2Current(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
              />
              Set Semester 2 2026/2027 as the current active term
            </label>

            <button
              type="button"
              className="btn-primary"
              disabled={applying}
              onClick={() => setConfirmOpen(true)}
              style={{ minHeight: '44px', gap: '0.45rem' }}
            >
              <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
              {applying ? 'Provisioning…' : 'Provision CoCIS Semester 2 catalog'}
            </button>
          </div>

          {applyError && (
            <div role="alert" style={{ padding: '0.75rem', borderRadius: '8px', background: 'var(--color-danger-bg)', color: 'var(--color-danger)', fontSize: '0.85rem' }}>
              {applyError}
            </div>
          )}

          {result && (
            <div role="status" aria-live="polite" style={{ padding: '0.75rem 0.875rem', borderRadius: '8px', background: 'var(--color-success-bg)', border: '1px solid var(--color-success)', color: 'var(--color-text-primary)', fontSize: '0.84rem', lineHeight: 1.5 }}>
              <strong>{result.semester2TermName}</strong> provisioned: {result.created.programs} programs created ({result.alreadyExisting.programs} existing), {result.created.courseUnits} official SCIT units added ({result.alreadyExisting.courseUnits} existing), {result.created.classCohorts} class cohorts added ({result.alreadyExisting.classCohorts} existing), and <strong>{result.created.semester2Offerings} Semester 2 offerings created</strong> ({result.alreadyExisting.semester2Offerings} existing).
            </div>
          )}
        </>
      ) : null}

      <ConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleProvision()}
        title="Provision Makerere CoCIS Semester 2 catalog?"
        description="Creates missing SCIT/EASLIS programs, official SCIT unit codes, 16 active 2026/2027 cohorts, and Semester 2 (2027-01-16 – 2027-05-16) offerings. Existing records are never overwritten."
        confirmText="Provision catalog"
      />
    </section>
  );
}
