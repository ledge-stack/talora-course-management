import { notFound } from 'next/navigation';
import { loadCurrentScope } from '@/lib/authorization';
import { headers } from 'next/headers';
import Link from 'next/link';
import { AlertCircle, ArrowLeftRight, ChevronDown, ChevronRight, Clock, FileCheck2, Users } from 'lucide-react';
import { db } from '@talora/database';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { courseDate, courseSectionPath } from '@/lib/student-courses';
import { canShowLeaderContactInJoinContext } from '@/lib/activation-state';
import MyGroupRequests from './MyGroupRequests';
import './my-group.css';

export const dynamic = 'force-dynamic';

type Coursework = {
  id: string;
  title: string;
  dueDate: Date;
  submissions: { submittedAt: Date; student: { fullName: string } }[];
};

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function groupStatusInfo(isLocked: boolean, rosterCount: number, minSize: number, maxSize: number) {
  if (isLocked) return { label: 'Locked', tone: 'badge-subtle' as const };
  if (rosterCount >= maxSize) return { label: 'Full', tone: 'badge-subtle' as const };
  if (rosterCount >= minSize) return { label: 'Met minimum', tone: 'badge-success' as const };
  return { label: 'Forming', tone: 'badge-warning' as const };
}

function rollCallSummary(rosterCount: number, minSize: number, maxSize: number): string {
  const openSpots = Math.max(0, maxSize - rosterCount);
  const neededForMin = Math.max(0, minSize - rosterCount);
  if (openSpots === 0) return 'At capacity';
  if (rosterCount >= minSize) return `Met minimum · ${openSpots} open`;
  return `Needs ${neededForMin} more for minimum`;
}

