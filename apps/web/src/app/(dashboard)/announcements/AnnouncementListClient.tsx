'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import EditAnnouncementModal from './EditAnnouncementModal';
import { ConfirmModal } from '@/components/ui/Modals';
import { toast } from 'sonner';

export default function AnnouncementListClient({ announcements, canEdit }: { announcements: any[], canEdit: boolean }) {
  const router = useRouter();
  const [editingAnnouncement, setEditingAnnouncement] = useState<any | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/announcements/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to delete announcement');
      toast.success('Announcement deleted.');
      router.refresh();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete announcement');
    }
  };

  const filteredAnnouncements = announcements.filter(a => {
    const matchesSearch = a.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          a.content.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTag = tagFilter ? a.tag === tagFilter : true;
    return matchesSearch && matchesTag;
  });

  const uniqueTags = Array.from(new Set(announcements.map(a => a.tag).filter(Boolean)));

  const getTagBadgeClass = (tag: string) => {
    switch (tag) {
      case 'URGENT': return 'badge-danger';
      case 'ACADEMIC': return 'badge-primary';
      case 'EVENTS': return 'badge-warning';
      default: return 'badge-subtle';
    }
  };

  if (announcements.length === 0) {
    return (
      <div className="ledger-panel" style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
        No announcements have been posted yet.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      
      {/* Filters */}
      <div className="ledger-panel" style={{ padding: '1rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
        <input 
          type="text" 
          className="input" 
          placeholder="Search announcements" 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          style={{ flex: 1 }}
        />
        <select 
          className="input" 
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          style={{ width: '200px' }}
        >
          <option value="">All tags</option>
          {uniqueTags.map((tag: any) => (
            <option key={tag} value={tag}>{tag}</option>
          ))}
        </select>
      </div>

      {filteredAnnouncements.length === 0 ? (
        <div className="ledger-panel" style={{ textAlign: 'center', padding: '3rem', color: 'var(--color-text-muted)' }}>
          No announcements match your search.
        </div>
      ) : (
        filteredAnnouncements.map((announcement) => (
          <div key={announcement.id} className="ledger-panel" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <h2 style={{ fontFamily: 'var(--font-display)', fontStyle: 'italic', fontWeight: 700, fontSize: '1.125rem', color: 'var(--color-text-primary)', margin: 0 }}>{announcement.title}</h2>
                {announcement.tag && (
                  <span className={`badge ${getTagBadgeClass(announcement.tag)}`}>{announcement.tag}</span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div className="reg-number">{announcement.date}</div>
                {canEdit && (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setEditingAnnouncement(announcement)}
                      className="btn-ghost"
                      style={{ padding: '0.25rem', color: 'var(--color-text-secondary)' }}
                      title="Edit"
                      aria-label={`Edit ${announcement.title}`}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(announcement.id)}
                      className="btn-ghost"
                      style={{ padding: '0.25rem', color: 'var(--color-danger)' }}
                      title="Delete"
                      aria-label={`Delete ${announcement.title}`}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
                    </button>
                  </div>
                )}
              </div>
            </div>
            
            <div style={{ borderTop: '1px solid var(--border-rule)', paddingTop: '1rem', color: 'var(--color-text-secondary)', fontSize: '0.9375rem', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
              {announcement.content}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
              <div style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'var(--color-primary-transparent)', color: 'var(--color-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.6875rem', fontFamily: 'var(--font-mono)', fontWeight: 500 }}>
                {announcement.author.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase()}
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)' }}>
                Posted by <span style={{ color: 'var(--color-text-primary)' }}>{announcement.author}</span>
              </div>
            </div>
          </div>
        ))
      )}

      {editingAnnouncement && (
        <EditAnnouncementModal 
          announcement={editingAnnouncement} 
          onClose={() => setEditingAnnouncement(null)} 
        />
      )}

      <ConfirmModal
        isOpen={pendingDeleteId !== null}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId) void handleDelete(pendingDeleteId);
        }}
        title="Delete announcement?"
        description="This announcement will be permanently removed for all enrolled students."
        confirmText="Delete"
        destructive
      />
    </div>
  );
}
