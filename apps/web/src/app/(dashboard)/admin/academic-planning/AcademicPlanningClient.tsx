'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import type { AcademicYearPreview } from '@/lib/academic-planning';
import { CocisCatalogProvisionCard } from '@/components/admin/CocisCatalogProvisionCard';

type ProgramCohort = {
  id: string;
  name: string;
  intakeYear: number;
  stream: string;
  durationYears: number;
  isActive: boolean;
  _count?: { classes: number };
};
type Program = {
  id: string;
  code: string;
  name: string;
  durationYears: number;
  curriculumDurationYears: number;
  acceptsNewIntake: boolean;
  defaultStreams?: string[];
  cohorts?: ProgramCohort[];
};
type CourseUnit = { id: string; code: string; title: string };
type Plan = {
  id: string;
  programId: string;
  name: string;
  program: Pick<Program, 'id' | 'code' | 'name' | 'durationYears' | 'curriculumDurationYears'>;
  versions: Array<{
    id: string;
    version: number;
    effectiveFromYear: number;
    entries: Array<{
      courseUnitId: string;
      studyYear: number;
      semesterNumber: number;
      minGroupSize: number;
      maxGroupSize: number;
      courseUnit: CourseUnit;
    }>;
  }>;
};
type TermInput = { semesterNumber: number; name: string; startDate: string; endDate: string };
type AcademicYearRecord = {
  id: string;
  name: string;
  startYear: number;
  endYear: number;
  isCurrent: boolean;
  terms: Array<{ id: string; name: string; semesterNumber: number | null }>;
  generation: {
    status: string;
    errorSummary?: string | null;
    result?: {
      summary?: {
        classes?: number;
        offerings?: number;
        created?: number;
        alreadyExisting?: number;
        conflicts?: number;
      };
    } | null;
  } | null;
  _count: { classes: number };
};
type PublishSummary = {
  academicYearName: string;
  classes: number;
  created: number;
  alreadyExisting: number;
  conflicts: number;
};

type StepFilter = 'all' | 'setup' | 'plans' | 'preview' | 'publish';

const fieldStyle = { display: 'flex', flexDirection: 'column' as const, gap: '0.375rem' };
const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '0.875rem' };
const controlStyle = { minHeight: '44px', fontSize: '1rem' };

const STEP_ITEMS: ReadonlyArray<{ key: StepFilter; label: string; anchor: string }> = [
  { key: 'all', label: 'All steps', anchor: '#step-setup' },
  { key: 'setup', label: '1. Institution setup', anchor: '#step-setup' },
  { key: 'plans', label: '2. Curriculum plans', anchor: '#step-plans' },
  { key: 'preview', label: '3. Preview year', anchor: '#step-preview' },
  { key: 'publish', label: '4. Publish & history', anchor: '#step-publish' },
];