function CourseworkList({ items, submitted = false }: { items: Coursework[]; submitted?: boolean }) {
  return (
    <ul className="my-group-list">
      {items.map(item => {
        const submission = item.submissions[0];
        return (
          <li key={item.id}>
            <Link href={`/assignments/${encodeURIComponent(item.id)}`} className="my-group-assignment-link">
              <span>
                <strong>{item.title}</strong>
                <span className="my-group-muted">
                  {submitted && submission ? (
                    <>
                      Submitted <time className="my-group-time" dateTime={submission.submittedAt.toISOString()}>{courseDate.format(submission.submittedAt)}</time> by {submission.student.fullName}
                    </>
                  ) : (
                    <>
                      Due <time className="my-group-time" dateTime={item.dueDate.toISOString()}>{courseDate.format(item.dueDate)}</time>
                    </>
                  )}
                </span>
              </span>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default async function MyGroupPage({ searchParams }: { searchParams?: Promise<{ offering?: string | string[] }> }) {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) return <p className="ledger-panel p-4">Sign in to view your group.</p>;

  const scope = await loadCurrentScope(scopeHeader);
  const requested = (await searchParams)?.offering;
  const offering = await resolveAuthorizedOffering(scope, requested);
  if (requested !== undefined && !offering) notFound();

  if (!offering) {
    return (
      <section className="my-group-empty my-group-panel my-group-empty-state ledger-panel">
        <span className="my-group-empty-icon" aria-hidden="true">
          <Users size={20} strokeWidth={1.75} />
        </span>
        <h2>No course selected</h2>
        <p className="my-group-muted">Choose a course offering or explore courses you can enroll in.</p>
        <Link href="/enroll" className="btn-primary min-h-[44px]">Explore courses</Link>
      </section>
    );
  }

  const cohort = offering.class.name;
  const unitCode = offering.unit?.code;
  const offeringMeta = [unitCode, cohort].filter(Boolean).join(' · ');
  const groupsHref = courseSectionPath('groups', offering.id);
  const assignmentsHref = courseSectionPath('assignments', offering.id);
  const requestsHref = `${groupsHref}#pending-group-requests`;
  const [membership, requests] = await Promise.all([
    db.groupMembership.findUnique({
      where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offering.id } },
      select: {
        archivedAt: true,
        group: {
          select: {
            id: true, name: true, leaderId: true, status: true, isLocked: true,
            memberships: {
              where: { archivedAt: null },
              select: { id: true, studentId: true, student: { select: { fullName: true } } },
              orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
            },
          },
        },
      },
    }),
    db.groupChangeRequest.findMany({
      where: { studentId: scope.userId, status: 'PENDING', group: { offeringId: offering.id } },
      select: { id: true, groupId: true, targetGroupId: true, group: { select: { name: true, leaderId: true, status: true, isLocked: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const group = membership && !membership.archivedAt && membership.group.status !== 'ARCHIVED' ? membership.group : null;
  if (!group) {
    const joins = requests.filter(request => !request.targetGroupId);
    const leaders = joins.length ? await db.user.findMany({
      where: { id: { in: joins.map(request => request.group.leaderId) } },
      select: { id: true, fullName: true },
    }) : [];
    const names = new Map(leaders.map(leader => [leader.id, leader.fullName]));
    return (
      <div className="my-group">
        <p className="my-group-meta">{offeringMeta}</p>
        <MyGroupRequests key={offering.id} groupsHref={groupsHref} rows={joins.map(request => ({
          groupId: request.groupId,
          requestId: request.id,
          label: `Join ${request.group.name}`,
          leader: names.get(request.group.leaderId),
          showContact: canShowLeaderContactInJoinContext(request.group, {
            isOwnGroup: false, isUserInGroup: false, isPending: true,
          }),
        }))} />
      </div>
    );
  }

  const transfers = requests.filter(request => request.groupId === group.id && request.targetGroupId);
  const [assignments, destinations] = await Promise.all([
    db.assignment.findMany({
      where: { offeringId: offering.id },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      select: {
        id: true, title: true, dueDate: true,
        submissions: { where: { groupId: group.id }, select: { submittedAt: true, student: { select: { fullName: true } } } },
      },
    }),
    transfers.length > 0 ? db.group.findMany({
      where: { offeringId: offering.id, id: { in: transfers.flatMap(request => request.targetGroupId ? [request.targetGroupId] : []) } },
      select: { id: true, name: true },
    }) : [],
  ]);

  const names = new Map(destinations.map(destination => [destination.id, destination.name]));
  const now = new Date();
  const upcoming = assignments.filter(item => item.submissions.length === 0 && item.dueDate >= now);
  const overdue = assignments.filter(item => item.submissions.length === 0 && item.dueDate < now);
  const submitted = assignments.filter(item => item.submissions.length > 0)
    .sort((a, b) => b.submissions[0].submittedAt.getTime() - a.submissions[0].submittedAt.getTime());
  const featured = upcoming[0] ?? (overdue.length === 0 ? submitted[0] : undefined);
  const history = submitted.filter(item => item.id !== featured?.id);
  const roster = [...group.memberships].sort((a, b) => Number(b.studentId === group.leaderId) - Number(a.studentId === group.leaderId));
  const featuredSubmission = featured?.submissions[0];
  const minGroupSize = offering.minGroupSize ?? 1;
  const maxGroupSize = offering.maxGroupSize ?? roster.length;
  const status = groupStatusInfo(Boolean(group.isLocked), roster.length, minGroupSize, maxGroupSize);
  const metMinimum = roster.length >= minGroupSize;
  const dotCount = Math.min(Math.max(maxGroupSize, roster.length, 1), 12);

  return (
    <div className="my-group">
      <header className="my-group-identity">
        <div>
          <div className="my-group-title-row">
            <h2>{group.name}</h2>
            <span className={`badge ${status.tone}`}>{status.label}</span>
          </div>
          <p className="my-group-meta">{offeringMeta} · {roster.length} of {maxGroupSize} members</p>
        </div>
        <Link href={groupsHref} className="my-group-browse-link">
          <Users size={16} strokeWidth={1.75} aria-hidden="true" />
          Browse course groups
        </Link>
      </header>

      <div className="my-group-grid">
        <div className="my-group-column">
          {overdue.length > 0 && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-overdue">
              <div className="my-group-panel-head">
                <AlertCircle size={18} strokeWidth={1.75} className="my-group-icon-danger" aria-hidden="true" />
                <h2 id="my-group-overdue" className="my-group-overdue">Overdue coursework</h2>
                <span className="badge badge-danger">{overdue.length}</span>
              </div>
              <CourseworkList items={overdue} />
            </section>
          )}
          {(featured || assignments.length === 0) && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-coursework">
              <div className="my-group-panel-head">
                <FileCheck2 size={18} strokeWidth={1.75} className={featuredSubmission ? 'my-group-icon-success' : 'my-group-icon-accent'} aria-hidden="true" />
                <h2 id="my-group-coursework">{featuredSubmission ? 'Latest submission' : featured ? 'Next deadline' : 'Group coursework'}</h2>
              </div>
              {featured ? (
                <>
                  <div className="my-group-featured">
                    <p className={`badge ${featuredSubmission ? 'badge-success' : 'badge-subtle'}`}>
                      {featuredSubmission ? 'Submitted' : 'Not submitted'}
                    </p>
                    <h3>{featured.title}</h3>
                    <p className="my-group-muted">
                      {featuredSubmission ? (
                        <>
                          Submitted <time className="my-group-time" dateTime={featuredSubmission.submittedAt.toISOString()}>{courseDate.format(featuredSubmission.submittedAt)}</time> by {featuredSubmission.student.fullName}
                        </>
                      ) : (
                        <>
                          Due <time className="my-group-time" dateTime={featured.dueDate.toISOString()}>{courseDate.format(featured.dueDate)}</time>
                        </>
                      )}
                    </p>
                  </div>
                  <Link href={`/assignments/${encodeURIComponent(featured.id)}`} className={`${featuredSubmission ? 'btn-secondary' : 'btn-primary'} min-h-[44px]`}>
                    {featuredSubmission ? 'View submission' : 'Open assignment'}
                  </Link>
                </>
              ) : (
                <div className="my-group-empty-state">
                  <span className="my-group-empty-icon" aria-hidden="true">
                    <FileCheck2 size={20} strokeWidth={1.75} />
                  </span>
                  <p className="my-group-empty-title">No assignments posted yet</p>
                  <p className="my-group-muted">Upcoming deadlines and group submissions for this course will appear here.</p>
                  <Link href={assignmentsHref} className="my-group-inline-action">
                    Open assignments <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
              )}
              {upcoming.length > 1 && (
                <>
                  <h3 className="my-group-subhead">Later deadlines</h3>
                  <CourseworkList items={upcoming.slice(1)} />
                </>
              )}
            </section>
          )}
          {history.length > 0 && (
            <details className="my-group-panel my-group-history ledger-panel">
              <summary>
                <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Submission history</span>
                <span className="badge badge-subtle">{history.length}</span>
                <ChevronDown size={16} strokeWidth={1.75} className="my-group-history-chevron" aria-hidden="true" />
              </summary>
              <CourseworkList items={history} submitted />
            </details>
          )}
        </div>

        <div className="my-group-column">
          <section className="my-group-panel my-group-roster ledger-panel" aria-labelledby="my-group-roster">
            <div className="my-group-roster-heading">
              <div className="my-group-panel-head">
                <Users size={18} strokeWidth={1.75} className="my-group-icon-accent" aria-hidden="true" />
                <h2 id="my-group-roster">Team members</h2>
              </div>
              <span className="my-group-count">{roster.length} / {maxGroupSize}</span>
            </div>
            <div className="my-group-rollcall">
              <div className="my-group-dots" aria-hidden="true">
                {Array.from({ length: dotCount }, (_, index) => (
                  <span
                    key={index}
                    className={`my-group-dot${index < roster.length ? (metMinimum ? ' is-complete' : ' is-filled') : ''}`}
                  />
                ))}
              </div>
              <span className="my-group-rollcall-note">{rollCallSummary(roster.length, minGroupSize, maxGroupSize)}</span>
            </div>
            <ul className="my-group-list">
              {roster.map(member => {
                const isLeader = member.studentId === group.leaderId;
                const isYou = member.studentId === scope.userId;
                return (
                  <li className="my-group-member" key={member.id}>
                    <span className="my-group-member-main">
                      <span className={`my-group-avatar${isLeader ? ' is-leader' : ''}`} aria-hidden="true">
                        {initialsFor(member.student.fullName)}
                      </span>
                      <span className="my-group-member-name">{member.student.fullName}</span>
                    </span>
                    {(isYou || isLeader) && (
                      <span className="my-group-member-badges">
                        {isYou && <span className="my-group-you">You</span>}
                        {isLeader && <span className="leader-tag">Leader</span>}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
          {transfers.length > 0 && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-transfers">
              <div className="my-group-panel-head">
                <ArrowLeftRight size={18} strokeWidth={1.75} className="my-group-icon-warning" aria-hidden="true" />
                <h2 id="my-group-transfers">Pending transfers</h2>
                <span className="badge badge-warning">{transfers.length}</span>
              </div>
              <ul className="my-group-list my-group-transfer-list">
                {transfers.map(request => <li key={request.id}>Waiting for approval to transfer to {names.get(request.targetGroupId ?? '') ?? 'another group'}.</li>)}
              </ul>
              <p className="my-group-muted">You stay in {group.name} while your request is under review.</p>
              <Link href={requestsHref} className="btn-secondary min-h-[44px]">Manage requests</Link>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
