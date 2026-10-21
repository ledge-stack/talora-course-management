import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { cookies, headers } from 'next/headers';
import SidebarNav from './SidebarNav';
import CourseSwitcher from '../../components/CourseSwitcher';
import DashboardClientShell from './DashboardClientShell';
import PhoneOnboardingModal from './PhoneOnboardingModal';
import type { AcademicTerm, ClassCohort, CourseOffering, CourseUnit } from '@talora/database';

type OfferingWithRelations = CourseOffering & {
  unit: CourseUnit;
  class: ClassCohort;
  term: AcademicTerm;
};

export const metadata = {
  title: 'Talora — Class & Group Coordination Platform',
  description: 'API-first university class coordination, group formation, and submission management platform.',
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const token = cookies().get('talora_token')?.value;
  let userInitials = 'U';
  let userName = 'Unknown User';
  let userRole = 'Student';
  let unreadCount = 0;
  let userNeedsOnboarding = false;
  let currentUserId = '';

  let availableOfferings: OfferingWithRelations[] = [];
  const activeOfferingId: string | null = cookies().get('active_offering_id')?.value || null;
  const scopeHeader = headers().get('x-user-scope');

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      const { db } = await import('@talora/database');
      const user = await db.user.findUnique({ where: { id: payload.userId } });
      if (user) {
        currentUserId = user.id;
        userNeedsOnboarding = !user.phoneNumber || !user.acceptedTerms;
        userName = user.fullName;
        userInitials = user.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
        
        // Prioritize showing the highest role
        const topRole = payload.roles.find(r => r.role === 'PLATFORM_ADMIN')
                     || payload.roles.find(r => r.role === 'CLASS_REPRESENTATIVE')
                     || payload.roles[0];
                     
        userRole = topRole?.role?.replace('_', ' ')?.toLowerCase() || 'Student';
        unreadCount = await db.notification.count({ where: { userId: user.id, isRead: false } });

        const isPlatformAdmin = payload.roles.some(role => role.role === 'PLATFORM_ADMIN');
        const representativeClassIds = payload.roles.flatMap(role =>
          role.role === 'CLASS_REPRESENTATIVE' && role.classId ? [role.classId] : []
        );

        if (isPlatformAdmin) {
          availableOfferings = await db.courseOffering.findMany({
            where: { term: { institutionId: user.institutionId } },
            include: { unit: true, class: true, term: true },
            orderBy: [{ term: { startDate: 'desc' } }, { unit: { code: 'asc' } }],
          });
        } else if (representativeClassIds.length > 0) {
          availableOfferings = await db.courseOffering.findMany({
            where: {
              classId: { in: representativeClassIds },
              term: { institutionId: user.institutionId },
            },
            include: { unit: true, class: true, term: true },
            orderBy: [{ term: { startDate: 'desc' } }, { unit: { code: 'asc' } }],
          });
        } else {
          const enrollments = await db.enrollment.findMany({
            where: { studentId: user.id },
            include: { offering: { include: { unit: true, class: true, term: true } } },
            orderBy: { createdAt: 'desc' },
          });
          availableOfferings = enrollments.map(e => e.offering);
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  // Build course context label for sidebar
  const activeOffering = availableOfferings.find(offering => offering.id === activeOfferingId) || availableOfferings[0];
  const courseContext = activeOffering
    ? `${activeOffering.class?.name} · ${activeOffering.unit?.title}`
    : '';

  const sidebarContent = (
    <SidebarNav
      userRole={userRole}
      unreadCount={unreadCount}
      userName={userName}
      userInitials={userInitials}
      courseContext={courseContext}
    />
  );

  const topbarContent = (
    <>
      <CourseSwitcher availableOfferings={availableOfferings} activeOfferingId={activeOfferingId} />
      <form action="/api/v1/auth/logout" method="POST">
        <button type="submit" className="logout-btn" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '0.375rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span className="mobile-hidden">Log out</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
        </button>
      </form>
    </>
  );

  if (userNeedsOnboarding) {
    return (
      <div className="flex h-screen bg-bg-base overflow-hidden w-full items-center justify-center">
        <PhoneOnboardingModal userId={currentUserId} />
      </div>
    );
  }

  return (
    <DashboardClientShell sidebarContent={sidebarContent} topbarContent={topbarContent}>
      {children}
    </DashboardClientShell>
  );
}
