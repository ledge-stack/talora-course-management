import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { cookies, headers } from 'next/headers';
import SidebarNav from './SidebarNav';
import CourseSwitcher from '../../components/CourseSwitcher';
import DashboardClientShell from './DashboardClientShell';
import PhoneOnboardingModal from './PhoneOnboardingModal';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import { logError } from '@talora/observability';

export const metadata = {
  title: 'Talora — Class & Group Coordination Platform',
  description: 'API-first university class coordination, group formation, and submission management platform.',
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const token = (await cookies()).get('talora_token')?.value;
  let userInitials = 'U';
  let userName = 'Unknown User';
  let userRole = 'Student';
  let canAccessRoster = false;
  let unreadCount = 0;
  let userNeedsOnboarding = false;
  let currentUserId = '';
  let currentPhoneNumber = '';
  let acceptedTerms = false;

  let availableOfferings: any[] = [];
  let activeOfferingId: string | null = null;
  const scopeHeader = (await headers()).get('x-user-scope');

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      canAccessRoster = payload.roles.some(role => role.role === 'PLATFORM_ADMIN' || role.role === 'CLASS_REPRESENTATIVE');
      const { db } = await import('@talora/database');
      const user = await db.user.findUnique({ where: { id: payload.userId } });
      if (user) {
        currentUserId = user.id;
        currentPhoneNumber = user.phoneNumber || '';
        acceptedTerms = user.acceptedTerms;
        userNeedsOnboarding = !user.phoneNumber || !user.phoneVerifiedAt || !user.acceptedTerms;
        userName = user.fullName;
        userInitials = user.fullName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
        
        // Prioritize showing the highest role
        const topRole = payload.roles.find((r: any) => r.role === 'PLATFORM_ADMIN') 
                     || payload.roles.find((r: any) => r.role === 'CLASS_REPRESENTATIVE') 
                     || payload.roles[0];
                     
        userRole = topRole?.role?.replace('_', ' ')?.toLowerCase() || 'Student';
        unreadCount = await db.notification.count({
          where: { userId: user.id, isRead: false, deliveryStatus: 'DELIVERED' },
        });

        // Fetch available offerings for this user
        // We look at their enrollments
        const canShowStudentCourses = !!user.schoolEmailVerifiedAt && !!user.phoneVerifiedAt;
        const isOperationalRole = payload.roles.some(role => role.role === 'PLATFORM_ADMIN' || role.role === 'CLASS_REPRESENTATIVE');
        const enrollments = canShowStudentCourses || isOperationalRole ? await db.enrollment.findMany({
          where: { studentId: user.id, status: 'ACTIVE' },
          include: { offering: { include: { unit: true, class: true, term: true } } }
        }) : [];
        availableOfferings = enrollments.map(e => ({
          id: e.offering.id,
          unit: { title: e.offering.unit.title, code: e.offering.unit.code },
          class: { name: e.offering.class.name },
          term: { name: e.offering.term.name },
        }));

        // Representatives need assigned courses even if they have no enrollment.
        // Keep the course switcher scoped to this institution and assigned class.
        const repClassIds = payload.roles.filter(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId).map(r => r.classId!);
        if (repClassIds.length || payload.roles.some(r => r.role === 'PLATFORM_ADMIN')) {
          const managed = await db.courseOffering.findMany({
            where: { term: { institutionId: user.institutionId },
              ...(payload.roles.some(r => r.role === 'PLATFORM_ADMIN') ? {} : { classId: { in: repClassIds } }) },
            include: { unit: true, class: true, term: true }, orderBy: { createdAt: 'desc' }, take: 100,
          });
          for (const o of managed) if (!availableOfferings.some((existing: any) => existing.id === o.id))
            availableOfferings.push({ id: o.id, unit: { title: o.unit.title, code: o.unit.code }, class: { name: o.class.name }, term: { name: o.term.name } });
        }
        activeOfferingId = (await resolveAuthorizedOffering(payload))?.id ?? null;
      }
    } catch (e) {
      logError('Failed to load dashboard shell layout', e, { module: 'Dashboard', action: 'SSR_LAYOUT' });
    }
  }

  // Build course context label for sidebar
  const activeOffering = availableOfferings.find((o: any) => o.id === activeOfferingId);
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
        <button type="submit" aria-label="Log out" className="logout-btn" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6875rem', letterSpacing: '0.06em', textTransform: 'uppercase', minWidth: '44px', minHeight: '44px', padding: '0.375rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-strong)', background: 'transparent', color: 'var(--color-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
          <span className="mobile-hidden">Log out</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
        </button>
      </form>
    </>
  );

  if (userNeedsOnboarding) {
    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center overflow-y-auto bg-bg-base p-4">
        <PhoneOnboardingModal userId={currentUserId} initialPhoneNumber={currentPhoneNumber} termsAlreadyAccepted={acceptedTerms} />
      </div>
    );
  }

  return (
    <DashboardClientShell sidebarContent={sidebarContent} topbarContent={topbarContent} canAccessRoster={canAccessRoster}>
      {children}
    </DashboardClientShell>
  );
}
