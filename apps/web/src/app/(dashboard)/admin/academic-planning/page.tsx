'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

type Program = { id: string; code: string; name: string; durationYears: number; curriculumDurationYears: number; acceptsNewIntake: boolean };
type CourseUnit = { id: string; code: string; title: string };
type Plan = { id: string; programId: string; name: string; program: Pick<Program, 'id' | 'code' | 'name' | 'durationYears' | 'curriculumDurationYears'>; versions: Array<{ id: string; version: number; effectiveFromYear: number; entries: Array<{ courseUnitId: string; studyYear: number; semesterNumber: number; minGroupSize: number; maxGroupSize: number; courseUnit: CourseUnit }> }> };
type TermInput = { semesterNumber: number; name: string; startDate: string; endDate: string };
type Preview = { rows: Array<{ programCode: string; cohort: string; studyYear: number; courses: number }>; warnings: string[]; classes: number; offerings: number };
type AcademicYearRecord = { id: string; name: string; startYear: number; endYear: number; isCurrent: boolean; terms: Array<{ id: string; name: string; semesterNumber: number | null }>; generation: { status: string; errorSummary?: string | null; result?: unknown } | null; _count: { classes: number } };

const fieldStyle = { display: 'flex', flexDirection: 'column' as const, gap: '0.375rem' };
const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '0.875rem' };

