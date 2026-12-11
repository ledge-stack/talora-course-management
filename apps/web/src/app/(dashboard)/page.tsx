import { loadCurrentScope } from '@/lib/authorization';
import { ChevronRight, ShieldAlert } from 'lucide-react';
import ManagementLinks from './ManagementLinks';
import React from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { db } from '@talora/database';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';
import DashboardLoadError from './DashboardLoadError';
import { redirect } from 'next/navigation';
import { CourseCards } from './courses/CourseCards';
import { courseDate, courseSectionPath, loadStudentCourses, type StudentCourse } from '@/lib/student-courses';
import { nextTimetableEvent, timetableDays } from '@/lib/timetable-clock';
import './home.css';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const scopeHeader = (await headers()).get('x-user-scope');
  if (!scopeHeader) redirect('/login');
  const courseDetails = new Map<string, string>();
  let recentActivity: any[] = [];
  let myGroup: any = null;
  let nextClass: { id: string; title: string; location: string | null; dayOfWeek: number; startTime: string; endTime: string } | undefined;
  let studentCourses: StudentCourse[] = [];
  let studentDeadline: { id: string; title: string; dueDate: Date } | null = null;

  let isRep = false;
  let isAdmin = false;
  try {
    const scope = await loadCurrentScope(scopeHeader);

    isRep = scope.roles.some(role => role.role === 'STUDENT') &&
      scope.roles.some(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId);
    isAdmin = scope.roles.some(role => role.role === 'PLATFORM_ADMIN');

    const offering = await resolveAuthorizedOffering(scope, undefined, 'student');

    if (!offering) {
      const viewer = await db.user.findUnique({
        where: { id: scope.userId },
        select: { institutionId: true, schoolEmailVerifiedAt: true, phoneVerifiedAt: true },
      });
      const courses = viewer?.institutionId ? await loadStudentCourses(scope.userId, viewer.institutionId) : [];
      const needsVerification = viewer && (!viewer.schoolEmailVerifiedAt || !viewer.phoneVerifiedAt);
      return (
        <div className="study-workspace student-home">
          {needsVerification && (
            <Link href="/profile#school-webmail" className="home-verification">
              <ShieldAlert size={19} aria-hidden="true" />
              <span><strong>Verify your account</strong><small>Unlock private course information</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
          <section className="study-section">
            <div className="study-heading home-courses-heading">
              <h2>Your courses</h2>
              <div className="home-course-actions">{(isRep || isAdmin) && <div className="home-management"><ManagementLinks isRep={isRep} isAdmin={isAdmin} /></div>}
              <Link href={courses.length ? '/courses' : '/enroll'} className="btn-secondary">
                {courses.length ? 'All courses' : 'Find courses'}
              </Link></div>
            </div>
            {courses.length > 0 && <p className="home-term-caption">
              {Array.from(new Set(courses.map(course => course.offering.term.name))).join(' · ')}
            </p>}
            {courses.length ? <CourseCards courses={courses} compactOnHome /> : <p>Find a course to enroll or request a place.</p>}
          </section>
        </div>
      );
    }

    const [activityData, myGroupData, timetableViewer] = await Promise.all([
      db.notification.findMany({
        where: { userId: scope.userId, deliveryStatus: 'DELIVERED' },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      db.groupMembership.findFirst({
        where: { offeringId: offering.id, studentId: scope.userId, archivedAt: null, group: { status: { not: 'ARCHIVED' } } },
        include: { group: { include: { memberships: { where: { archivedAt: null }, include: { student: true } } } } },
      }),
      db.user.findUnique({
        where: { id: scope.userId },
        select: { institutionId: true, schoolEmailVerifiedAt: true, phoneVerifiedAt: true },
      }),
    ]);

    recentActivity = activityData;
    // Home shows personal classes, including for students who also represent a class.
    if (timetableViewer?.institutionId) {
      studentCourses = (await loadStudentCourses(scope.userId, timetableViewer.institutionId))
        .filter(course => course.offering.term.id === offering.termId);
    }
    if (timetableViewer?.schoolEmailVerifiedAt && timetableViewer.phoneVerifiedAt && timetableViewer.institutionId) {
      const classEvents = await db.timetableEvent.findMany({
        where: { offering: {
          termId: offering.termId,
          term: { institutionId: timetableViewer.institutionId },
          enrollments: { some: { studentId: scope.userId, status: 'ACTIVE' } },
        } },
        select: { id: true, offeringId: true, title: true, location: true, dayOfWeek: true, startTime: true, endTime: true },
      });
      const now = new Date();
      if (offering.term.startDate <= now && offering.term.endDate >= now) {
        nextClass = nextTimetableEvent(classEvents, now);
        const eventsByCourse = new Map<string, typeof classEvents>();
        for (const event of classEvents) {
          const events = eventsByCourse.get(event.offeringId);
          if (events) events.push(event);
          else eventsByCourse.set(event.offeringId, [event]);
        }
        eventsByCourse.forEach((events, id) => {
          const next = nextTimetableEvent(events, now);
          if (next) courseDetails.set(id, `${timetableDays[next.dayOfWeek - 1]?.slice(0, 3)} ${next.startTime}`);
        });
      }
      const enrolledIds = studentCourses.filter(course => course.status === 'ACTIVE').map(course => course.offering.id);
      if (enrolledIds.length) {
        studentDeadline = await db.assignment.findFirst({
          where: { offeringId: { in: enrolledIds }, dueDate: { gte: now } },
          orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
          select: { id: true, title: true, dueDate: true },
        });
      }
    }
    myGroup = myGroupData?.group ?? null;

  } catch (error) {
    logError('Failed to load dashboard data', error, { module: 'Dashboard', action: 'SSR_LOAD' });
    return <DashboardLoadError />;
  }


  return (
    <div className="student-home home-dashboard">

      <section className="study-section home-course-section">
        <div className="study-heading home-courses-heading"><h2>Your courses</h2><div className="home-course-actions">
          {(isRep || isAdmin) && <div className="home-management"><ManagementLinks isRep={isRep} isAdmin={isAdmin} /></div>}
          <Link href="/courses" className="btn-secondary">All courses</Link>
        </div></div>
        {studentCourses.length ? <><CourseCards courses={studentCourses} compactOnHome details={courseDetails} /></> : (
          <p>No enrolled or pending courses for this semester.</p>
        )}
      </section>

      <section className="study-section home-coming-up">
        <h2>Coming up</h2>
        <div className="study-overview-grid">
          <section className="study-panel">
            <h3>Next class</h3>
            {nextClass ? (
              <>
                <p>{nextClass.title}</p>
                <p>{timetableDays[nextClass.dayOfWeek - 1]} · {nextClass.startTime}–{nextClass.endTime} EAT{nextClass.location ? ` · ${nextClass.location}` : ''}</p>
                <Link href={`/timetable?event=${encodeURIComponent(nextClass.id)}`} className="home-card-action">Open timetable <ChevronRight size={16} aria-hidden="true" /></Link>
              </>
            ) : <p>No upcoming class to show for this semester.</p>}
          </section>
          <section className="study-panel">
            <h3>Upcoming coursework</h3>
            {studentDeadline ? (
              <><Link className="home-card-action" href={`/assignments/${studentDeadline.id}`}>{studentDeadline.title}<ChevronRight size={16} aria-hidden="true" /></Link>
                <p>Due {courseDate.format(studentDeadline.dueDate)} EAT</p></>
            ) : <p>No upcoming coursework to show for this semester.</p>}
          </section>
        </div>
      </section>

      <div className="home-dispatch">
        <div className="ledger-panel home-dispatch-card">
          <h2>My group</h2>
          {myGroup ? (
            <>
              <h3>{myGroup.name}</h3>
              <div className="roster-dots" style={{ marginBottom: '1rem' }}>
                {myGroup.memberships.map((_: any, i: number) => (
                  <span key={i} className="roster-dot filled complete" />
                ))}
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-muted)', marginLeft: '0.5rem' }}>
                  {myGroup.memberships.length} members
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                {myGroup.memberships.slice(0, 4).map((m: any) => {
                  const isLeader = m.studentId === myGroup.leaderId;
                  return (
                    <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', fontSize: '0.875rem' }}>
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: isLeader ? 'var(--color-accent-violet)' : 'var(--color-primary)', flexShrink: 0 }} />
                      <span style={{ color: 'var(--color-text-primary)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.student?.fullName || '—'}</span>
                      {isLeader && <span className="leader-tag">Lead</span>}
                    </div>
                  );
                })}
                {myGroup.memberships.length > 4 && (
                  <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginTop: '0.25rem' }}>+{myGroup.memberships.length - 4} more</div>
                )}
              </div>
              <a href={courseSectionPath('groups/mine', myGroup.offeringId)} className="btn-inline" style={{ marginTop: '1rem', display: 'inline-flex' }}>View group & to-dos →</a>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <h3>No group yet</h3>
              <div style={{ fontSize: '0.8125rem', color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>You haven't claimed a slot in any group for this offering.</div>
              <a href="/groups" className="btn-primary" style={{ alignSelf: 'flex-start', fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }}>Find a group →</a>
            </div>
          )}
        </div>

        <section className="ledger-panel home-dispatch-card">
          <h2>Latest updates</h2>
          {recentActivity.length ? (
            <>
              <ul className="home-updates-list">
                {recentActivity.map(item => (
                  <li key={item.id}>
                    <h3>{item.title}</h3>
                    <time dateTime={item.createdAt.toISOString()}>{courseDate.format(item.createdAt)} EAT</time>
                  </li>
                ))}
              </ul>
              <Link className="home-card-action" href="/notifications">All notifications <ChevronRight size={16} aria-hidden="true" /></Link>
            </>
          ) : <p>No recent updates.</p>}
        </section>
      </div>
    </div>
  );
}
