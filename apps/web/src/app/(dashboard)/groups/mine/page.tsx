import { notFound } from 'next/navigation';
import { loadCurrentScope } from '@/lib/authorization';
import { headers } from 'next/headers';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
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
                    <>Submitted <time dateTime={submission.submittedAt.toISOString()}>{courseDate.format(submission.submittedAt)}</time> by {submission.student.fullName}</>
                  ) : (
                    <>Due <time dateTime={item.dueDate.toISOString()}>{courseDate.format(item.dueDate)}</time></>
                  )}
                </span>
              </span>
              <ChevronRight size={16} aria-hidden="true" />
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
      <section className="my-group-empty my-group-panel ledger-panel">
        <h2>No course selected</h2>
        <p className="my-group-muted">Choose a course offering or explore courses you can enroll in.</p>
        <Link href="/enroll" className="btn-primary min-h-[44px]">Explore courses</Link>
      </section>
    );
  }

  const cohort = offering.class.name;
  const groupsHref = courseSectionPath('groups', offering.id);
  const requestsHref = `${groupsHref}#pending-group-requests`;
  const [membership, requests] = await Promise.all([
    db.groupMembership.findUnique({
      where: { studentId_activeOfferingId: { studentId: scope.userId, activeOfferingId: offering.id } },
      select: {
        archivedAt: true,
        group: {
          select: {
            id: true, name: true, leaderId: true, status: true,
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
        <p className="my-group-muted">{cohort}</p>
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

  return (
    <div className="my-group">
      <header className="my-group-identity">
        <div>
          <h2>{group.name}</h2>
          <p className="my-group-muted">{cohort}</p>
        </div>
        <Link href={groupsHref} className="btn-secondary min-h-[44px]">Browse course groups</Link>
      </header>

      <div className="my-group-grid">
        <div className="my-group-column">
          {overdue.length > 0 && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-overdue">
              <h2 id="my-group-overdue" className="my-group-overdue">Overdue coursework</h2>
              <CourseworkList items={overdue} />
            </section>
          )}
          {(featured || assignments.length === 0) && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-coursework">
              <h2 id="my-group-coursework">{featuredSubmission ? 'Latest submission' : featured ? 'Next deadline' : 'Group coursework'}</h2>
              {featured ? (
                <>
                  <div>
                    <p className={`badge ${featuredSubmission ? 'badge-success' : 'badge-subtle'}`}>
                      {featuredSubmission ? 'Submitted' : 'Not submitted'}
                    </p>
                    <h3>{featured.title}</h3>
                    <p className="my-group-muted">
                      {featuredSubmission ? <>Submitted <time dateTime={featuredSubmission.submittedAt.toISOString()}>{courseDate.format(featuredSubmission.submittedAt)}</time> by {featuredSubmission.student.fullName}</>
                        : <>Due <time dateTime={featured.dueDate.toISOString()}>{courseDate.format(featured.dueDate)}</time></>}
                    </p>
                  </div>
                  <Link href={`/assignments/${encodeURIComponent(featured.id)}`} className={`${featuredSubmission ? 'btn-secondary' : 'btn-primary'} min-h-[44px]`}>{featuredSubmission ? 'View submission' : 'Open assignment'}</Link>
                </>
              ) : <p className="my-group-muted">No assignments have been posted for this course yet.</p>}
              {upcoming.length > 1 && <>
                <h3>Later deadlines</h3>
                <CourseworkList items={upcoming.slice(1)} />
              </>}
            </section>
          )}
          {history.length > 0 && (
            <details className="my-group-panel my-group-history ledger-panel">
              <summary><ChevronDown size={16} aria-hidden="true" /> Submission history <span className="badge badge-subtle">{history.length}</span></summary>
              <CourseworkList items={history} submitted />
            </details>
          )}
        </div>

        <div className="my-group-column">
          <section className="my-group-panel my-group-roster ledger-panel" aria-labelledby="my-group-roster">
            <div className="my-group-roster-heading">
              <h2 id="my-group-roster">Team members</h2>
              <span className="my-group-muted">{roster.length} of {offering.maxGroupSize} members</span>
            </div>
            <ul className="my-group-list">
              {roster.map(member => (
                <li className="my-group-member" key={member.id}>
                  <span>{member.student.fullName}</span>
                  {member.studentId === group.leaderId && <span className="leader-tag">Leader</span>}
                </li>
              ))}
            </ul>
          </section>
          {transfers.length > 0 && (
            <section className="my-group-panel ledger-panel" aria-labelledby="my-group-transfers">
              <h2 id="my-group-transfers">Pending transfers</h2>
              <ul className="my-group-list">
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