export default function AcademicPlanningPage() {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [units, setUnits] = useState<CourseUnit[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [years, setYears] = useState<AcademicYearRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [programForm, setProgramForm] = useState({ code: '', name: '', durationYears: 3 });
  const [programEdits, setProgramEdits] = useState<Record<string, number>>({});
  const [unitForm, setUnitForm] = useState({ code: '', title: '' });
  const [planForm, setPlanForm] = useState({ programId: '', name: '', entries: [{ courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }] });
  const initialYear = new Date().getUTCFullYear();
  const [yearForm, setYearForm] = useState({ startYear: initialYear, startDate: `${initialYear}-08-01`, endDate: `${initialYear + 1}-07-31`, isCurrent: false });
  const [terms, setTerms] = useState<TermInput[]>([
    { semesterNumber: 1, name: 'Semester 1', startDate: `${initialYear}-08-01`, endDate: `${initialYear}-12-31` },
    { semesterNumber: 2, name: 'Semester 2', startDate: `${initialYear + 1}-01-01`, endDate: `${initialYear + 1}-07-31` },
  ]);
  const [preview, setPreview] = useState<Preview | null>(null);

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
      const payloads = await Promise.all(results.map(async response => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Could not load academic setup.');
        return payload.data;
      }));
      setPrograms(payloads[0]);
      setUnits(payloads[1]);
      setPlans(payloads[2]);
      setYears(payloads[3]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load academic setup.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPreview(null); }, [yearForm, terms]);

  const parseResponse = async (response: Response) => {
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'The change could not be saved.');
    return payload;
  };

  const createProgram = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await parseResponse(await fetch('/api/v1/admin/programs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(programForm) }));
      setProgramForm({ code: '', name: '', durationYears: 3 }); setNotice('Program added. Add its course units and recurring curriculum next.'); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the program.'); }
    finally { setBusy(false); }
  };

  const updateProgramDuration = async (event: FormEvent, program: Program) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await parseResponse(await fetch(`/api/v1/admin/programs/${program.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationYears: programEdits[program.id] ?? program.durationYears }),
      }));
      setNotice(`New intakes in ${program.name} will use the updated duration. Existing cohorts retain their original duration.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update the program duration.'); }
    finally { setBusy(false); }
  };

  const createUnit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await parseResponse(await fetch('/api/v1/admin/course-units', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(unitForm) }));
      setUnitForm({ code: '', title: '' }); setNotice('Course unit added to this institution.'); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not add the course unit.'); }
    finally { setBusy(false); }
  };

  const savePlan = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const saved = await parseResponse(await fetch('/api/v1/admin/curriculum-plans', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(planForm) }));
      const effectiveYear = saved.data.latestVersion.effectiveFromYear;
      setNotice(`Plan version ${saved.data.latestVersion.version} saved. It will apply to academic years from ${effectiveYear}.`);
      setPlanForm(current => ({ ...current, entries: [{ courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }] }));
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the curriculum plan.'); }
    finally { setBusy(false); }
  };

  const loadPreview = async () => {
    setBusy(true); setError(''); setNotice(''); setPreview(null);
    try {
      const params = new URLSearchParams({ previewYear: String(yearForm.startYear) });
      terms.forEach(term => params.append('semester', String(term.semesterNumber)));
      const result = await parseResponse(await fetch(`/api/v1/admin/academic-years?${params.toString()}`));
      setPreview(result.data);
      if (result.data.warnings.length) setError('Resolve the listed curriculum gaps before creating this year.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not preview offerings.'); }
    finally { setBusy(false); }
  };

  const createYear = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const name = `${yearForm.startYear}/${yearForm.startYear + 1}`;
      const result = await parseResponse(await fetch('/api/v1/admin/academic-years', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...yearForm, name, endYear: yearForm.startYear + 1, terms }) }));
      const generationFailed = result.generation?.status === 'FAILED';
      if (generationFailed) setError(result.error || 'Year saved, but offering generation needs a retry.');
      else setNotice(`${result.data.name} created with ${result.generation.offerings} offerings across ${result.generation.classes} cohort classes.`);
      setPreview(null); await load();
      if (generationFailed) setError(result.error || 'Year saved, but offering generation needs a retry.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create the academic year.'); }
    finally { setBusy(false); }
  };

  const retryGeneration = async (year: AcademicYearRecord) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await parseResponse(await fetch(`/api/v1/admin/academic-years/${year.id}/generate`, { method: 'POST' }));
      setNotice(`${year.name} generation completed: ${result.data.offerings} offerings across ${result.data.classes} cohort classes.`);
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Generation could not be retried.'); }
    finally { setBusy(false); }
  };

  const addEntry = () => setPlanForm(current => ({ ...current, entries: [...current.entries, { courseUnitId: '', studyYear: 1, semesterNumber: 1, minGroupSize: 5, maxGroupSize: 10 }] }));
  const updateEntry = (index: number, field: keyof typeof planForm.entries[number], value: string) => setPlanForm(current => ({ ...current, entries: current.entries.map((entry, row) => row === index ? { ...entry, [field]: ['studyYear', 'semesterNumber', 'minGroupSize', 'maxGroupSize'].includes(field) ? Number(value) : value } : entry) }));
  const shiftDateYear = (value: string, delta: number) => {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCFullYear(date.getUTCFullYear() + delta);
    return date.toISOString().slice(0, 10);
  };

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '76rem' }}>
      <header className="page-header">
        <h1>Academic planning</h1>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', maxWidth: '68ch' }}>
          Set up programs and course units, keep the recurring plan current, then preview and generate the offerings for each new academic year. Plan changes apply to future years only.
        </p>
      </header>

      {error && <div role="alert" className="ledger-panel" style={{ padding: '1rem' }}><p style={{ margin: 0 }}>{error}</p></div>}
      {notice && <div role="status" aria-live="polite" className="ledger-panel" style={{ padding: '1rem' }}>{notice}</div>}
      {loading ? <p role="status" aria-live="polite">Loading academic records…</p> : null}
      {!loading && !error && programs.length === 0 && <p className="ledger-panel" style={{ padding: '1rem' }}>Start by adding a program. No academic records have been created yet.</p>}
      <nav aria-label="Academic setup sections" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <a href="#programs-heading">Programs</a><a href="#units-heading">Course units</a><a href="#curriculum-heading">Curriculum plans</a><a href="#year-heading">Academic years</a><a href="#history-heading">Generation history</a>
      </nav>

      <section aria-labelledby="programs-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <h2 id="programs-heading" style={{ marginTop: 0 }}>Programs</h2>
        <p style={{ color: 'var(--color-text-secondary)' }}>Duration changes apply to new intakes. Existing cohorts keep the duration set when they entered, and their later study years remain available in the curriculum plan.</p>
        {programs.length > 0 && <ul style={{ paddingLeft: '1.25rem' }}>{programs.map(program => <li key={program.id} style={{ marginBottom: '0.9rem' }}>
          <div><strong>{program.code}</strong> — {program.name} · {program.durationYears} years for new intakes{program.curriculumDurationYears > program.durationYears ? ` · curriculum retains up to ${program.curriculumDurationYears} years for current cohorts` : ''}{program.acceptsNewIntake ? ' · new intake enabled' : ''}</div>
          <form onSubmit={event => void updateProgramDuration(event, program)} style={{ display: 'flex', alignItems: 'end', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
            <label style={fieldStyle}><span>New intake duration for {program.code}</span><input aria-label={`New intake duration for ${program.name}`} type="number" min={1} max={12} required className="input" value={programEdits[program.id] ?? program.durationYears} onChange={event => setProgramEdits(current => ({ ...current, [program.id]: Number(event.target.value) }))} /></label>
            <button className="btn-secondary" disabled={busy || (programEdits[program.id] ?? program.durationYears) === program.durationYears}>Update duration</button>
          </form>
        </li>)}</ul>}
        <form onSubmit={event => void createProgram(event)} style={{ ...gridStyle, alignItems: 'end', marginTop: '1rem' }}>
          <label style={fieldStyle}><span>Program code</span><input required minLength={2} maxLength={20} className="input" value={programForm.code} onChange={event => setProgramForm(current => ({ ...current, code: event.target.value }))} /></label>
          <label style={fieldStyle}><span>Program name</span><input required minLength={2} maxLength={120} className="input" value={programForm.name} onChange={event => setProgramForm(current => ({ ...current, name: event.target.value }))} /></label>
          <label style={fieldStyle}><span>Duration in years</span><input required type="number" min={1} max={12} className="input" value={programForm.durationYears} onChange={event => setProgramForm(current => ({ ...current, durationYears: Number(event.target.value) }))} /></label>
          <button className="btn-secondary" disabled={busy}>Add program</button>
        </form>
      </section>

      <section aria-labelledby="units-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <h2 id="units-heading" style={{ marginTop: 0 }}>Course units</h2>
        <p style={{ color: 'var(--color-text-secondary)' }}>Course units belong to this institution. Add each unit once, then place it in one or more program plans.</p>
        {units.length > 0 && <ul style={{ paddingLeft: '1.25rem', maxHeight: '12rem', overflowY: 'auto' }}>{units.map(unit => <li key={unit.id}><span className="reg-number">{unit.code}</span> — {unit.title}</li>)}</ul>}
        <form onSubmit={event => void createUnit(event)} style={{ ...gridStyle, alignItems: 'end', marginTop: '1rem' }}>
          <label style={fieldStyle}><span>Course code</span><input required minLength={2} maxLength={20} className="input reg-number" value={unitForm.code} onChange={event => setUnitForm(current => ({ ...current, code: event.target.value }))} /></label>
          <label style={fieldStyle}><span>Course title</span><input required minLength={2} maxLength={160} className="input" value={unitForm.title} onChange={event => setUnitForm(current => ({ ...current, title: event.target.value }))} /></label>
          <button className="btn-secondary" disabled={busy}>Add course unit</button>
        </form>
      </section>

      <section aria-labelledby="curriculum-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <h2 id="curriculum-heading" style={{ marginTop: 0 }}>Recurring curriculum plans</h2>
        <p style={{ color: 'var(--color-text-secondary)' }}>Saving creates an immutable plan version. Generated offerings keep the version that created them; current and previous years are not rewritten. Group size defaults are carried to each generated offering for representative group setup.</p>
        {plans.map(plan => <p key={plan.id} style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '0.65rem' }}><strong>{plan.program.code} · {plan.name}</strong>{plan.versions[0] ? ` — version ${plan.versions[0].version}, effective ${plan.versions[0].effectiveFromYear}, ${plan.versions[0].entries.length} planned units` : ' — no saved version'}</p>)}
        {programs.length === 0 || units.length === 0 ? <p>Add at least one program and one course unit to start a curriculum plan.</p> : (
          <form onSubmit={event => void savePlan(event)} style={{ display: 'grid', gap: '1rem', marginTop: '1rem' }}>
            <div style={gridStyle}>
              <label style={fieldStyle}><span>Program</span><select required className="input" value={planForm.programId} onChange={event => setPlanForm(current => ({ ...current, programId: event.target.value }))}><option value="">Choose a program</option>{programs.map(program => <option key={program.id} value={program.id}>{program.code} — {program.name}</option>)}</select></label>
              <label style={fieldStyle}><span>Plan name</span><input required minLength={2} maxLength={120} className="input" value={planForm.name} onChange={event => setPlanForm(current => ({ ...current, name: event.target.value }))} /></label>
            </div>
            <div>
              <h3>Course placement</h3>
              {planForm.entries.map((entry, index) => <fieldset key={index} style={{ border: '0', borderTop: '1px solid var(--border-subtle)', padding: '0.9rem 0', margin: 0 }}>
                <legend className="sr-only">Course placement {index + 1}</legend>
                <div style={gridStyle}>
                  <label style={fieldStyle}><span>Course unit</span><select required className="input" value={entry.courseUnitId} onChange={event => updateEntry(index, 'courseUnitId', event.target.value)}><option value="">Choose a course</option>{units.map(unit => <option key={unit.id} value={unit.id}>{unit.code} — {unit.title}</option>)}</select></label>
                  <label style={fieldStyle}><span>Study year</span><select required className="input" value={entry.studyYear} onChange={event => updateEntry(index, 'studyYear', event.target.value)}>{Array.from({ length: programs.find(program => program.id === planForm.programId)?.curriculumDurationYears ?? 12 }, (_, year) => <option key={year + 1} value={year + 1}>Year {year + 1}</option>)}</select></label>
                  <label style={fieldStyle}><span>Semester</span><select className="input" value={entry.semesterNumber} onChange={event => updateEntry(index, 'semesterNumber', event.target.value)}>{[1, 2, 3, 4].map(semester => <option key={semester} value={semester}>Semester {semester}</option>)}</select></label>
                  <label style={fieldStyle}><span>Minimum group size</span><input type="number" min={1} max={100} className="input" value={entry.minGroupSize} onChange={event => updateEntry(index, 'minGroupSize', event.target.value)} /></label>
                  <label style={fieldStyle}><span>Maximum group size</span><input type="number" min={1} max={100} className="input" value={entry.maxGroupSize} onChange={event => updateEntry(index, 'maxGroupSize', event.target.value)} /></label>
                  <button type="button" className="btn-secondary" onClick={() => setPlanForm(current => ({ ...current, entries: current.entries.filter((_, row) => row !== index) }))} disabled={planForm.entries.length === 1}>Remove course row</button>
                </div>
              </fieldset>)}
              <button type="button" className="btn-secondary" onClick={addEntry}>Add course placement</button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn-primary" disabled={busy || !planForm.programId || !planForm.name}>{busy ? 'Saving…' : 'Save future plan version'}</button></div>
          </form>
        )}
      </section>

      <section aria-labelledby="year-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <h2 id="year-heading" style={{ marginTop: 0 }}>Academic years and offering generation</h2>
        <p style={{ color: 'var(--color-text-secondary)' }}>Preview every continuing cohort and new intake before creating a year. Generation runs automatically and can be retried if the transaction fails.</p>
        <form onSubmit={event => { event.preventDefault(); void loadPreview(); }} style={{ display: 'grid', gap: '1rem' }}>
          <div style={gridStyle}>
            <div style={fieldStyle}><span>Academic year name</span><div className="input" aria-live="polite">{yearForm.startYear}/{yearForm.startYear + 1}</div></div>
            <label style={fieldStyle}><span>Starting year</span><input required type="number" min={2000} max={2200} className="input" value={yearForm.startYear} onChange={event => {
              const nextYear = Number(event.target.value);
              setYearForm(current => { const delta = nextYear - current.startYear; return { ...current, startYear: nextYear, startDate: shiftDateYear(current.startDate, delta), endDate: shiftDateYear(current.endDate, delta) }; });
              setTerms(current => current.map(term => ({ ...term, startDate: shiftDateYear(term.startDate, nextYear - yearForm.startYear), endDate: shiftDateYear(term.endDate, nextYear - yearForm.startYear) })));
            }} /></label>
            <div style={fieldStyle}><span>Ending year</span><div className="input" aria-live="polite">{yearForm.startYear + 1}</div></div>
            <label style={fieldStyle}><span>Starts</span><input required type="date" className="input" value={yearForm.startDate} onChange={event => setYearForm(current => ({ ...current, startDate: event.target.value }))} /></label>
            <label style={fieldStyle}><span>Ends</span><input required type="date" className="input" value={yearForm.endDate} onChange={event => setYearForm(current => ({ ...current, endDate: event.target.value }))} /></label>
          </div>
          <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>The date range must start in {yearForm.startYear} and end in {yearForm.startYear + 1}. Each semester must fall inside these dates.</p>
          <label style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}><input type="checkbox" checked={yearForm.isCurrent} onChange={event => setYearForm(current => ({ ...current, isCurrent: event.target.checked }))} /><span>Make this the current academic year</span></label>
          {terms.map((term, index) => <fieldset key={index} style={{ border: '0', borderTop: '1px solid var(--border-subtle)', padding: '0.9rem 0', margin: 0 }}><legend>Semester {term.semesterNumber}</legend><div style={gridStyle}>
            <label style={fieldStyle}><span>Term name</span><input required className="input" value={term.name} onChange={event => setTerms(current => current.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} /></label>
            <label style={fieldStyle}><span>Starts</span><input required type="date" className="input" value={term.startDate} onChange={event => setTerms(current => current.map((row, i) => i === index ? { ...row, startDate: event.target.value } : row))} /></label>
            <label style={fieldStyle}><span>Ends</span><input required type="date" className="input" value={term.endDate} onChange={event => setTerms(current => current.map((row, i) => i === index ? { ...row, endDate: event.target.value } : row))} /></label>
            <button type="button" className="btn-secondary" onClick={() => setTerms(current => current.filter((_, i) => i !== index))} disabled={terms.length === 1}>Remove semester</button>
          </div></fieldset>)}
          {terms.length < 4 && <button type="button" className="btn-secondary" onClick={() => setTerms(current => [...current, { semesterNumber: Math.max(0, ...current.map(term => term.semesterNumber)) + 1, name: `Semester ${Math.max(0, ...current.map(term => term.semesterNumber)) + 1}`, startDate: yearForm.startDate, endDate: yearForm.endDate }])}>Add semester</button>}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button type="submit" className="btn-secondary" disabled={busy}>{busy ? 'Preparing…' : 'Preview generated offerings'}</button></div>
        </form>
        {preview && <div role="region" aria-labelledby="preview-heading" style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
          <h3 id="preview-heading">Generation preview for {yearForm.startYear}</h3>
          <p>{preview.classes} cohort classes · {preview.offerings} course offerings</p>
          {preview.warnings.length > 0 ? <ul role="alert">{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul> : <p role="status">Every active program has a matching curriculum version and configured semester.</p>}
          <ul style={{ paddingLeft: '1.25rem' }}>{preview.rows.map(row => <li key={`${row.programCode}-${row.cohort}`}><strong>{row.programCode}</strong> · {row.cohort} · Year {row.studyYear} · {row.courses} offerings</li>)}</ul>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}><button type="button" className="btn-primary" onClick={() => void createYear()} disabled={busy || preview.warnings.length > 0}>{busy ? 'Creating…' : 'Create year and generate'}</button></div>
        </div>}
      </section>

      <section aria-labelledby="history-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <h2 id="history-heading" style={{ marginTop: 0 }}>Generation history</h2>
        {years.length === 0 ? <p>No academic years yet.</p> : <div style={{ overflowX: 'auto' }}><table className="data-table" style={{ width: '100%', minWidth: '40rem' }}><thead><tr><th>Academic year</th><th>Terms</th><th>Cohort classes</th><th>Generation</th><th>Action</th></tr></thead><tbody>
          {years.map(year => <tr key={year.id}><td data-label="Academic year">{year.name}{year.isCurrent ? ' · Current' : ''}</td><td data-label="Terms">{year.terms.map(term => term.name).join(', ')}</td><td data-label="Cohort classes">{year._count.classes}</td><td data-label="Generation">{year.generation?.status ?? 'Not started'}{year.generation?.errorSummary ? ` · ${year.generation.errorSummary}` : ''}</td><td data-label="Action">{year.generation?.status !== 'COMPLETED' && <button className="btn-secondary" disabled={busy} onClick={() => void retryGeneration(year)}>Retry generation</button>}</td></tr>)}
        </tbody></table></div>}
      </section>
    </main>
  );
}
