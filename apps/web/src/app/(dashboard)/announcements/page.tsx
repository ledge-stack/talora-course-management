import { classWorkspaceHref } from '@/lib/workspace-links';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canManageOffering, loadCurrentScope } from '@/lib/authorization';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import React from 'react';
import { headers } from 'next/headers';
import CreateAnnouncementButton from './CreateAnnouncementButton';
import AnnouncementListClient from './AnnouncementListClient';
import { getCachedAnnouncements } from '@/lib/cached-queries';

export default async function AnnouncementsPage({ searchParams }: { searchParams?: Promise<{ offering?: string | string[]; from?: string }> }) {
  const params = await searchParams;
  const requested = params?.offering;
  const scopeHeader = (await headers()).get('x-user-scope');
  let announcements: any[] = [];
  let offeringName = 'No Offering Selected';
  let offeringId = '';
  let canCreate = false;

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      const offering = await resolveAuthorizedOffering(payload, requested);

      if (offering) {
        canCreate = await canManageOffering(payload, offering.id);
        offeringId = offering.id;
        offeringName = `${offering.term.name} · ${offering.unit.title} · ${offering.class.name}`;
        
        const dbAnnouncements = await getCachedAnnouncements(offering.id);

        announcements = dbAnnouncements.map((a: any) => ({
          id: a.id,
          title: a.title,
          content: a.content,
          tag: a.tag,
          author: a.author.fullName,
          date: new Date(a.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        }));
      }
    } catch (e) {
      if (requested !== undefined) throw e;
      console.error(e);
    }
  }

  if (requested !== undefined && !offeringId) notFound();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minHeight: '100%' }}>
      {params?.from === 'class-rep' && canCreate && offeringId && (
        <Link href={classWorkspaceHref(offeringId)} className="btn-secondary" style={{ width: 'fit-content' }}>Back to class rep tools</Link>
      )}
      {/* Header */}
      <header className="page-header" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: '0.375rem' }}>Dispatches</div>
          <h1>{offeringName}</h1>
        </div>
        <div className="page-header-actions">
          {offeringId && (
            <CreateAnnouncementButton offeringId={offeringId} disabled={!canCreate} />
          )}
        </div>
      </header>

      {/* Main Content */}
      <AnnouncementListClient announcements={announcements} canEdit={canCreate} />
    </div>
  );
}
