'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpenCheck, CalendarDays, ExternalLink, Info, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
    <Card aria-labelledby="cocis-catalog-heading" className="border-info bg-bg-surface-hover">
      <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="eyebrow text-info mb-1 inline-flex items-center gap-1.5">
              <BookOpenCheck size={14} strokeWidth={1.75} aria-hidden="true" />
              Makerere CoCIS · Official Catalog
            </div>
            <h3
              id="cocis-catalog-heading"
              className="m-0 font-bold text-[1.2rem] text-text-primary"
            >
              SCIT &amp; EASLIS Semester 2 (2026/2027) catalog
            </h3>
            <p className="mt-1 mb-0 text-[0.85rem] text-text-secondary">
              Idempotently provisions official SCIT programs, unit codes, active Day &amp; Evening cohorts, and Semester 2 offerings from{' '}
              <a
                href="https://cocis.mak.ac.ug/academics/academic-programs/undergraduate-programs/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-info underline inline-flex items-center gap-1"
              >
                cocis.mak.ac.ug
                <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
              </a>
              .
            </p>
          </div>

          <Badge variant="info" className="text-xs px-2.5 py-1">
            <CalendarDays size={13} strokeWidth={1.75} aria-hidden="true" />
            Semester 2: 16 Jan 2027 – 16 May 2027
          </Badge>
        </div>

        {loadError && (
          <Alert role="alert" variant="destructive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div role="status" aria-live="polite" className="text-sm text-text-secondary">
            Inspecting official CoCIS catalog state…
          </div>
        ) : preview ? (
          <>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-3">
              {[
                { label: 'Programs', total: preview.counts.programsTotal, toCreate: preview.counts.programsToCreate },
                { label: 'Verified SCIT Units', total: preview.counts.courseUnitsTotal, toCreate: preview.counts.courseUnitsToCreate },
                { label: 'Active Cohorts (Day & Evening)', total: preview.counts.classCohortsTotal, toCreate: preview.counts.classCohortsToCreate },
                { label: 'Semester 2 Offerings', total: preview.counts.semester2OfferingsTotal, toCreate: preview.counts.semester2OfferingsToCreate },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-[var(--radius-md)] border border-border-subtle bg-bg-surface p-3"
                >
                  <div className="font-mono text-xs uppercase tracking-[0.06em] text-text-muted">
                    {stat.label}
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-text-primary">
                    {stat.total}
                  </div>
                  <div className={`mt-0.5 text-[0.78rem] ${stat.toCreate > 0 ? 'text-info' : 'text-success'}`}>
                    {stat.toCreate > 0 ? `${stat.toCreate} to create` : 'All provisioned'}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {preview.programs.map((program) => {
                const verified = program.curriculumStatus === 'VERIFIED_OFFICIAL';
                return (
                  <Badge key={program.code} variant={verified ? 'info' : 'warning'} className="text-[0.72rem]">
                    {program.code} · {program.durationYears}y · {verified ? `${program.semester2UnitCount} Sem 2 units` : 'Cohorts only'}
                  </Badge>
                );
              })}
            </div>

            <Alert variant="warning" className="text-[0.8125rem] text-text-primary">
              <Info size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-warning" />
              <AlertDescription>
                <strong>EASLIS transparency note (BLIS &amp; BRAM):</strong>{' '}
                <code>cocis.mak.ac.ug</code> currently lists <em>&ldquo;details coming soon..&rdquo;</em> for BLIS and BRAM without official unit tables. Their programs and Year 1–3 cohorts are created cleanly without inventing unit codes so EASLIS reps or admins can add verified units manually.
              </AlertDescription>
            </Alert>

            <div className="flex flex-wrap items-center justify-between gap-3.5">
              <label
                htmlFor={checkboxId}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-text-primary"
              >
                <input
                  id={checkboxId}
                  type="checkbox"
                  checked={markSemester2Current}
                  onChange={(e) => setMarkSemester2Current(e.target.checked)}
                  className="h-[18px] w-[18px] accent-[var(--color-primary)]"
                />
                Set Semester 2 2026/2027 as the current active term
              </label>

              <Button
                type="button"
                disabled={applying}
                onClick={() => setConfirmOpen(true)}
                className="w-full sm:w-auto"
              >
                <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
                {applying ? 'Provisioning…' : 'Provision CoCIS Semester 2 catalog'}
              </Button>
            </div>

            {applyError && (
              <Alert role="alert" variant="destructive">
                <AlertDescription>{applyError}</AlertDescription>
              </Alert>
            )}

            {result && (
              <Alert role="status" aria-live="polite" variant="success" className="text-[0.84rem] text-text-primary">
                <AlertDescription>
                  <strong>{result.semester2TermName}</strong> provisioned: {result.created.programs} programs created ({result.alreadyExisting.programs} existing), {result.created.courseUnits} official SCIT units added ({result.alreadyExisting.courseUnits} existing), {result.created.classCohorts} class cohorts added ({result.alreadyExisting.classCohorts} existing), and <strong>{result.created.semester2Offerings} Semester 2 offerings created</strong> ({result.alreadyExisting.semester2Offerings} existing).
                </AlertDescription>
              </Alert>
            )}
          </>
        ) : null}

        <ConfirmModal
          isOpen={confirmOpen}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => void handleProvision()}
          title="Provision Makerere CoCIS Semester 2 catalog?"
          description={`Creates missing SCIT/EASLIS programs, official SCIT unit codes, ${preview?.counts.classCohortsTotal ?? 32} active 2026/2027 Day & Evening cohorts, and ${preview?.counts.semester2OfferingsTotal ?? 114} Semester 2 (2027-01-16 – 2027-05-16) offerings. Existing records are never overwritten.`}
          confirmText="Provision catalog"
        />
      </CardContent>
    </Card>
  );
}