export default function AcademicPlanningClient() {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [units, setUnits] = useState<CourseUnit[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [years, setYears] = useState<AcademicYearRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepFilter, setStepFilter] = useState<StepFilter>('all');

  const [programForm, setProgramForm] = useState({ code: '', name: '', durationYears: 3, defaultStreamsText: '' });
  const [programEdits, setProgramEdits] = useState<Record<string, number>>({});
  const [streamEdits, setStreamEdits] = useState<Record<string, string>>({});
  const [cohortStreamEdits, setCohortStreamEdits] = useState<Record<string, string>>({});
  const [newCohortForms, setNewCohortForms] = useState<Record<string, { intakeYear: number; stream: string }>>({});
  const [unitForm, setUnitForm] = useState({ code: '', title: '' });
  const [planForm, setPlanForm] = useState({
    programId: '',
    name: '',
    entries: [{ courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }],
  });

  const initialYear = new Date().getUTCFullYear();
  const [yearForm, setYearForm] = useState({
    startYear: initialYear,
    startDate: `${initialYear}-08-01`,
    endDate: `${initialYear + 1}-07-31`,
    isCurrent: false,
  });
  const [terms, setTerms] = useState<TermInput[]>([
    { semesterNumber: 1, name: 'Semester 1', startDate: `${initialYear}-08-01`, endDate: `${initialYear}-12-31` },
    { semesterNumber: 2, name: 'Semester 2', startDate: `${initialYear + 1}-01-01`, endDate: `${initialYear + 1}-07-31` },
  ]);
  const [preview, setPreview] = useState<AcademicYearPreview | null>(null);
  const [publishSummary, setPublishSummary] = useState<PublishSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const results = await Promise.all([
        fetch('/api/v1/admin/programs'),
        fetch('/api/v1/admin/course-units'),
        fetch('/api/v1/admin/curriculum-plans'),
        fetch('/api/v1/admin/academic-years'),
      ]);
      const payloads = await Promise.all(
        results.map(async response => {
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || 'Could not load academic setup.');
          return payload.data;
        }),
      );
      setPrograms(payloads[0]);
      setUnits(payloads[1]);
      setPlans(payloads[2]);
      setYears(payloads[3]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load academic setup.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Any change to academic year inputs invalidates the validated preview snapshot so Step 4 never publishes stale parameters.
  useEffect(() => {
    setPreview(null);
  }, [yearForm, terms]);

  const parseResponse = async (response: Response) => {
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'The change could not be saved.');
    return payload;
  };

  const createProgram = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await parseResponse(
        await fetch('/api/v1/admin/programs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: programForm.code,
            name: programForm.name,
            durationYears: programForm.durationYears,
            defaultStreams: programForm.defaultStreamsText,
          }),
        }),
      );
      setProgramForm({ code: '', name: '', durationYears: 3, defaultStreamsText: '' });
      setNotice('Program added. Add its course units and recurring curriculum in Step 2.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add the program.');
    } finally {
      setBusy(false);
    }
  };

  const updateProgramStreams = async (event: FormEvent, program: Program) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const value = streamEdits[program.id] ?? (program.defaultStreams ?? []).join(', ');
      await parseResponse(
        await fetch(`/api/v1/admin/programs/${program.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ defaultStreams: value }),
        }),
      );
      setNotice(`Default intake streams updated for ${program.code}. Existing cohorts remain untouched.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update default streams.');
    } finally {
      setBusy(false);
    }
  };

  const createCohortStream = async (event: FormEvent, program: Program) => {
    event.preventDefault();
    const draft = newCohortForms[program.id] ?? { intakeYear: initialYear, stream: '' };
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await parseResponse(
        await fetch('/api/v1/admin/cohorts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            programId: program.id,
            intakeYear: Number(draft.intakeYear),
            stream: draft.stream,
            syncCurrentAcademicYear: true,
          }),
        }),
      );
      setNewCohortForms(current => ({ ...current, [program.id]: { intakeYear: draft.intakeYear, stream: '' } }));
      setNotice(`Added isolated ${draft.stream.trim()} cohort for ${program.code} ${draft.intakeYear}.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the cohort stream.');
    } finally {
      setBusy(false);
    }
  };

  const renameCohortStream = async (event: FormEvent, cohort: ProgramCohort) => {
    event.preventDefault();
    const nextStream = cohortStreamEdits[cohort.id] ?? cohort.stream;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await parseResponse(
        await fetch(`/api/v1/admin/cohorts/${cohort.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stream: nextStream, syncClassNames: true }),
        }),
      );
      setNotice(`Updated cohort stream label for ${cohort.name}.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update cohort stream label.');
    } finally {
      setBusy(false);
    }
  };

  const updateProgramDuration = async (event: FormEvent, program: Program) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await parseResponse(
        await fetch(`/api/v1/admin/programs/${program.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ durationYears: programEdits[program.id] ?? program.durationYears }),
        }),
      );
      setNotice(`New intakes in ${program.name} will use the updated duration. Existing cohorts retain their original duration.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the program duration.');
    } finally {
      setBusy(false);
    }
  };

  const createUnit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await parseResponse(
        await fetch('/api/v1/admin/course-units', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(unitForm),
        }),
      );
      setUnitForm({ code: '', title: '' });
      setNotice('Course unit added to this institution.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add the course unit.');
    } finally {
      setBusy(false);
    }
  };

  const loadPlanIntoEditor = (plan: Plan) => {
    const latest = plan.versions[0];
    setPlanForm({
      programId: plan.programId,
      name: plan.name,
      entries:
        latest && latest.entries.length > 0
          ? latest.entries.map(entry => ({
              courseUnitId: entry.courseUnitId,
              studyYear: entry.studyYear,
              semesterNumber: entry.semesterNumber,
              minGroupSize: entry.minGroupSize,
              maxGroupSize: entry.maxGroupSize,
            }))
          : [{ courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }],
    });
    setNotice(`Loaded ${plan.program.code} (${plan.name}) into the Step 2 editor. Saving creates a new future-effective version.`);
  };

  const savePlan = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await parseResponse(
        await fetch('/api/v1/admin/curriculum-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(planForm),
        }),
      );
      const effectiveYear = saved.data.latestVersion.effectiveFromYear;
      setNotice(`Plan version ${saved.data.latestVersion.version} saved. It applies to academic years from ${effectiveYear} forward and preserves current offerings.`);
      setPlanForm(current => ({
        ...current,
        entries: [{ courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }],
      }));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the curriculum plan.');
    } finally {
      setBusy(false);
    }
  };

  const loadPreview = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    setPreview(null);
    setPublishSummary(null);
    try {
      const params = new URLSearchParams({ previewYear: String(yearForm.startYear) });
      terms.forEach(term => {
        params.append('semester', String(term.semesterNumber));
        params.append('termName', term.name);
      });
      const result = await parseResponse(await fetch(`/api/v1/admin/academic-years?${params.toString()}`));
      const previewData = result.data as AcademicYearPreview;
      setPreview(previewData);
      if (previewData.conflicts.length > 0 || previewData.warnings.length > 0) {
        setError('Resolve the listed conflicts or curriculum gaps in Step 3 before publishing.');
      } else {
        setNotice(`Preview verified for ${previewData.academicYear.name}. Review Step 4 to publish.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not preview offerings.');
    } finally {
      setBusy(false);
    }
  };

  const publishYear = async () => {
    if (!preview || preview.warnings.length > 0 || preview.conflicts.length > 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const name = `${yearForm.startYear}/${yearForm.startYear + 1}`;
      const result = await parseResponse(
        await fetch('/api/v1/admin/academic-years', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...yearForm, name, endYear: yearForm.startYear + 1, terms }),
        }),
      );
      const generationFailed = result.generation?.status === 'FAILED';
      const generationRunning = result.generation?.status === 'RUNNING';
      if (generationFailed || generationRunning) {
        setError(result.error || 'Academic year saved, but offering generation needs a retry in Generation history below.');
      } else {
        const summary: PublishSummary = {
          academicYearName: result.data.name,
          classes: Number(result.generation?.classes ?? 0),
          created: Number(result.generation?.created ?? result.generation?.offerings ?? 0),
          alreadyExisting: Number(result.generation?.alreadyExisting ?? 0),
          conflicts: Number(result.generation?.conflicts ?? 0),
        };
        setPublishSummary(summary);
        setNotice(
          `${summary.academicYearName} published: ${summary.created} created, ${summary.alreadyExisting} already existing, ${summary.conflicts} conflicts across ${summary.classes} cohort classes.`,
        );
      }
      setPreview(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not publish the academic year.');
    } finally {
      setBusy(false);
    }
  };

  const retryGeneration = async (year: AcademicYearRecord) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await parseResponse(await fetch(`/api/v1/admin/academic-years/${year.id}/generate`, { method: 'POST' }));
      const summary: PublishSummary = {
        academicYearName: year.name,
        classes: Number(result.data?.classes ?? 0),
        created: Number(result.data?.created ?? result.data?.offerings ?? 0),
        alreadyExisting: Number(result.data?.alreadyExisting ?? 0),
        conflicts: Number(result.data?.conflicts ?? 0),
      };
      setPublishSummary(summary);
      setNotice(
        `${year.name} idempotent publish verified: ${summary.created} created, ${summary.alreadyExisting} already existing, ${summary.conflicts} conflicts across ${summary.classes} cohort classes. Existing offerings were left unchanged.`,
      );
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Generation could not be retried.');
    } finally {
      setBusy(false);
    }
  };

  const addEntry = () =>
    setPlanForm(current => ({
      ...current,
      entries: [...current.entries, { courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }],
    }));

  const updateEntry = (index: number, field: keyof (typeof planForm.entries)[number], value: string) =>
    setPlanForm(current => ({
      ...current,
      entries: current.entries.map((entry, row) =>
        row === index
          ? {
              ...entry,
              [field]: ['studyYear', 'semesterNumber', 'minGroupSize', 'maxGroupSize'].includes(field) ? Number(value) : value,
            }
          : entry,
      ),
    }));

  const shiftDateYear = (value: string, delta: number) => {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCFullYear(date.getUTCFullYear() + delta);
    return date.toISOString().slice(0, 10);
  };

  const showSection = (section: Exclude<StepFilter, 'all'>) => stepFilter === 'all' || stepFilter === section;
  const previewBlocked = Boolean(!preview || preview.warnings.length > 0 || preview.conflicts.length > 0);

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '76rem' }}>
      <header className="page-header">
        <h1>Academic planning</h1>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', maxWidth: '68ch' }}>
          Manage programs and course units, save future-effective curriculum versions, preview cohorts before creation, and publish academic-year offerings without rewriting historical records.
        </p>
      </header>

      <nav aria-label="Academic planning steps" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {STEP_ITEMS.map(item => (
          <button
            key={item.key}
            type="button"
            className={stepFilter === item.key ? 'btn-primary' : 'btn-secondary'}
            aria-pressed={stepFilter === item.key}
            style={{ minHeight: '44px' }}
            onClick={() => setStepFilter(item.key)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {error && (
        <div role="alert" className="ledger-panel" style={{ padding: '1rem', borderColor: 'var(--color-danger)' }}>
          <p style={{ margin: 0, color: 'var(--color-danger)' }}>{error}</p>
        </div>
      )}
      {notice && (
        <div role="status" aria-live="polite" className="ledger-panel" style={{ padding: '1rem' }}>
          {notice}
        </div>
      )}
      {loading && (
        <p role="status" aria-live="polite">
          Loading academic records…
        </p>
      )}
      {!loading && !error && programs.length === 0 && (
        <p className="ledger-panel" style={{ padding: '1rem' }}>
          No programs have been added yet. Start with Step 1 below to add a program and course unit.
        </p>
      )}

      {showSection('setup') && (
        <section id="step-setup" aria-labelledby="setup-heading" className="ledger-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <h2 id="setup-heading" style={{ marginTop: 0, marginBottom: '0.375rem' }}>
              Step 1: Institution setup
            </h2>
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              Consequence: establishes programs and course units for this institution. Updating program duration affects future intakes only; continuing cohorts keep the duration assigned at intake.
            </p>
          </div>

          <CocisCatalogProvisionCard onProvisioned={() => void load()} />

          <div>
            <h3 id="programs-heading" style={{ marginTop: 0 }}>Programs</h3>
            {programs.length > 0 && (
              <ul style={{ paddingLeft: 0, listStyle: 'none', display: 'grid', gap: '0.875rem' }}>
                {programs.map(program => {
                  const defaultStreams = program.defaultStreams ?? [];
                  const programCohorts = program.cohorts ?? [];
                  const newDraft = newCohortForms[program.id] ?? { intakeYear: initialYear, stream: '' };
                  return (
                    <li
                      key={program.id}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-md)',
                        padding: '0.875rem',
                        display: 'grid',
                        gap: '0.75rem',
                      }}
                    >
                      <div>
                        <strong>{program.code}</strong> — {program.name} · {program.durationYears} years for new intakes
                        {program.curriculumDurationYears > program.durationYears
                          ? ` · curriculum retains up to ${program.curriculumDurationYears} years for current cohorts`
                          : ''}
                        {program.acceptsNewIntake ? ' · new intake enabled' : ''}
                        <div style={{ marginTop: '0.25rem', fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                          Default streams:{' '}
                          <span className="reg-number">
                            {defaultStreams.length > 0 ? defaultStreams.join(', ') : 'Single default stream'}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.875rem', alignItems: 'end' }}>
                        <form
                          onSubmit={event => void updateProgramDuration(event, program)}
                          style={{ display: 'flex', alignItems: 'end', gap: '0.625rem', flexWrap: 'wrap' }}
                        >
                          <label style={fieldStyle}>
                            <span>New intake duration for {program.code}</span>
                            <input
                              aria-label={`New intake duration for ${program.name}`}
                              type="number"
                              min={1}
                              max={12}
                              required
                              className="input"
                              style={controlStyle}
                              value={programEdits[program.id] ?? program.durationYears}
                              onChange={event =>
                                setProgramEdits(current => ({ ...current, [program.id]: Number(event.target.value) }))
                              }
                            />
                          </label>
                          <button
                            type="submit"
                            className="btn-secondary"
                            style={{ minHeight: '44px' }}
                            disabled={busy || (programEdits[program.id] ?? program.durationYears) === program.durationYears}
                          >
                            Update duration
                          </button>
                        </form>

                        <form
                          onSubmit={event => void updateProgramStreams(event, program)}
                          style={{ display: 'flex', alignItems: 'end', gap: '0.625rem', flexWrap: 'wrap', flex: '1 1 18rem' }}
                        >
                          <label style={{ ...fieldStyle, flex: '1 1 12rem' }}>
                            <span>Default streams for {program.code}</span>
                            <input
                              aria-label={`Default streams for ${program.name}`}
                              type="text"
                              placeholder="Day, Evening (or Day A, Day B)"
                              className="input"
                              style={controlStyle}
                              value={streamEdits[program.id] ?? defaultStreams.join(', ')}
                              onChange={event =>
                                setStreamEdits(current => ({ ...current, [program.id]: event.target.value }))
                              }
                            />
                          </label>
                          <button type="submit" className="btn-secondary" style={{ minHeight: '44px' }} disabled={busy}>
                            Save streams
                          </button>
                        </form>
                      </div>

                      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.625rem', display: 'grid', gap: '0.5rem' }}>
                        <div style={{ fontSize: '0.84375rem', fontWeight: 600 }}>
                          Cohorts &amp; isolated streams ({programCohorts.length})
                        </div>
                        {programCohorts.length > 0 && (
                          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                            {programCohorts.map(cohort => {
                              const currentStream = cohortStreamEdits[cohort.id] ?? cohort.stream;
                              return (
                                <li
                                  key={cohort.id}
                                  style={{
                                    display: 'flex',
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.5rem',
                                    padding: '0.5rem 0.625rem',
                                    borderRadius: 'var(--radius-sm)',
                                    background: 'var(--surface-2)',
                                  }}
                                >
                                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>{cohort.name}</span>
                                    <span className={cohort.stream ? 'badge badge-info' : 'badge badge-subtle'}>
                                      {cohort.stream || 'Unlabeled'}
                                    </span>
                                  </div>
                                  <form
                                    onSubmit={event => void renameCohortStream(event, cohort)}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}
                                  >
                                    <input
                                      aria-label={`Stream label for ${cohort.name}`}
                                      type="text"
                                      placeholder="Day, Evening, Day A..."
                                      maxLength={32}
                                      className="input"
                                      style={{ minHeight: '44px', width: '10.5rem', fontSize: '0.875rem' }}
                                      value={currentStream}
                                      onChange={event =>
                                        setCohortStreamEdits(current => ({ ...current, [cohort.id]: event.target.value }))
                                      }
                                    />
                                    <button
                                      type="submit"
                                      className="btn-secondary"
                                      style={{ minHeight: '44px' }}
                                      disabled={busy || currentStream.trim() === cohort.stream}
                                    >
                                      Update stream
                                    </button>
                                  </form>
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        <form
                          onSubmit={event => void createCohortStream(event, program)}
                          style={{ display: 'flex', alignItems: 'end', gap: '0.625rem', flexWrap: 'wrap', marginTop: '0.25rem' }}
                        >
                          <label style={fieldStyle}>
                            <span>Intake year</span>
                            <input
                              aria-label={`Intake year for new ${program.code} stream`}
                              type="number"
                              min={2000}
                              max={2100}
                              required
                              className="input"
                              style={{ ...controlStyle, width: '7.5rem' }}
                              value={newDraft.intakeYear}
                              onChange={event =>
                                setNewCohortForms(current => ({
                                  ...current,
                                  [program.id]: { ...newDraft, intakeYear: Number(event.target.value) },
                                }))
                              }
                            />
                          </label>
                          <label style={fieldStyle}>
                            <span>Add stream cohort</span>
                            <input
                              aria-label={`New stream name for ${program.code}`}
                              type="text"
                              placeholder="Day A, Day B, Evening..."
                              maxLength={32}
                              required
                              className="input"
                              style={{ ...controlStyle, width: '13rem' }}
                              value={newDraft.stream}
                              onChange={event =>
                                setNewCohortForms(current => ({
                                  ...current,
                                  [program.id]: { ...newDraft, stream: event.target.value },
                                }))
                              }
                            />
                          </label>
                          <button type="submit" className="btn-secondary" style={{ minHeight: '44px' }} disabled={busy}>
                            + Add stream cohort
                          </button>
                        </form>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <form onSubmit={event => void createProgram(event)} style={{ ...gridStyle, alignItems: 'end', marginTop: '1rem' }}>
              <label style={fieldStyle}>
                <span>Program code</span>
                <input
                  required
                  minLength={2}
                  maxLength={20}
                  className="input"
                  style={controlStyle}
                  value={programForm.code}
                  onChange={event => setProgramForm(current => ({ ...current, code: event.target.value }))}
                />
              </label>
              <label style={fieldStyle}>
                <span>Program name</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  className="input"
                  style={controlStyle}
                  value={programForm.name}
                  onChange={event => setProgramForm(current => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label style={fieldStyle}>
                <span>Duration in years</span>
                <input
                  required
                  type="number"
                  min={1}
                  max={12}
                  className="input"
                  style={controlStyle}
                  value={programForm.durationYears}
                  onChange={event => setProgramForm(current => ({ ...current, durationYears: Number(event.target.value) }))}
                />
              </label>
              <label style={fieldStyle}>
                <span>Default streams (optional)</span>
                <input
                  type="text"
                  placeholder="Day, Evening"
                  className="input"
                  style={controlStyle}
                  value={programForm.defaultStreamsText}
                  onChange={event => setProgramForm(current => ({ ...current, defaultStreamsText: event.target.value }))}
                />
              </label>
              <button type="submit" className="btn-secondary" style={{ minHeight: '44px' }} disabled={busy}>
                Add program
              </button>
            </form>
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
            <h3 id="units-heading" style={{ marginTop: 0 }}>Course units</h3>
            <p style={{ color: 'var(--color-text-secondary)' }}>
              Course units belong to this institution. Add each unit once, then place it into recurring plans in Step 2.
            </p>
            {units.length > 0 && (
              <ul style={{ paddingLeft: '1.25rem', maxHeight: '12rem', overflowY: 'auto' }}>
                {units.map(unit => (
                  <li key={unit.id}>
                    <span className="reg-number">{unit.code}</span> — {unit.title}
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={event => void createUnit(event)} style={{ ...gridStyle, alignItems: 'end', marginTop: '1rem' }}>
              <label style={fieldStyle}>
                <span>Course code</span>
                <input
                  required
                  minLength={2}
                  maxLength={20}
                  className="input reg-number"
                  style={controlStyle}
                  value={unitForm.code}
                  onChange={event => setUnitForm(current => ({ ...current, code: event.target.value }))}
                />
              </label>
              <label style={fieldStyle}>
                <span>Course title</span>
                <input
                  required
                  minLength={2}
                  maxLength={160}
                  className="input"
                  style={controlStyle}
                  value={unitForm.title}
                  onChange={event => setUnitForm(current => ({ ...current, title: event.target.value }))}
                />
              </label>
              <button type="submit" className="btn-secondary" style={{ minHeight: '44px' }} disabled={busy}>
                Add course unit
              </button>
            </form>
          </div>
        </section>
      )}

      {showSection('plans') && (
        <section id="step-plans" aria-labelledby="curriculum-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
          <h2 id="curriculum-heading" style={{ marginTop: 0, marginBottom: '0.375rem' }}>
            Step 2: Recurring curriculum plans
          </h2>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            Consequence: saving creates a new immutable plan version that applies only to future academic years. Current and historical offerings keep the plan version that generated them and are never rewritten.
          </p>

          {plans.map(plan => (
            <div
              key={plan.id}
              style={{
                borderBottom: '1px solid var(--border-subtle)',
                padding: '0.75rem 0',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
              }}
            >
              <span>
                <strong>
                  {plan.program.code} · {plan.name}
                </strong>
                {plan.versions[0]
                  ? ` — version ${plan.versions[0].version}, effective from ${plan.versions[0].effectiveFromYear}, ${plan.versions[0].entries.length} planned units`
                  : ' — no saved version'}
              </span>
              {plan.versions[0] && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: '44px' }}
                  onClick={() => loadPlanIntoEditor(plan)}
                >
                  Load version {plan.versions[0].version} into editor
                </button>
              )}
            </div>
          ))}

          {programs.length === 0 || units.length === 0 ? (
            <p style={{ marginTop: '1rem' }}>Add at least one program and one course unit in Step 1 to start a curriculum plan.</p>
          ) : (
            <form onSubmit={event => void savePlan(event)} style={{ display: 'grid', gap: '1rem', marginTop: '1rem' }}>
              <div style={gridStyle}>
                <label style={fieldStyle}>
                  <span>Program</span>
                  <select
                    required
                    className="input"
                    style={controlStyle}
                    value={planForm.programId}
                    onChange={event => setPlanForm(current => ({ ...current, programId: event.target.value }))}
                  >
                    <option value="">Choose a program</option>
                    {programs.map(program => (
                      <option key={program.id} value={program.id}>
                        {program.code} — {program.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={fieldStyle}>
                  <span>Plan name</span>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    className="input"
                    style={controlStyle}
                    value={planForm.name}
                    onChange={event => setPlanForm(current => ({ ...current, name: event.target.value }))}
                  />
                </label>
              </div>
              <div>
                <h3>Course placement</h3>
                {planForm.entries.map((entry, index) => (
                  <fieldset key={index} style={{ border: '0', borderTop: '1px solid var(--border-subtle)', padding: '0.9rem 0', margin: 0 }}>
                    <legend className="sr-only">Course placement {index + 1}</legend>
                    <div style={{ ...gridStyle, alignItems: 'end' }}>
                      <label style={fieldStyle}>
                        <span>Course unit</span>
                        <select
                          required
                          className="input"
                          style={controlStyle}
                          value={entry.courseUnitId}
                          onChange={event => updateEntry(index, 'courseUnitId', event.target.value)}
                        >
                          <option value="">Choose a course</option>
                          {units.map(unit => (
                            <option key={unit.id} value={unit.id}>
                              {unit.code} — {unit.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label style={fieldStyle}>
                        <span>Study year</span>
                        <select
                          required
                          className="input"
                          style={controlStyle}
                          value={entry.studyYear}
                          onChange={event => updateEntry(index, 'studyYear', event.target.value)}
                        >
                          {Array.from(
                            { length: programs.find(program => program.id === planForm.programId)?.curriculumDurationYears ?? 12 },
                            (_, year) => (
                              <option key={year + 1} value={year + 1}>
                                Year {year + 1}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label style={fieldStyle}>
                        <span>Semester</span>
                        <select
                          className="input"
                          style={controlStyle}
                          value={entry.semesterNumber}
                          onChange={event => updateEntry(index, 'semesterNumber', event.target.value)}
                        >
                          {[1, 2, 3, 4].map(semester => (
                            <option key={semester} value={semester}>
                              Semester {semester}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label style={fieldStyle}>
                        <span>Minimum group size</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          className="input"
                          style={controlStyle}
                          value={entry.minGroupSize}
                          onChange={event => updateEntry(index, 'minGroupSize', event.target.value)}
                        />
                      </label>
                      <label style={fieldStyle}>
                        <span>Maximum group size</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          className="input"
                          style={controlStyle}
                          value={entry.maxGroupSize}
                          onChange={event => updateEntry(index, 'maxGroupSize', event.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ minHeight: '44px' }}
                        onClick={() =>
                          setPlanForm(current => ({
                            ...current,
                            entries: current.entries.filter((_, row) => row !== index),
                          }))
                        }
                        disabled={planForm.entries.length === 1}
                      >
                        Remove course row
                      </button>
                    </div>
                  </fieldset>
                ))}
                <button type="button" className="btn-secondary" style={{ minHeight: '44px' }} onClick={addEntry}>
                  Add course placement
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ minHeight: '44px' }}
                  disabled={busy || !planForm.programId || !planForm.name}
                >
                  {busy ? 'Saving…' : 'Save future plan version'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {showSection('preview') && (
        <section id="step-preview" aria-labelledby="year-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
          <h2 id="year-heading" style={{ marginTop: 0, marginBottom: '0.375rem' }}>
            Step 3: Preview academic year
          </h2>
          <p style={{ color: 'var(--color-text-secondary)' }}>
            Consequence: dry-run preview reads curriculum versions, cohorts, study years, and term configuration without saving any changes. Step 4 publishes only from a clean preview matching these exact inputs.
          </p>

          <form
            onSubmit={event => {
              event.preventDefault();
              void loadPreview();
            }}
            style={{ display: 'grid', gap: '1rem' }}
          >
            <div style={gridStyle}>
              <div style={fieldStyle}>
                <span>Academic year name</span>
                <div className="input" aria-live="polite" style={controlStyle}>
                  {yearForm.startYear}/{yearForm.startYear + 1}
                </div>
              </div>
              <label style={fieldStyle}>
                <span>Starting year</span>
                <input
                  required
                  type="number"
                  min={2000}
                  max={2200}
                  className="input"
                  style={controlStyle}
                  value={yearForm.startYear}
                  onChange={event => {
                    const nextYear = Number(event.target.value);
                    setYearForm(current => {
                      const delta = nextYear - current.startYear;
                      return {
                        ...current,
                        startYear: nextYear,
                        startDate: shiftDateYear(current.startDate, delta),
                        endDate: shiftDateYear(current.endDate, delta),
                      };
                    });
                    setTerms(current =>
                      current.map(term => ({
                        ...term,
                        startDate: shiftDateYear(term.startDate, nextYear - yearForm.startYear),
                        endDate: shiftDateYear(term.endDate, nextYear - yearForm.startYear),
                      })),
                    );
                  }}
                />
              </label>
              <div style={fieldStyle}>
                <span>Ending year</span>
                <div className="input" aria-live="polite" style={controlStyle}>
                  {yearForm.startYear + 1}
                </div>
              </div>
              <label style={fieldStyle}>
                <span>Starts</span>
                <input
                  required
                  type="date"
                  className="input"
                  style={controlStyle}
                  value={yearForm.startDate}
                  onChange={event => setYearForm(current => ({ ...current, startDate: event.target.value }))}
                />
              </label>
              <label style={fieldStyle}>
                <span>Ends</span>
                <input
                  required
                  type="date"
                  className="input"
                  style={controlStyle}
                  value={yearForm.endDate}
                  onChange={event => setYearForm(current => ({ ...current, endDate: event.target.value }))}
                />
              </label>
            </div>
            <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
              The date range must start in {yearForm.startYear} and end in {yearForm.startYear + 1}. Each semester must fall inside these dates.
            </p>
            <label style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', minHeight: '44px' }}>
              <input
                type="checkbox"
                checked={yearForm.isCurrent}
                onChange={event => setYearForm(current => ({ ...current, isCurrent: event.target.checked }))}
              />
              <span>Make this the current academic year</span>
            </label>

            {terms.map((term, index) => (
              <fieldset key={index} style={{ border: '0', borderTop: '1px solid var(--border-subtle)', padding: '0.9rem 0', margin: 0 }}>
                <legend>Semester {term.semesterNumber}</legend>
                <div style={{ ...gridStyle, alignItems: 'end' }}>
                  <label style={fieldStyle}>
                    <span>Term name</span>
                    <input
                      required
                      className="input"
                      style={controlStyle}
                      value={term.name}
                      onChange={event =>
                        setTerms(current => current.map((row, i) => (i === index ? { ...row, name: event.target.value } : row)))
                      }
                    />
                  </label>
                  <label style={fieldStyle}>
                    <span>Starts</span>
                    <input
                      required
                      type="date"
                      className="input"
                      style={controlStyle}
                      value={term.startDate}
                      onChange={event =>
                        setTerms(current => current.map((row, i) => (i === index ? { ...row, startDate: event.target.value } : row)))
                      }
                    />
                  </label>
                  <label style={fieldStyle}>
                    <span>Ends</span>
                    <input
                      required
                      type="date"
                      className="input"
                      style={controlStyle}
                      value={term.endDate}
                      onChange={event =>
                        setTerms(current => current.map((row, i) => (i === index ? { ...row, endDate: event.target.value } : row)))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ minHeight: '44px' }}
                    onClick={() => setTerms(current => current.filter((_, i) => i !== index))}
                    disabled={terms.length === 1}
                  >
                    Remove semester
                  </button>
                </div>
              </fieldset>
            ))}

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.75rem' }}>
              {terms.length < 4 ? (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ minHeight: '44px' }}
                  onClick={() =>
                    setTerms(current => [
                      ...current,
                      {
                        semesterNumber: Math.max(0, ...current.map(term => term.semesterNumber)) + 1,
                        name: `Semester ${Math.max(0, ...current.map(term => term.semesterNumber)) + 1}`,
                        startDate: yearForm.startDate,
                        endDate: yearForm.endDate,
                      },
                    ])
                  }
                >
                  Add semester
                </button>
              ) : (
                <span />
              )}
              <button type="submit" className="btn-primary" style={{ minHeight: '44px' }} disabled={busy}>
                {busy ? 'Preparing preview…' : 'Preview generated offerings'}
              </button>
            </div>
          </form>

          {preview && (
            <div role="region" aria-labelledby="preview-heading" style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
              <h3 id="preview-heading">Preview for {preview.academicYear.name}</h3>
              <p style={{ marginBottom: '0.75rem' }}>
                <strong>{preview.summary.classes}</strong> cohort classes · <strong>{preview.summary.offerings}</strong> proposed offerings ({preview.summary.toCreate} new · {preview.summary.alreadyExisting} already existing · {preview.summary.conflicts} conflicts)
              </p>

              {preview.conflicts.length > 0 && (
                <div role="alert" style={{ padding: '0.875rem', border: '1px solid var(--color-danger)', borderRadius: '8px', marginBottom: '0.75rem' }}>
                  <strong>Conflicts blocking new publication:</strong>
                  <ul style={{ margin: '0.375rem 0 0', paddingLeft: '1.25rem' }}>
                    {preview.conflicts.map(conflict => (
                      <li key={conflict}>{conflict}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.warnings.length > 0 && (
                <div role="alert" style={{ padding: '0.875rem', border: '1px solid var(--color-warning)', borderRadius: '8px', marginBottom: '0.75rem' }}>
                  <strong>Curriculum or term gaps:</strong>
                  <ul style={{ margin: '0.375rem 0 0', paddingLeft: '1.25rem' }}>
                    {preview.warnings.map(warning => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preview.conflicts.length === 0 && preview.warnings.length === 0 && (
                <p role="status" style={{ color: 'var(--color-success)' }}>
                  Every active program cohort matches an effective curriculum version and configured semester. Ready for Step 4 publication.
                </p>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', marginTop: '0.75rem' }}>
                {preview.rows.map(row => (
                  <article
                    key={`${row.programCode}-${row.cohort}`}
                    style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '0.875rem 1rem' }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <div>
                        <strong>{row.programCode}</strong> · {row.cohort} · Year {row.studyYear}
                      </div>
                      <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                        {row.planName} (v{row.planVersion}, effective {row.effectiveFromYear}) · {row.courses} offerings
                      </span>
                    </div>
                    {row.proposedOfferings.length > 0 && (
                      <ul style={{ listStyle: 'none', padding: 0, margin: '0.625rem 0 0', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                        {row.proposedOfferings.map(off => (
                          <li
                            key={`${off.courseUnitId}-${off.semesterNumber}`}
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.5rem',
                              fontSize: '0.875rem',
                              borderTop: '1px solid var(--border-subtle)',
                              paddingTop: '0.375rem',
                            }}
                          >
                            <span>
                              <span className="reg-number">{off.courseCode}</span> — {off.courseTitle} ({off.termName}, groups {off.minGroupSize}–{off.maxGroupSize})
                            </span>
                            <span
                              className={`badge ${
                                off.status === 'CONFLICT'
                                  ? 'badge-danger'
                                  : off.status === 'ALREADY_EXISTS'
                                    ? 'badge-subtle'
                                    : 'badge-success'
                              }`}
                            >
                              {off.status === 'CONFLICT'
                                ? off.conflictReason || 'Conflict'
                                : off.status === 'ALREADY_EXISTS'
                                  ? 'Already exists'
                                  : 'Create'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {showSection('publish') && (
        <section id="step-publish" aria-labelledby="publish-heading" className="ledger-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <h2 id="publish-heading" style={{ marginTop: 0, marginBottom: '0.375rem' }}>
              Step 4: Publish & recovery history
            </h2>
            <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
              Consequence: creates the validated academic year and generates missing cohort offerings idempotently. Existing and historical offerings are never overwritten, and re-running publication reports exact created, already-existing, and conflict counts.
            </p>
          </div>

          <div style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '1rem' }}>
            {preview ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
                <div>
                  <strong>Validated preview ready: {preview.academicYear.name}</strong>
                  <p style={{ margin: '0.25rem 0 0', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                    {preview.summary.classes} cohort classes · {preview.summary.toCreate} new · {preview.summary.alreadyExisting} already existing · {preview.summary.conflicts} conflicts
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ minHeight: '44px' }}
                  disabled={busy || previewBlocked}
                  onClick={() => void publishYear()}
                >
                  {busy ? 'Publishing…' : `Publish ${preview.academicYear.name}`}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
                <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
                  Run Step 3 preview for {yearForm.startYear}/{yearForm.startYear + 1} before publishing so inputs, plan versions, and conflicts are verified first.
                </p>
                <button type="button" className="btn-secondary" style={{ minHeight: '44px' }} disabled={busy} onClick={() => void loadPreview()}>
                  {busy ? 'Preparing preview…' : 'Preview now'}
                </button>
              </div>
            )}
          </div>

          {publishSummary && (
            <div role="status" aria-live="polite" style={{ padding: '1rem', border: '1px solid var(--color-success)', borderRadius: '10px' }}>
              <strong>Publication summary for {publishSummary.academicYearName}</strong>
              <p style={{ margin: '0.25rem 0 0', color: 'var(--color-text-secondary)' }}>
                {publishSummary.created} created · {publishSummary.alreadyExisting} already existing · {publishSummary.conflicts} conflicts · {publishSummary.classes} cohort classes processed
              </p>
            </div>
          )}

          <div style={{ border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '1rem' }}>
            <h3 style={{ marginTop: 0, fontSize: '1rem' }}>Partial-failure recovery</h3>
            <p style={{ margin: '0 0 0.5rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem', lineHeight: 1.6 }}>
              If year creation saves while offering generation marks <strong>FAILED</strong> or returns an in-progress conflict (HTTP 409), fix the reported curriculum gap or duplicate offerings first, then select <strong>Retry generation</strong> in Generation history below. Retries are idempotent: already-created offerings are preserved untouched, and missing offerings are created safely.
            </p>
          </div>

          <div>
            <h3 id="history-heading" style={{ marginTop: 0 }}>Generation history</h3>
            {years.length === 0 ? (
              <p>No academic years published yet.</p>
            ) : (
              <div className="table-responsive-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Academic year</th>
                      <th>Terms</th>
                      <th>Cohort classes</th>
                      <th>Generation status</th>
                      <th style={{ textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {years.map(year => {
                      const summary = year.generation?.result?.summary;
                      return (
                        <tr key={year.id}>
                          <td data-label="Academic year">
                            {year.name}
                            {year.isCurrent ? ' · Current' : ''}
                          </td>
                          <td data-label="Terms">{year.terms.map(term => term.name).join(', ')}</td>
                          <td data-label="Cohort classes">{year._count.classes}</td>
                          <td data-label="Generation status">
                            {year.generation?.status ?? 'Not started'}
                            {summary && summary.created !== undefined
                              ? ` (${summary.created} created, ${summary.alreadyExisting ?? 0} existing)`
                              : ''}
                            {year.generation?.errorSummary ? ` · ${year.generation.errorSummary}` : ''}
                          </td>
                          <td data-label="Action" style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ minHeight: '44px' }}
                              disabled={busy}
                              onClick={() => void retryGeneration(year)}
                            >
                              {year.generation?.status === 'COMPLETED' ? 'Verify publish' : 'Retry generation'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
