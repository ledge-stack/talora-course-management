'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

type Suggestion = {
  id: string;
  action: string;
  studyYear: number;
  semesterNumber: number;
  reason: string;
  status: string;
  createdAt: string;
  decisionReason: string | null;
  program: { code: string; name: string };
  class: { name: string };
  courseUnit: { code: string; title: string } | null;
  suggestedBy: { fullName: string };
};
type ClassOption = {
  id: string;
  name: string;
  studyYear: number | null;
  programCode: string;
  durationYears: number;
  placements: Array<{ courseUnitId: string; studyYear: number; semesterNumber: number; courseUnit: UnitOption }>;
};
type UnitOption = { id: string; code: string; title: string };

const controlStyle = { minHeight: '44px', fontSize: '1rem' };
const inputStyle = { display: 'flex', flexDirection: 'column' as const, gap: '0.375rem' };
const gridStyle = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: '0.875rem' };

export default function CurriculumSuggestionsPage() {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [courseUnits, setCourseUnits] = useState<UnitOption[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [decisionReasons, setDecisionReasons] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [form, setForm] = useState({ classId: '', action: 'ADD', courseUnitId: '', studyYear: 1, semesterNumber: 1, reason: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/v1/curriculum-suggestions');
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not load curriculum suggestions.');
      setSuggestions(payload.data);
      setClasses(payload.classes ?? []);
      setCourseUnits(payload.courseUnits ?? []);
      setIsAdmin(payload.isAdmin === true);
      setForm(current => ({
        ...current,
        classId: current.classId || payload.classes?.[0]?.id || '',
        studyYear: current.classId ? current.studyYear : (payload.classes?.[0]?.studyYear ?? current.studyYear),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load curriculum suggestions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedClass = classes.find(item => item.id === form.classId);
  const classPlacements = selectedClass?.placements.filter(item => item.studyYear === selectedClass.studyYear) ?? [];
  const selectableUnits =
    form.action === 'ADD'
      ? courseUnits.filter(unit => !classPlacements.some(entry => entry.courseUnitId === unit.id && entry.semesterNumber === form.semesterNumber))
      : Array.from(new Map(classPlacements.map(entry => [entry.courseUnitId, entry.courseUnit])).values());
  const selectedPlacement = classPlacements.find(item => item.courseUnitId === form.courseUnitId);
  const semesterOptions =
    form.action === 'REMOVE' && form.courseUnitId
      ? classPlacements.filter(item => item.courseUnitId === form.courseUnitId).map(item => item.semesterNumber)
      : form.action === 'MOVE' && selectedPlacement
        ? [1, 2, 3, 4].filter(number => number !== selectedPlacement.semesterNumber)
        : [1, 2, 3, 4];
  const visibleSuggestions = suggestions.filter(item => statusFilter === 'ALL' || item.status === statusFilter);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/v1/curriculum-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not send the suggestion. Your draft is preserved.');
      setForm(current => ({ ...current, reason: '' }));
      setNotice('Suggestion sent to the institution administrator for review.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send the suggestion. Your draft is preserved.');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (suggestion: Suggestion, decision: 'ACCEPT' | 'REJECT') => {
    const reason = (decisionReasons[suggestion.id] || '').trim();
    if (reason.length < 3) {
      setError('Add a short decision note before accepting or rejecting.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/v1/curriculum-suggestions/${suggestion.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reason }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Could not save the decision. Your note is preserved.');
      setNotice(
        decision === 'ACCEPT'
          ? 'Suggestion accepted. A future-effective curriculum version was created.'
          : 'Suggestion rejected and recorded.',
      );
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the decision. Your note is preserved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '72rem' }}>
      <header className="page-header">
        <h1>Curriculum suggestions</h1>
        <p style={{ margin: 0, color: 'var(--color-text-secondary)', maxWidth: '68ch' }}>
          {isAdmin
            ? 'Review class representative proposals. Accepting one creates a new plan version for future academic years only.'
            : 'Suggest a change to your assigned class curriculum. Administrators review each proposal; current and past offerings stay as they are.'}
        </p>
      </header>

      {error && (
        <div role="alert" className="ledger-panel" style={{ padding: '1rem', borderColor: 'var(--color-danger)' }}>
          {error}
        </div>
      )}
      {notice && (
        <div role="status" aria-live="polite" className="ledger-panel" style={{ padding: '1rem' }}>
          {notice}
        </div>
      )}
      {loading ? (
        <p role="status" aria-live="polite">
          Loading suggestions…
        </p>
      ) : null}

      {!isAdmin && !loading && (
        <section aria-labelledby="suggestion-form-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
          <h2 id="suggestion-form-heading" style={{ marginTop: 0 }}>
            Send a curriculum change
          </h2>
          {classes.length === 0 ? (
            <p>No assigned class with a curriculum plan is available for suggestions.</p>
          ) : (
            <form onSubmit={event => void submit(event)} style={{ display: 'grid', gap: '1rem' }}>
              <div style={gridStyle}>
                <label style={inputStyle}>
                  <span>Assigned class</span>
                  <select
                    className="input"
                    style={controlStyle}
                    required
                    value={form.classId}
                    onChange={event => {
                      const item = classes.find(candidate => candidate.id === event.target.value);
                      setForm(current => ({
                        ...current,
                        classId: event.target.value,
                        studyYear: item?.studyYear ?? current.studyYear,
                        courseUnitId: '',
                      }));
                    }}
                  >
                    {classes.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={inputStyle}>
                  <span>Change</span>
                  <select
                    className="input"
                    style={controlStyle}
                    value={form.action}
                    onChange={event => {
                      const action = event.target.value;
                      const placement = classPlacements.find(item => item.courseUnitId === form.courseUnitId);
                      const semesterNumber =
                        action === 'REMOVE' && placement
                          ? placement.semesterNumber
                          : action === 'MOVE' && placement
                            ? [1, 2, 3, 4].find(number => number !== placement.semesterNumber) ?? 1
                            : form.semesterNumber;
                      setForm(current => ({ ...current, action, courseUnitId: '', semesterNumber }));
                    }}
                  >
                    <option value="ADD">Add a course</option>
                    <option value="REMOVE">Remove a course</option>
                    <option value="MOVE">Move a course to another semester</option>
                  </select>
                </label>
                <label style={inputStyle}>
                  <span>{form.action === 'ADD' ? 'Course unit to add' : 'Course unit in the current plan'}</span>
                  <select
                    className="input"
                    style={controlStyle}
                    required
                    value={form.courseUnitId}
                    onChange={event => {
                      const courseUnitId = event.target.value;
                      const placement = classPlacements.find(item => item.courseUnitId === courseUnitId);
                      const semesterNumber =
                        form.action === 'REMOVE' && placement
                          ? placement.semesterNumber
                          : form.action === 'MOVE' && placement
                            ? [1, 2, 3, 4].find(number => number !== placement.semesterNumber) ?? 1
                            : form.semesterNumber;
                      setForm(current => ({ ...current, courseUnitId, semesterNumber }));
                    }}
                  >
                    <option value="">Choose a course</option>
                    {selectableUnits.map(unit => (
                      <option key={unit.id} value={unit.id}>
                        {unit.code} — {unit.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div style={inputStyle}>
                  <span>Study year</span>
                  <div className="input" aria-live="polite" style={controlStyle}>
                    {selectedClass?.studyYear ? `Year ${selectedClass.studyYear}` : 'Class year unavailable'}
                  </div>
                </div>
                <label style={inputStyle}>
                  <span>{form.action === 'MOVE' ? 'Move to semester' : 'Semester'}</span>
                  <select
                    className="input"
                    style={controlStyle}
                    value={form.semesterNumber}
                    onChange={event =>
                      setForm(current => ({
                        ...current,
                        semesterNumber: Number(event.target.value),
                        ...(current.action === 'ADD' ? { courseUnitId: '' } : {}),
                      }))
                    }
                  >
                    {semesterOptions.map(number => (
                      <option key={number} value={number}>
                        {form.action === 'MOVE' ? `Move to semester ${number}` : `Semester ${number}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {form.action !== 'ADD' && form.courseUnitId && (
                <p style={{ color: 'var(--color-text-secondary)' }}>
                  {form.action === 'MOVE'
                    ? `Currently placed in semester ${classPlacements.find(item => item.courseUnitId === form.courseUnitId)?.semesterNumber ?? '—'}; choose the destination above.`
                    : `Currently placed in semester ${classPlacements.find(item => item.courseUnitId === form.courseUnitId)?.semesterNumber ?? '—'}.`}
                </p>
              )}
              <label style={inputStyle}>
                <span>Reason for the change</span>
                <textarea
                  required
                  minLength={10}
                  maxLength={1000}
                  rows={3}
                  className="input"
                  style={{ ...controlStyle, minHeight: '5.5rem' }}
                  value={form.reason}
                  onChange={event => setForm(current => ({ ...current, reason: event.target.value }))}
                />
                <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                  Explain the effect on students or course planning in at least 10 characters.
                </span>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ minHeight: '44px' }}
                  disabled={busy || !form.classId || !form.courseUnitId || !selectedClass?.studyYear}
                >
                  {busy ? 'Sending…' : 'Send suggestion'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section aria-labelledby="suggestion-list-heading" className="ledger-panel" style={{ padding: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <h2 id="suggestion-list-heading" style={{ marginTop: 0 }}>
            {isAdmin ? 'Suggestions for this institution' : 'Your class suggestions'}
          </h2>
          {isAdmin && (
            <label style={{ ...inputStyle, minWidth: '12rem' }}>
              <span>Review status</span>
              <select
                className="input"
                style={controlStyle}
                value={statusFilter}
                onChange={event => setStatusFilter(event.target.value)}
              >
                <option value="PENDING">Pending review</option>
                <option value="ACCEPTED">Accepted</option>
                <option value="REJECTED">Rejected</option>
                <option value="ALL">All suggestions</option>
              </select>
            </label>
          )}
        </div>
        {visibleSuggestions.length === 0 ? (
          <p>
            {suggestions.length === 0
              ? isAdmin
                ? 'No suggestions have been submitted by class representatives.'
                : 'No suggestions yet. Use the form above to propose a curriculum change.'
              : 'No suggestions match this status.'}
          </p>
        ) : (
          <div style={{ display: 'grid', gap: '1rem' }}>
            {visibleSuggestions.map(suggestion => (
              <article key={suggestion.id} style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '1rem' }}>
                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>
                    {suggestion.action} ·{' '}
                    {suggestion.courseUnit ? `${suggestion.courseUnit.code} — ${suggestion.courseUnit.title}` : 'Course unit'} ·
                    Year {suggestion.studyYear}, semester {suggestion.semesterNumber}
                  </h3>
                  <span>{suggestion.status}</span>
                </div>
                <p style={{ marginBottom: '0.25rem', color: 'var(--color-text-secondary)' }}>
                  {suggestion.program.code} · {suggestion.class.name} · Sent by {suggestion.suggestedBy.fullName} on{' '}
                  {new Date(suggestion.createdAt).toLocaleDateString()}
                </p>
                <p>{suggestion.reason}</p>
                {suggestion.decisionReason && (
                  <p>
                    <strong>Decision note:</strong> {suggestion.decisionReason}
                  </p>
                )}
                {isAdmin && suggestion.status === 'PENDING' && (
                  <div style={{ display: 'grid', gap: '0.75rem' }}>
                    <label style={inputStyle}>
                      <span>Decision note (required)</span>
                      <textarea
                        className="input"
                        rows={2}
                        maxLength={500}
                        style={controlStyle}
                        value={decisionReasons[suggestion.id] || ''}
                        onChange={event =>
                          setDecisionReasons(current => ({ ...current, [suggestion.id]: event.target.value }))
                        }
                      />
                      <span style={{ color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
                        At least 3 characters; the note is saved with the decision.
                      </span>
                    </label>
                    <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ minHeight: '44px' }}
                        disabled={busy}
                        onClick={() => void decide(suggestion, 'REJECT')}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ minHeight: '44px' }}
                        disabled={busy}
                        onClick={() => void decide(suggestion, 'ACCEPT')}
                      >
                        Accept for future years
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
