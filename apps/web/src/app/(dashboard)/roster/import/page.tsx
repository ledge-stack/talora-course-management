'use client';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { readImportResult, type ImportResult } from '@/lib/roster-import-response';
import { buildRosterImportIssueReportCsv, buildRosterImportIssueReportFilename } from '@/lib/roster-import-report';

type Offering = { id: string; unit?: { code?: string; title?: string }; class?: { name?: string }; term?: { name?: string } };

export default function RosterImportWizard() {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  
  // Selections
  const [importType, setImportType] = useState<'CLASS_ROSTER' | 'COURSE_ENROLLMENT' | null>(null);
  const [offeringId, setOfferingId] = useState<string>('');
  const [offerings, setOfferings] = useState<Offering[]>([]);
  const [offeringsStatus, setOfferingsStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [offeringsAttempt, setOfferingsAttempt] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [allowExternalAI, setAllowExternalAI] = useState(false);

  // Preview Data
  const [isParsing, setIsParsing] = useState(false);
  const [previewData, setPreviewData] = useState<any>(null);
  
  // Mapping State
  const [mapping, setMapping] = useState<Record<string, string>>({});

  // Execute State
  const [isExecuting, setIsExecuting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [commitUncertain, setCommitUncertain] = useState(false);
  const [results, setResults] = useState<ImportResult | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setOfferingsStatus('loading');
    fetch('/api/v1/offerings', { signal: controller.signal })
      .then(res => { if (!res.ok) throw new Error('Unable to load offerings'); return res.json(); })
      .then(data => {
        if (!Array.isArray(data.data)) throw new Error('Invalid offerings response');
        setOfferings(data.data);
        setOfferingsStatus('ready');
      })
      .catch(() => { if (!controller.signal.aborted) setOfferingsStatus('error'); });
    return () => controller.abort();
  }, [offeringsAttempt]);

  const selectedOffering = offerings.find(offering => offering.id === offeringId);
  const offeringLabel = (offering: Offering) => [offering.unit?.code, offering.unit?.title, offering.class?.name, offering.term?.name].filter(Boolean).join(' · ') || offering.id;
  const stepLabels = ['Upload', 'Map columns', 'Review', 'Simulate', 'Complete'];
  const fieldLabels: Record<string, string> = {
    fullName: 'Full name',
    studentNumber: 'Student number',
    email: 'Email',
    registrationNumber: 'Registration number',
    groupName: 'Group name',
  };
  const mappedColumnSummary = Array.isArray(previewData?.columns)
    ? (previewData.columns as string[])
        .map((columnName, index) => ({
          columnName,
          fieldKey: mapping[index.toString()] || '',
        }))
        .filter(item => Boolean(item.fieldKey))
    : [];

  const resetWizardProgress = () => {
    setPreviewData(null);
    setMapping({});
    setResults(null);
    setImportError(null);
    setCommitUncertain(false);
  };

  const handleUpload = async () => {
    if (!file || !importType || !offeringId) {
      toast.error('Please complete all fields in Step 1');
      return;
    }

    setIsParsing(true);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('offeringId', offeringId);
    formData.append('allowExternalAI', String(allowExternalAI));
    
    try {
      const res = await fetch('/api/v1/roster-import/preview', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || 'Failed to parse file');
      
      setPreviewData(data.data);
      if (data.data.suggestedMapping) {
        setMapping(data.data.suggestedMapping);
      }
      
      // If section-based and AI worked, skip straight to review
      if (data.data.structureType === 'SECTION_BASED' && data.data.extractedSample) {
        setStep(3);
      } else {
        setStep(2); // Normal mapping step
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setIsParsing(false);
    }
  };

  const executeImport = async (dryRun: boolean) => {
    if (isExecuting || (!dryRun && commitUncertain)) return;
    setIsExecuting(true);
    setImportError(null);
    const formData = new FormData();
    formData.append('file', file!);
    formData.append('offeringId', offeringId);
    formData.append('allowExternalAI', String(allowExternalAI));
    formData.append('importType', importType!);
    formData.append('structureType', previewData.structureType);
    if (previewData.structureType === 'FLAT') formData.append('mapping', JSON.stringify(mapping));
    formData.append('dryRun', String(dryRun));
    try {
      const response = await fetch('/api/v1/roster-import/execute', { method: 'POST', body: formData });
      const data = await readImportResult(response);
      setResults(data);
      setStep(dryRun ? 4 : 5);
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : 'The server could not complete the import.');
      if (!dryRun) setCommitUncertain(true);
    } finally {
      setIsExecuting(false);
    }
  };
  const handleExecute = () => void executeImport(true);
  const handleApplyChanges = () => void executeImport(false);
  const hasDownloadableIssues = Boolean(results?.details.some(item => item.error?.trim() || item.warning?.trim()));
  const downloadIssueReport = (phase: 'simulation' | 'final') => {
    if (!results) return;
    const csv = buildRosterImportIssueReportCsv(results.details);
    if (!csv) return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildRosterImportIssueReportFilename(phase, selectedOffering?.unit?.code);
    document.body.appendChild(link);
    link.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(link);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '900px', margin: '0 auto' }}>
      {/* Header */}
      <header className="page-header">
        <div>
          <Link href="/roster" style={{ color: 'var(--color-primary)', fontSize: '0.875rem', display: 'inline-block', marginBottom: '1rem', textDecoration: 'none' }}>
            ← Back to roster
          </Link>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>Bulk import</div>
          <h1>Import wizard</h1>
          <p style={{ color: 'var(--color-text-secondary)', margin: 0, fontSize: '0.875rem' }}>
            Import your class lists. Handles retakers, partial data, and unstructured groupings automatically.
          </p>
        </div>
      </header>

      {/* Stepper UI */}
      <nav className="ledger-panel" aria-label="Import progress" style={{ padding: '1.25rem 1.5rem' }}>
        <strong>Step {step} of 5: {stepLabels[step - 1]}</strong>
        <details style={{ marginTop: '0.5rem' }}>
          <summary style={{ cursor: 'pointer', color: 'var(--color-text-secondary)' }}>All import steps</summary>
          <ol style={{ paddingLeft: '1.5rem', marginTop: '0.75rem' }}>
            {stepLabels.map((label, index) => <li key={label} aria-current={step === index + 1 ? 'step' : undefined}>{label}</li>)}
          </ol>
        </details>
      </nav>

      {/* STEP 1: UPLOAD */}
      {step === 1 && (
        <div className="ledger-panel" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          
          <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            <legend className="eyebrow" style={{ marginBottom: '1rem' }}>1. What are you importing?</legend>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))', gap: '1rem' }}>
              <label style={{ border: `2px solid ${importType === 'CLASS_ROSTER' ? 'var(--color-primary)' : 'var(--border-subtle)'}`, padding: '1.5rem', borderRadius: '12px', cursor: 'pointer', background: importType === 'CLASS_ROSTER' ? 'var(--color-primary-transparent)' : 'var(--color-bg-surface)' }}>
                <input type="radio" name="importType" value="CLASS_ROSTER" checked={importType === 'CLASS_ROSTER'} onChange={() => { resetWizardProgress(); setImportType('CLASS_ROSTER'); }} />
                <span style={{ display: 'block', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--color-text-primary)', fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>🏫 Class roster</span>
                <span style={{ display: 'block', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>The definitive list of students in this cohort. Creates accounts and adds them to the class record. Retakers will be flagged as errors.</span>
              </label>
              <label style={{ border: `2px solid ${importType === 'COURSE_ENROLLMENT' ? 'var(--color-primary)' : 'var(--border-subtle)'}`, padding: '1.5rem', borderRadius: '12px', cursor: 'pointer', background: importType === 'COURSE_ENROLLMENT' ? 'var(--color-primary-transparent)' : 'var(--color-bg-surface)' }}>
                <input type="radio" name="importType" value="COURSE_ENROLLMENT" checked={importType === 'COURSE_ENROLLMENT'} onChange={() => { resetWizardProgress(); setImportType('COURSE_ENROLLMENT'); }} />
                <span style={{ display: 'block', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--color-text-primary)', fontFamily: 'var(--font-display)', fontStyle: 'italic' }}>📝 Course enrollment list</span>
                <span style={{ display: 'block', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>Registrar list for a specific course. Allows and flags retakers correctly. Only affects enrollment, not the core cohort record.</span>
              </label>
            </div>
          </fieldset>

          <div>
             <label htmlFor="import-offering" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.875rem' }}>Course offering</label>
              <select 
                id="import-offering"
                disabled={offeringsStatus !== 'ready'}
                value={offeringId} 
                onChange={e => { resetWizardProgress(); setOfferingId(e.target.value); }}
                className="select"
                style={{ width: '100%' }}
              >
                <option value="">{offeringsStatus === 'loading' ? 'Loading offerings…' : 'Select a course offering'}</option>
                {offerings.map(o => (
                  <option key={o.id} value={o.id}>
                    {offeringLabel(o) || o.id}
                  </option>
                ))}
              </select>
              {offeringsStatus === 'ready' && offerings.length === 0 && <p role="status">No course offerings are available to your account.</p>}
              {offeringsStatus === 'error' && <p role="alert">Could not load course offerings. <button type="button" className="btn-inline" onClick={() => setOfferingsAttempt(value => value + 1)}>Try again</button></p>}
          </div>

          <div>
            <label htmlFor="import-file" style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.875rem' }}>Spreadsheet file (.xlsx or .csv)</label>
            <input 
              id="import-file"
              type="file" 
              accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
              onChange={(e) => {
                resetWizardProgress();
                setFile(e.target.files?.[0] ?? null);
              }}
              style={{ display: 'block', width: '100%', padding: '1rem', border: '2px dashed var(--border-strong)', borderRadius: '8px', background: 'var(--color-bg-surface)', color: 'var(--color-text-secondary)' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '1rem', marginTop: '1rem' }}>
            <label style={{ marginRight: 'auto', fontSize: '0.8rem' }}>
              <input type="checkbox" checked={allowExternalAI} onChange={e => setAllowExternalAI(e.target.checked)} />
              {' '}Allow sending roster rows to the external AI parser if this file uses section headings. This may include student names and identifiers.
            </label>
            <button className="btn-primary" disabled={!file || !importType || !offeringId || offeringsStatus !== 'ready' || isParsing} onClick={handleUpload}>
              {isParsing ? 'Analyzing structure…' : 'Next step →'}
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: MAPPING (Only for FLAT structures) */}
      {step === 2 && previewData?.structureType === 'FLAT' && (
        <div className="ledger-panel" style={{ padding: '2rem' }}>
          <div className="eyebrow" style={{ marginBottom: '0.5rem' }}>Step 2</div>
          <h3 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--color-text-primary)' }}>Map columns</h3>
          <p style={{ color: 'var(--color-text-secondary)', marginBottom: '2rem', fontSize: '0.875rem' }}>
            We've auto-detected some columns based on your headers. Verify and map the rest.
          </p>

          <div style={{ overflowX: 'auto', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
              <thead style={{ background: 'var(--color-bg-surface)' }}>
                <tr>
                  {previewData.columns.map((col: string, i: number) => (
                    <th key={i} style={{ padding: '1rem', borderBottom: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }}>
                      <div style={{ fontWeight: 600, color: 'var(--color-text-primary)', marginBottom: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{col}</div>
                      <select
                        aria-label={`Map column ${col}`}
                        value={mapping[i.toString()] || ''}
                        onChange={(e) => setMapping(prev => ({ ...prev, [i.toString()]: e.target.value }))}
                        className="select"
                        style={{ width: '100%', fontSize: '0.8rem', padding: '0.5rem' }}
                      >
                        <option value="">— Ignore —</option>
                        <option value="fullName">Full name (req)</option>
                        <option value="studentNumber">Student number (req)</option>
                        <option value="email">Email</option>
                        <option value="registrationNumber">Registration number</option>
                        <option value="groupName">Group name</option>
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {previewData.sampleRows.map((row: string[], rIdx: number) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="reg-number" style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-subtle)', borderRight: '1px solid var(--border-subtle)' }}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2rem' }}>
            <button className="btn-secondary" onClick={() => setStep(1)}>← Back</button>
            <button className="btn-primary" onClick={() => setStep(3)}>Proceed to review →</button>
          </div>
        </div>
      )}

      {/* STEP 3: REVIEW */}
      {step === 3 && (
        <div className="ledger-panel" style={{ padding: '2rem' }}>
          <div className="eyebrow" style={{ marginBottom: '0.5rem' }}>Step 3</div>
          <h3 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--color-text-primary)' }}>Review extracted data</h3>
          {selectedOffering && <p>Importing to <strong>{offeringLabel(selectedOffering)}</strong> · {importType === 'CLASS_ROSTER' ? 'Class roster' : 'Course enrollment list'}</p>}
          
          {previewData.structureType === 'SECTION_BASED' && (
             <div style={{ background: 'var(--color-primary-transparent)', color: 'var(--color-primary)', padding: '1rem', borderRadius: '8px', marginBottom: '2rem', fontSize: '0.875rem', display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
               <span style={{ fontSize: '1.5rem' }}>✨</span>
               <div>
                 <strong>AI structure detection applied</strong><br/>
                 We detected that your spreadsheet used section headers for groups rather than columns, and restructured it automatically.
               </div>
             </div>
          )}

          {previewData?.structureType === 'FLAT' && (
            <div style={{ background: 'var(--color-bg-surface)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)', marginBottom: '1.25rem' }}>
              <div className="eyebrow" style={{ marginBottom: '0.5rem' }}>Mapped columns</div>
              {mappedColumnSummary.length === 0 ? (
                <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-danger)' }}>
                  No columns are mapped yet. Go back to map at least Full name and Student number.
                </p>
              ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {mappedColumnSummary.map(item => (
                    <li key={`${item.columnName}-${item.fieldKey}`} className="badge badge-subtle" style={{ fontSize: '0.8125rem' }}>
                      {item.columnName} → {fieldLabels[item.fieldKey] || item.fieldKey}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div style={{ background: 'var(--color-bg-surface)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-subtle)', marginBottom: '2rem', color: 'var(--color-text-secondary)', fontSize: '0.875rem' }}>
             Run a simulation to review the proposed changes before applying them.
          </div>

          {importError && <p role="alert">Could not simulate the import: {importError} Your file and mapping are still available; try again.</p>}
          {isExecuting ? <p role="status">Simulating import…</p> : (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '2rem', gap: '1rem', flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => { setImportError(null); setStep(previewData.structureType === 'SECTION_BASED' ? 1 : 2); }}>← Back</button>
              <button className="btn-primary" onClick={handleExecute}>Simulate import</button>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: SIMULATION RESULTS */}
      {step === 4 && results && (
        <div className="ledger-panel" style={{ padding: '3rem', textAlign: 'center' }}>
          <div className="eyebrow" style={{ marginBottom: '0.5rem' }}>Step 4</div>
          <h3 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--color-text-primary)' }}>Simulation complete</h3>
          {selectedOffering && <p>Importing to <strong>{offeringLabel(selectedOffering)}</strong> · {importType === 'CLASS_ROSTER' ? 'Class roster' : 'Course enrollment list'}</p>}
          <p style={{ color: 'var(--color-text-secondary)', marginBottom: '2rem' }}>{commitUncertain ? 'These are the simulation results; the final import outcome could not be confirmed.' : 'Review the proposed changes below — nothing has been written to the database yet.'}</p>
          
          <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginBottom: '2rem', flexWrap: 'wrap' }}>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px', borderColor: 'var(--color-success)' }}>
              <div className="kpi-value" style={{ color: 'var(--color-success)' }}>{results.enrolled}</div>
              <div className="kpi-label">Will enroll</div>
            </div>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px', borderColor: 'var(--color-info)' }}>
              <div className="kpi-value" style={{ color: 'var(--color-info)' }}>{results.updated}</div>
              <div className="kpi-label">Groups will update</div>
            </div>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px' }}>
              <div className="kpi-value" style={{ color: 'var(--color-text-muted)' }}>{results.unchanged}</div>
              <div className="kpi-label">Unchanged</div>
            </div>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px', borderColor: results.errors > 0 ? 'var(--color-danger)' : undefined }}>
              <div className="kpi-value" style={{ color: 'var(--color-danger)' }}>{results.errors}</div>
              <div className="kpi-label">Errors</div>
            </div>
          </div>

          {results.details.length > 0 && (
            <div style={{ textAlign: 'left', marginTop: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                <div className="eyebrow" style={{ margin: 0 }}>Simulation log</div>
                {hasDownloadableIssues && (
                  <button type="button" className="btn-secondary" onClick={() => downloadIssueReport('simulation')}>
                    Download issue report (CSV)
                  </button>
                )}
              </div>
              {hasDownloadableIssues && (
                <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 0, marginBottom: '0.75rem' }}>
                  Generated locally in your browser with row identifiers and messages only. Nothing is sent to a third party.
                </p>
              )}
              <div style={{ maxHeight: '300px', overflowY: 'auto', background: 'var(--color-bg-surface)', borderRadius: '8px', padding: '1rem', border: '1px solid var(--border-subtle)', fontSize: '0.875rem' }}>
                {results.details.map((d, i) => (
                  <div key={i} style={{ padding: '0.5rem 0', borderBottom: '1px solid var(--border-subtle)', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                    <span style={{ color: d.error ? 'var(--color-danger)' : 'var(--color-warning)' }}>{d.error ? 'Error' : 'Warning'}</span>
                    {d.rowNumber ? <span className="reg-number">Row {d.rowNumber}</span> : null}
                    <span className="reg-number">{String(d.row.fullName || d.row.studentNumber || 'Unknown row')}</span>
                    <span style={{ color: 'var(--color-text-primary)' }}>{d.error || d.warning}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {importError && <div role="alert" style={{ textAlign: 'left', marginTop: '1rem' }}>
            <p>Could not confirm the import: {importError}</p>
            <p>Some rows may have been applied. Check the roster before starting another import.</p>
            <Link href="/roster" style={{ textDecoration: 'underline', textUnderlineOffset: '0.2em' }}>Review roster</Link>
          </div>}
          {isExecuting ? <p role="status">Applying changes…</p> : !commitUncertain && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '3rem', gap: '1rem', flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => { setImportError(null); setStep(3); }}>← Discard and go back</button>
              <button className="btn-primary" onClick={handleApplyChanges} disabled={commitUncertain}>Confirm and apply changes</button>
            </div>
          )}
        </div>
      )}

      {/* STEP 5: FINAL RESULTS */}
      {step === 5 && results && (
        <div className="ledger-panel" style={{ padding: '3rem', textAlign: 'center' }}>
          <h3 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontSize: '1.5rem', fontWeight: 700, marginBottom: '1rem', color: 'var(--color-text-primary)' }}>{results.errors > 0 ? 'Import completed with errors' : 'Import complete'}</h3>
          <p style={{ color: 'var(--color-text-secondary)', marginBottom: '2rem' }}>{results.errors > 0 ? 'Some rows could not be processed. Review the details and check the roster before another import.' : 'The server confirmed the import results.'}</p>
          
          <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginBottom: '2rem' }}>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px' }}>
              <div className="kpi-value" style={{ color: 'var(--color-success)' }}>{results.enrolled}</div>
              <div className="kpi-label">Enrolled</div>
            </div>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px' }}>
              <div className="kpi-value" style={{ color: 'var(--color-info)' }}>{results.updated}</div>
              <div className="kpi-label">Groups updated</div>
            </div>
            <div className="ledger-panel kpi-card" style={{ minWidth: '120px' }}>
              <div className="kpi-value" style={{ color: 'var(--color-danger)' }}>{results.errors}</div>
              <div className="kpi-label">Errors</div>
            </div>
          </div>

          {results.details.length > 0 && (
            <div style={{ textAlign: 'left', marginTop: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                <h4 style={{ margin: 0 }}>Import details</h4>
                {hasDownloadableIssues && (
                  <button type="button" className="btn-secondary" onClick={() => downloadIssueReport('final')}>
                    Download issue report (CSV)
                  </button>
                )}
              </div>
              {hasDownloadableIssues && (
                <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: 0, marginBottom: '0.75rem' }}>
                  Generated locally in your browser with row identifiers and messages only. Nothing is sent to a third party.
                </p>
              )}
              <div style={{ maxHeight: '300px', overflowY: 'auto', background: 'var(--color-bg-surface)', borderRadius: '8px', padding: '1rem', border: '1px solid var(--border-subtle)', fontSize: '0.875rem' }}>
                {results.details.map((detail, index) => (
                  <div key={index} style={{ padding: '0.5rem 0', borderBottom: '1px solid var(--border-subtle)', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                    <span style={{ color: detail.error ? 'var(--color-danger)' : 'var(--color-warning)' }}>{detail.error ? 'Error' : 'Warning'}</span>
                    {detail.rowNumber ? <span className="reg-number">Row {detail.rowNumber}</span> : null}
                    <span className="reg-number">{String(detail.row.fullName || detail.row.studentNumber || 'Unknown row')}</span>
                    <span style={{ color: 'var(--color-text-primary)' }}>{detail.error || detail.warning}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: '3rem' }}>
            <Link href="/roster" className="btn-primary" style={{ textDecoration: 'none' }}>
              Return to roster
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
