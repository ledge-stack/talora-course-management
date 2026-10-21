'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

type ClassOption = { id: string; name: string; academicYearId: string | null; studyYear: number | null; year: number };
type CourseUnit = { id: string; code: string; title: string };
type TermOption = { id: string; name: string; startDate: string; endDate: string; academicYearId: string | null; semesterNumber: number | null; isCurrent: boolean };
type PlannedDefault = { classId: string; courseUnitId: string; semesterNumber: number; minGroupSize: number; maxGroupSize: number };

export default function NewOfferingPage() {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [units, setUnits] = useState<CourseUnit[]>([]);
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [plannedDefaults, setPlannedDefaults] = useState<PlannedDefault[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [institutionDefaultApproval, setInstitutionDefaultApproval] = useState(false);
  const [classId, setClassId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [termId, setTermId] = useState('');
  const [minGroupSize, setMinGroupSize] = useState(5);
  const [maxGroupSize, setMaxGroupSize] = useState(10);
  const [approval, setApproval] = useState<'inherit' | 'automatic' | 'review'>('inherit');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/v1/offerings/options');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load offering options.');
      setClasses(payload.data.classes); setUnits(payload.data.courseUnits); setTerms(payload.data.terms); setPlannedDefaults(payload.data.plannedDefaults); setInstitutionDefaultApproval(payload.data.institutionDefaultRequiresApproval); setIsAdmin(payload.data.isAdmin);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load offering options.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selectedClass = classes.find(item => item.id === classId);
  const selectedUnit = units.find(item => item.id === unitId);
  const validTerms = useMemo(() => terms.filter(term => selectedClass?.academicYearId ? term.academicYearId === selectedClass.academicYearId : isAdmin || term.isCurrent), [terms, selectedClass, isAdmin]);
  const selectedTerm = validTerms.find(item => item.id === termId);
  useEffect(() => {
    if (!validTerms.some(term => term.id === termId)) setTermId('');
  }, [validTerms, termId]);
  const selectedPlanDefault = plannedDefaults.find(item => item.classId === classId && item.courseUnitId === unitId && item.semesterNumber === selectedTerm?.semesterNumber);
  useEffect(() => {
    setMinGroupSize(selectedPlanDefault?.minGroupSize ?? 5);
    setMaxGroupSize(selectedPlanDefault?.maxGroupSize ?? 10);
  }, [classId, unitId, termId, selectedPlanDefault?.minGroupSize, selectedPlanDefault?.maxGroupSize]);
  const requiresEnrollmentApproval = approval === 'inherit' ? institutionDefaultApproval : approval === 'review';

  const createOffering = async (event: FormEvent) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('');
    try {
      const response = await fetch('/api/v1/offerings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitId,
          termId,
          classId,
          minGroupSize,
          maxGroupSize,
          enrollmentRequiresApproval: approval === 'inherit' ? null : approval === 'review',
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not create this offering.');
      const actualApproval = payload.requiresEnrollmentApproval === true;
      const approvalLabel = actualApproval ? 'Representative or administrator approval is required' : 'Student enrollments are accepted automatically';
      setNotice(payload.created === false ? `This course offering already exists for the selected class and term. ${approvalLabel}.` : `Course offering created. ${approvalLabel}. Students can now find and choose it.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create this offering.'); }
    finally { setSaving(false); }
  };

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '52rem' }}>
      <header className="page-header"><h1>Create course offering</h1><p style={{ margin: 0, color: 'var(--color-text-secondary)', maxWidth: '68ch' }}>Pair a course unit with its class and academic term. Students choose individual offerings. Representatives can create offerings only for classes and terms assigned to them.</p></header>
      {error && <div className="ledger-panel" role="alert" style={{ padding: '1rem' }}>{error}{loading === false && <button className="btn-secondary" onClick={() => void load()} style={{ marginLeft: '0.75rem' }}>Reload options</button>}</div>}
      {notice && <div className="ledger-panel" role="status" aria-live="polite" style={{ padding: '1rem' }}>{notice}</div>}
      {loading ? <p role="status" aria-live="polite">Loading classes, course units, and terms…</p> : null}
      {!loading && !error && (classes.length === 0 || units.length === 0 || terms.length === 0) && <section className="ledger-panel" style={{ padding: '1.25rem' }}><h2 style={{ marginTop: 0 }}>More academic setup is needed</h2><p>{classes.length === 0 ? 'No class is assigned to your account.' : units.length === 0 ? 'No course units are available in this institution.' : isAdmin ? 'Add or mark an academic term for your institution before creating an offering.' : 'Ask an institution administrator to add an academic term before creating an offering.'}</p>{isAdmin && <a href="/admin/academic-planning">Open academic planning</a>}</section>}
      {!loading && !error && classes.length > 0 && units.length > 0 && terms.length > 0 && selectedClass && validTerms.length === 0 && <section className="ledger-panel" style={{ padding: '1.25rem' }}><h2 style={{ marginTop: 0 }}>No term for this class year</h2><p>{isAdmin ? 'Create or mark a term for this class’s academic year, then return here to make the offering.' : 'Ask an institution administrator to add a term for this class’s academic year. You can create the offering after it is available.'}</p>{isAdmin && <a href="/admin/academic-planning">Open academic planning</a>}</section>}
      {!loading && classes.length > 0 && units.length > 0 && validTerms.length > 0 && <form onSubmit={event => void createOffering(event)} className="ledger-panel" style={{ padding: '1.25rem', display: 'grid', gap: '1rem' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}><span>Course unit</span><select className="input" required value={unitId} onChange={event => setUnitId(event.target.value)}><option value="">Choose a course unit</option>{units.map(unit => <option key={unit.id} value={unit.id}>{unit.code} — {unit.title}</option>)}</select></label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}><span>Class</span><select className="input" required value={classId} onChange={event => setClassId(event.target.value)}><option value="">Choose a class</option>{classes.map(item => <option key={item.id} value={item.id}>{item.name}{item.studyYear ? ` · Year ${item.studyYear}` : ''}</option>)}</select></label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}><span>Academic term</span><select className="input" required value={termId} onChange={event => setTermId(event.target.value)}><option value="">Choose a term</option>{validTerms.map(term => <option key={term.id} value={term.id}>{term.name} · {new Date(term.startDate).toLocaleDateString()}–{new Date(term.endDate).toLocaleDateString()}</option>)}</select></label>
        <fieldset style={{ border: '1px solid var(--border-subtle)', borderRadius: '0.75rem', padding: '1rem', margin: 0 }}><legend>Group size for this offering</legend><p style={{ color: 'var(--color-text-secondary)', marginTop: 0 }}>{selectedPlanDefault ? `Starting from curriculum defaults of ${selectedPlanDefault.minGroupSize}–${selectedPlanDefault.maxGroupSize} students. You can adjust these for this offering.` : 'No matching curriculum placement was found. These start from the form’s 5–10 student default and can be adjusted for this offering.'}</p><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))', gap: '0.875rem' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}><span>Minimum students</span><input type="number" min={1} max={200} required className="input" value={minGroupSize} onChange={event => setMinGroupSize(Number(event.target.value))} /></label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}><span>Maximum students</span><input type="number" min={minGroupSize} max={200} required className="input" value={maxGroupSize} onChange={event => setMaxGroupSize(Number(event.target.value))} /></label>
        </div></fieldset>
        <fieldset style={{ border: '1px solid var(--border-subtle)', borderRadius: '0.75rem', padding: '1rem', margin: 0 }}><legend>Enrollment rule</legend><div style={{ display: 'grid', gap: '0.75rem' }}>
          <label style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}><input type="radio" name="approval" checked={approval === 'inherit'} onChange={() => setApproval('inherit')} /><span>Use institution default: {institutionDefaultApproval ? 'representative or administrator approval' : 'automatic acceptance'}</span></label>
          <label style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}><input type="radio" name="approval" checked={approval === 'automatic'} onChange={() => setApproval('automatic')} /><span>Accept student enrollments automatically</span></label>
          <label style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-start' }}><input type="radio" name="approval" checked={approval === 'review'} onChange={() => setApproval('review')} /><span>Require representative or administrator approval</span></label>
          <p style={{ margin: 0 }} role="status" aria-live="polite">{requiresEnrollmentApproval ? 'Students will request enrollment and wait for approval.' : 'Student enrollments will be accepted automatically.'}</p>
        </div></fieldset>
        {selectedUnit && selectedClass && selectedTerm && <section aria-label="Offering summary" style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}><h2 style={{ marginTop: 0 }}>Review offering</h2><p style={{ margin: 0 }}>{selectedUnit.code} — {selectedUnit.title}<br />{selectedClass.name} · {selectedTerm.name}<br />Groups of {minGroupSize}–{maxGroupSize} students · {requiresEnrollmentApproval ? 'approval required' : 'automatic acceptance'}</p></section>}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn-primary" disabled={saving || !unitId || !classId || !termId || maxGroupSize < minGroupSize}>{saving ? 'Creating…' : 'Create offering'}</button></div>
      </form>}
    </main>
  );
}
