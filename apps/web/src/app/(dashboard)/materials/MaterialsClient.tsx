'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { ConfirmModal } from '@/components/ui/Modals';

type Category = 'NOTE' | 'PAST_PAPER' | 'SLIDES' | 'BOOK_LINK';
type Material = { id: string; title: string; description: string; category: Category; paperYear: number | null;
  sizeBytes: number | null; status: 'PENDING' | 'APPROVED' | 'REJECTED'; source: 'LINK' | 'R2';
  uploaderId: string; uploader: { fullName: string }; createdAt: string };
const categories: { key: Category; label: string }[] = [
  { key: 'NOTE', label: 'Notes' }, { key: 'PAST_PAPER', label: 'Past papers' },
  { key: 'SLIDES', label: 'Lecture slides' }, { key: 'BOOK_LINK', label: 'Book links' },
];

export default function MaterialsClient({ offeringId, canManage }: { offeringId: string; canManage: boolean }) {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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
      setMaterials(data.data); setStorageReady(data.storageReady); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load materials'); }
    finally { setLoading(false); }
  }, [offeringId]);
  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = useMemo(() => materials.filter(m => m.status === 'APPROVED' &&
    (category === 'ALL' || m.category === category) &&
    `${m.title} ${m.description} ${m.paperYear ?? ''}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())), [materials, category, search]);
  const pending = materials.filter(m => m.status === 'PENDING');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (source === 'R2' && (!file || file.type !== 'application/pdf' || file.size > 10 * 1024 * 1024)) {
      setError('Choose a PDF no larger than 10 MB.'); return;
    }
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/v1/materials', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offeringId, title, description, category: newCategory, paperYear, source,
          url: source === 'LINK' ? url : undefined, sizeBytes: file?.size, mimeType: file?.type }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save resource');
      if (source === 'R2' && file) {
        try {
          const uploaded = await fetch(data.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file });
          if (!uploaded.ok) throw new Error('PDF upload failed. Check R2 CORS settings and retry.');
        } catch (e) {
          await fetch(`/api/v1/materials/${data.data.id}`, { method: 'DELETE' });
          throw e;
        }
      }
      toast.success('Resource submitted for review');
      setTitle(''); setDescription(''); setUrl(''); setFile(null); setPaperYear(''); setShowForm(false);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save resource'); }
    finally { setBusy(false); }
  }

  async function decide(id: string, status: 'APPROVED' | 'REJECTED') {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v1/materials/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not review resource');
      toast.success(status === 'APPROVED' ? 'Published and students notified' : 'Suggestion declined');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not review resource'); }
    finally { setBusy(false); }
  }

  async function withdraw(id: string) {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v1/materials/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error((await res.json()).error || 'Could not withdraw resource');
      toast.success('Suggestion withdrawn'); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not withdraw resource'); }
    finally { setBusy(false); }
  }

  async function openMaterial(id: string) {
    const tab = window.open('', '_blank');
    try {
      const res = await fetch(`/api/v1/materials/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Resource unavailable');
      if (tab) tab.location.href = data.url;
      else window.location.href = data.url;
    } catch (e) { tab?.close(); setError(e instanceof Error ? e.message : 'Resource unavailable'); }
  }

  return <>
    <div className="materials-toolbar ledger-panel">
      <div className="materials-search"><label htmlFor="material-search">Search this course</label>
        <input id="material-search" type="search" placeholder="Title, topic or exam year" value={search} onChange={e => setSearch(e.target.value)} /></div>
      <button type="button" className="btn-primary" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>
        {showForm ? 'Close form' : canManage ? 'Add resource' : 'Suggest resource'}</button>
    </div>
    {showForm && <form className="ledger-panel materials-form" onSubmit={submit}>
      <h2>{canManage ? 'Add to the library' : 'Suggest a resource'}</h2>
      <p>Suggestions are reviewed before they appear to your class. Only share material you have permission to distribute.</p>
      <div className="materials-fields">
        <label>Title<input required maxLength={140} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Discrete Mathematics midterm 2024" /></label>
        <label>Type<select value={newCategory} onChange={e => setNewCategory(e.target.value as Category)}>{categories.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        {newCategory === 'PAST_PAPER' && <label>Exam year<input type="number" min="1950" max={new Date().getFullYear() + 1} value={paperYear} onChange={e => setPaperYear(e.target.value)} placeholder="2024" /></label>}
        <label>Source<select value={source} onChange={e => setSource(e.target.value as 'LINK' | 'R2')}><option value="LINK">HTTPS link</option>{storageReady && <option value="R2">Upload PDF (max 10 MB)</option>}</select></label>
        {source === 'LINK' ? <label className="materials-wide">Resource link<input type="url" required maxLength={2000} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://..." /></label>
          : <label className="materials-wide">PDF file<input type="file" accept="application/pdf,.pdf" required onChange={e => setFile(e.target.files?.[0] ?? null)} /><small>Use a readable PDF under 10 MB to save data and storage.</small></label>}
        <label className="materials-wide">Description (optional)<textarea maxLength={1000} rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="What will students find here?" /></label>
      </div><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Send for review'}</button>
    </form>}
    {error && <div role="alert" className="materials-error">{error}</div>}
    {canManage && pending.length > 0 && <section className="ledger-panel materials-review"><h2>Awaiting review <span className="badge badge-warning">{pending.length}</span></h2>
      <p>Check that a resource belongs to this course and may be shared before publishing.</p>
      {pending.map(m => <div className="materials-review-item" key={m.id}><div><strong>{m.title}</strong><span>{categories.find(c => c.key === m.category)?.label} · Suggested by {m.uploader.fullName}{m.source === 'R2' ? ' · PDF uploaded' : ''}</span></div>
        <div className="materials-review-actions"><button className="btn-ghost" disabled={busy} onClick={() => openMaterial(m.id)}>Preview ↗</button><button className="btn-primary" disabled={busy} onClick={() => decide(m.id, 'APPROVED')}>Publish</button><button className="btn-ghost" disabled={busy} onClick={() => decide(m.id, 'REJECTED')}>Decline</button></div></div>)}</section>}
    {!canManage && pending.length > 0 && <section className="ledger-panel materials-review"><h2>Your suggestions awaiting review</h2>
      {pending.map(m => <div className="materials-review-item" key={m.id}><strong>{m.title}</strong><button type="button" className="btn-ghost" disabled={busy} onClick={() => withdraw(m.id)}>Withdraw</button></div>)}</section>}
    <section aria-label="Browse resources"><div className="materials-filters" aria-label="Filter by resource type">
      <button type="button" aria-pressed={category === 'ALL'} onClick={() => setCategory('ALL')}>All resources</button>
      {categories.map(c => <button type="button" key={c.key} aria-pressed={category === c.key} onClick={() => setCategory(c.key)}>{c.label}</button>)}</div>
      {loading ? <div role="status" className="materials-empty ledger-panel">Loading materials…</div> : filtered.length ?
        <div className="materials-list">{filtered.map(m => <article className="ledger-panel materials-row" key={m.id}>
          <div className="materials-file-icon" aria-hidden="true">{m.category === 'PAST_PAPER' ? 'P' : m.category === 'SLIDES' ? 'S' : m.category === 'NOTE' ? 'N' : '↗'}</div>
          <div className="materials-item-body"><div className="materials-meta">{categories.find(c => c.key === m.category)?.label}{m.paperYear ? ` · Exam ${m.paperYear}` : ''}{m.sizeBytes ? ` · ${(m.sizeBytes / 1024 / 1024).toFixed(1)} MB` : ''}</div>
            <h3>{m.title}</h3>{m.description && <p>{m.description}</p>}
            <span className="materials-credit">Shared by {m.uploader.fullName} · {new Date(m.createdAt).toLocaleDateString()}</span></div>
          <div className="materials-review-actions"><button className="btn-ghost materials-open" onClick={() => openMaterial(m.id)} aria-label={`Open ${m.title}`}>Open resource ↗</button>
            {canManage && <button type="button" className="btn-ghost" disabled={busy} onClick={() => setPendingRemove(m)} aria-label={`Remove ${m.title}`}>Remove</button>}</div>
        </article>)}</div> : <div className="materials-empty ledger-panel"><h2>{search || category !== 'ALL' ? 'No matching resources' : 'No materials yet'}</h2><p>{search || category !== 'ALL' ? 'Try another search or filter.' : 'Add a link or suggest the first useful note or past paper for this course.'}</p></div>}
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
  </>;
}
