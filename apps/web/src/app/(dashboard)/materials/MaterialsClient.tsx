'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';
import {
  MATERIAL_FILE_ACCEPT,
  MATERIAL_FILE_TYPES,
  resolveMaterialFileType,
  type MaterialFileExtension,
} from '@/lib/material-validation';

type Category = 'NOTE' | 'PAST_PAPER' | 'SLIDES' | 'BOOK_LINK';
type Material = {
  id: string;
  title: string;
  description: string;
  category: Category;
  paperYear: number | null;
  sizeBytes: number | null;
  fileExtension?: MaterialFileExtension | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  source: 'LINK' | 'R2';
  uploaderId: string;
  uploader: { fullName: string };
  createdAt: string;
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const categories: { key: Category; label: string }[] = [
  { key: 'NOTE', label: 'Notes' },
  { key: 'PAST_PAPER', label: 'Past papers' },
  { key: 'SLIDES', label: 'Lecture slides' },
  { key: 'BOOK_LINK', label: 'Book links' },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ExternalArrowIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17 17 7" />
      <path d="M7 7h10v10" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

function LinkBadgeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export default function MaterialsClient({ offeringId, canManage }: { offeringId: string; canManage: boolean }) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | 'ALL'>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [newCategory, setNewCategory] = useState<Category>('NOTE');
  const [paperYear, setPaperYear] = useState('');
  const [source, setSource] = useState<'LINK' | 'R2'>('LINK');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pendingRemove, setPendingRemove] = useState<Material | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/materials?offeringId=${encodeURIComponent(offeringId)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load materials');
      setMaterials(data.data);
      setStorageReady(Boolean(data.storageReady));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load materials');
    } finally {
      setLoading(false);
    }
  }, [offeringId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filtered = useMemo(
    () =>
      materials.filter(
        m =>
          m.status === 'APPROVED' &&
          (category === 'ALL' || m.category === category) &&
          `${m.title} ${m.description} ${m.paperYear ?? ''} ${m.fileExtension ?? ''}`
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase()),
      ),
    [materials, category, search],
  );

  const pending = materials.filter(m => m.status === 'PENDING');
  const selectedFileSpec = useMemo(
    () => (file ? resolveMaterialFileType({ fileName: file.name, mimeType: file.type }) : null),
    [file],
  );

  function handleFileChange(nextFile: File | null) {
    setFile(nextFile);
    setFileError('');
    setError('');
    if (!nextFile) return;
    const spec = resolveMaterialFileType({ fileName: nextFile.name, mimeType: nextFile.type });
    if (!spec || nextFile.size < spec.minSizeBytes || nextFile.size > MAX_UPLOAD_BYTES) {
      setFileError(
        'Choose a PDF, Word (.doc/.docx), PowerPoint (.ppt/.pptx), or Markdown (.md) file up to 10 MB.',
      );
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const resolved =
      source === 'R2' && file ? resolveMaterialFileType({ fileName: file.name, mimeType: file.type }) : null;

    if (
      source === 'R2' &&
      (!file || !resolved || file.size < resolved.minSizeBytes || file.size > MAX_UPLOAD_BYTES)
    ) {
      const msg =
        'Choose a PDF, Word (.doc/.docx), PowerPoint (.ppt/.pptx), or Markdown (.md) file up to 10 MB.';
      setFileError(msg);
      setError(msg);
      return;
    }

    setBusy(true);
    setError('');
    setFileError('');
    try {
      const res = await fetch('/api/v1/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          offeringId,
          title,
          description,
          category: newCategory,
          paperYear,
          source,
          url: source === 'LINK' ? url : undefined,
          fileName: file?.name,
          sizeBytes: file?.size,
          mimeType: file?.type,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save resource');

      if (source === 'R2' && file) {
        const uploadContentType =
          typeof data.contentType === 'string' ? data.contentType : resolved!.contentType;
        try {
          const uploaded = await fetch(data.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': uploadContentType },
            body: file,
          });
          if (!uploaded.ok) {
            throw new Error('File upload failed. Check storage CORS settings and retry.');
          }
        } catch (e) {
          await fetch(`/api/v1/materials/${data.data.id}`, { method: 'DELETE' });
          throw e;
        }
      }

      toast.success('Resource submitted for review');
      setTitle('');
      setDescription('');
      setUrl('');
      setFile(null);
      setPaperYear('');
      setShowForm(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save resource');
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, status: 'APPROVED' | 'REJECTED') {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/materials/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not review resource');
      toast.success(status === 'APPROVED' ? 'Published and students notified' : 'Suggestion declined');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not review resource');
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(id: string) {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/v1/materials/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json()).error || 'Could not withdraw resource');
      toast.success('Resource removed');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not withdraw resource');
    } finally {
      setBusy(false);
    }
  }

  async function openMaterial(material: Material) {
    const isAttachmentDownload =
      material.source === 'R2' &&
      material.fileExtension != null &&
      MATERIAL_FILE_TYPES[material.fileExtension]?.disposition === 'attachment';

    const tab = isAttachmentDownload ? null : window.open('about:blank', '_blank');
    if (tab) {
      tab.opener = null;
    }

    try {
      const res = await fetch(`/api/v1/materials/${material.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Resource unavailable');
      if (isAttachmentDownload) {
        window.location.assign(data.url);
      } else if (tab) {
        tab.location.href = data.url;
      } else {
        window.location.assign(data.url);
      }
    } catch (e) {
      tab?.close();
      setError(e instanceof Error ? e.message : 'Resource unavailable');
    }
  }

  return (
    <>
      <div className="materials-toolbar ledger-panel">
        <div className="materials-search">
          <label htmlFor="material-search">Search this course</label>
          <input
            id="material-search"
            type="search"
            placeholder="Title, topic, format or exam year"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <button
          type="button"
          className="btn-primary materials-add-btn"
          onClick={() => setShowForm(!showForm)}
          aria-expanded={showForm}
        >
          {showForm ? 'Close form' : canManage ? 'Add resource' : 'Suggest resource'}
        </button>
      </div>

      {showForm && (
        <form className="ledger-panel materials-form" onSubmit={submit}>
          <h2>{canManage ? 'Add to the library' : 'Suggest a resource'}</h2>
          <p>
            Suggestions are reviewed before they appear to your class. Only share material you have permission to distribute.
          </p>
          <div className="materials-fields">
            <label>
              Title
              <input
                required
                maxLength={140}
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g. Discrete Mathematics midterm 2024"
              />
            </label>
            <label>
              Type
              <select value={newCategory} onChange={e => setNewCategory(e.target.value as Category)}>
                {categories.map(c => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {newCategory === 'PAST_PAPER' && (
              <label>
                Exam year
                <input
                  type="number"
                  min="1950"
                  max={new Date().getFullYear() + 1}
                  value={paperYear}
                  onChange={e => setPaperYear(e.target.value)}
                  placeholder="2024"
                />
              </label>
            )}
            <label>
              Source
              <select
                value={source}
                onChange={e => {
                  const next = e.target.value as 'LINK' | 'R2';
                  setSource(next);
                  setFileError('');
                }}
              >
                <option value="LINK">HTTPS link</option>
                {storageReady && (
                  <option value="R2">Upload file (PDF, Word, PowerPoint, Markdown — max 10 MB)</option>
                )}
              </select>
            </label>
            {source === 'LINK' ? (
              <label className="materials-wide">
                Resource link
                <input
                  type="url"
                  required
                  maxLength={2000}
                  value={url}
                  onChange={e => setUrl(e.target.value)}
                  placeholder="https://..."
                />
              </label>
            ) : (
              <div className="materials-wide materials-file-field">
                <label htmlFor="material-file">Course file</label>
                <small id="material-file-hint">
                  Supported: PDF, Word (.doc, .docx), PowerPoint (.ppt, .pptx), and Markdown (.md) up to 10 MB.
                </small>
                <input
                  id="material-file"
                  type="file"
                  accept={MATERIAL_FILE_ACCEPT}
                  required
                  aria-invalid={fileError ? 'true' : 'false'}
                  aria-describedby={fileError ? 'material-file-hint material-file-error' : 'material-file-hint'}
                  onChange={e => handleFileChange(e.target.files?.[0] ?? null)}
                />
                {file && (
                  <div className="materials-file-selected">
                    <span className="materials-format-pill">{selectedFileSpec?.label ?? 'FILE'}</span>
                    <span>
                      {file.name} · {formatFileSize(file.size)}
                    </span>
                  </div>
                )}
                {fileError && (
                  <small id="material-file-error" className="materials-field-error">
                    {fileError}
                  </small>
                )}
              </div>
            )}
            <label className="materials-wide">
              Description (optional)
              <textarea
                maxLength={1000}
                rows={3}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="What will students find here?"
              />
            </label>
          </div>
          <button className="btn-primary materials-submit-btn" disabled={busy}>
            {busy ? 'Saving…' : 'Send for review'}
          </button>
        </form>
      )}

      {error && (
        <div role="alert" className="materials-error">
          {error}
        </div>
      )}

      {canManage && pending.length > 0 && (
        <section className="ledger-panel materials-review">
          <h2>
            Awaiting review <span className="badge badge-warning">{pending.length}</span>
          </h2>
          <p>Check that a resource belongs to this course and may be shared before publishing.</p>
          {pending.map(m => {
            const isAttachment =
              m.source === 'R2' &&
              m.fileExtension != null &&
              MATERIAL_FILE_TYPES[m.fileExtension]?.disposition === 'attachment';
            return (
              <div className="materials-review-item" key={m.id}>
                <div>
                  <strong>{m.title}</strong>
                  <span>
                    {categories.find(c => c.key === m.category)?.label} · Suggested by {m.uploader.fullName}
                    {m.source === 'R2'
                      ? ` · ${m.fileExtension ? m.fileExtension.toUpperCase() : 'File'} uploaded`
                      : ''}
                  </span>
                </div>
                <div className="materials-review-actions">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busy}
                    onClick={() => openMaterial(m)}
                  >
                    {isAttachment ? (
                      <>
                        Download <DownloadIcon />
                      </>
                    ) : (
                      <>
                        Preview <ExternalArrowIcon />
                      </>
                    )}
                  </button>
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => decide(m.id, 'APPROVED')}>
                    Publish
                  </button>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => decide(m.id, 'REJECTED')}>
                    Decline
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {!canManage && pending.length > 0 && (
        <section className="ledger-panel materials-review">
          <h2>Your suggestions awaiting review</h2>
          {pending.map(m => (
            <div className="materials-review-item" key={m.id}>
              <div>
                <strong>{m.title}</strong>
                <span>
                  {categories.find(c => c.key === m.category)?.label}
                  {m.fileExtension ? ` · ${m.fileExtension.toUpperCase()}` : ''}
                </span>
              </div>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => withdraw(m.id)}>
                Withdraw
              </button>
            </div>
          ))}
        </section>
      )}

      <section aria-label="Browse resources">
        <div className="materials-filters" role="group" aria-label="Filter by resource type">
          <button type="button" aria-pressed={category === 'ALL'} onClick={() => setCategory('ALL')}>
            All resources
          </button>
          {categories.map(c => (
            <button type="button" key={c.key} aria-pressed={category === c.key} onClick={() => setCategory(c.key)}>
              {c.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div role="status" className="materials-empty ledger-panel">
            Loading materials…
          </div>
        ) : filtered.length ? (
          <div className="materials-list">
            {filtered.map(m => {
              const isAttachment =
                m.source === 'R2' &&
                m.fileExtension != null &&
                MATERIAL_FILE_TYPES[m.fileExtension]?.disposition === 'attachment';
              const badgeLabel =
                m.source === 'R2' ? (m.fileExtension ? m.fileExtension.toUpperCase() : 'FILE') : null;
              return (
                <article className="ledger-panel materials-row" key={m.id}>
                  <div className="materials-file-icon" aria-hidden="true">
                    {badgeLabel ? <span className="materials-file-stamp">{badgeLabel}</span> : <LinkBadgeIcon />}
                  </div>
                  <div className="materials-item-body">
                    <div className="materials-meta">
                      {categories.find(c => c.key === m.category)?.label}
                      {badgeLabel ? ` · ${badgeLabel}` : ' · Link'}
                      {m.paperYear ? ` · Exam ${m.paperYear}` : ''}
                      {m.sizeBytes ? ` · ${formatFileSize(m.sizeBytes)}` : ''}
                    </div>
                    <h3>{m.title}</h3>
                    {m.description && <p>{m.description}</p>}
                    <span className="materials-credit">
                      Shared by {m.uploader.fullName} · {new Date(m.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="materials-review-actions">
                    <button
                      type="button"
                      className="btn-ghost materials-open"
                      onClick={() => openMaterial(m)}
                      aria-label={isAttachment ? `Download ${m.title}` : `Open ${m.title}`}
                    >
                      {isAttachment ? (
                        <>
                          Download <DownloadIcon />
                        </>
                      ) : (
                        <>
                          Open <ExternalArrowIcon />
                        </>
                      )}
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={busy}
                        onClick={() => setPendingRemove(m)}
                        aria-label={`Remove ${m.title}`}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="materials-empty ledger-panel">
            <h2>{search || category !== 'ALL' ? 'No matching resources' : 'No materials yet'}</h2>
            <p>
              {search || category !== 'ALL'
                ? 'Try another search or filter.'
                : 'Add a link or upload notes, slides, Word documents, Markdown files, or past papers.'}
            </p>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={pendingRemove !== null}
        onClose={() => setPendingRemove(null)}
        onConfirm={() => {
          if (pendingRemove) void withdraw(pendingRemove.id);
        }}
        title="Remove resource from library?"
        description={pendingRemove ? `“${pendingRemove.title}” will no longer appear in this course library.` : undefined}
        confirmText="Remove"
        destructive
      />
    </>
  );
}
