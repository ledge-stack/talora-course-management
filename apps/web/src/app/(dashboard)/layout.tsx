import { loadCurrentScope } from '@/lib/authorization';
import React from 'react';
import { headers } from 'next/headers';
import SidebarNav from './SidebarNav';
import CourseSwitcher from '../../components/CourseSwitcher';
import DashboardClientShell from './DashboardClientShell';
import PhoneOnboardingModal from './PhoneOnboardingModal';
import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';
import type { ActiveOfferingSummary } from '@/lib/navigation';
import { ThemeToggle } from '@/components/ThemeToggle';
import Link from 'next/link';
import { logError } from '@talora/observability';

export const metadata = {
  title: 'Talora — Class & Group Coordination Platform',
  description: 'API-first university class coordination, group formation, and submission management platform.',
};

type SwitcherOffering = {
  id: string;
  unit: { title: string; code: string };
  class: { name: string };
  term: { id: string; name: string; startDate: string; endDate: string };
};

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let userInitials = 'U';
  let userName = 'Unknown User';
  let userRole = 'Student';
  let isAdmin = false;
  let isRep = false;
  let canAccessRoster = false;
  let unreadCount = 0;
  let userNeedsOnboarding = false;
  let currentUserId = '';
  let currentPhoneNumber = '';
  let acceptedTerms = false;

  const personalOfferingIds: string[] = [];
  const availableOfferings: SwitcherOffering[] = [];
  let activeOfferingId: string | null = null;
  const scopeHeader = (await headers()).get('x-user-scope');

  if (scopeHeader) {
    try {
      const payload = await loadCurrentScope(scopeHeader);
      isAdmin = payload.roles.some(role => role.role === 'PLATFORM_ADMIN');
      isRep = payload.roles.some(role => role.role === 'STUDENT') &&
        payload.roles.some(role => role.role === 'CLASS_REPRESENTATIVE' && role.classId);
      canAccessRoster = isAdmin || isRep;

      const { db } = await import('@talora/database');
      const user = await db.user.findUnique({ where: { id: payload.userId } });
      if (user) {
        currentUserId = user.id;
        currentPhoneNumber = user.phoneNumber || '';
        acceptedTerms = user.acceptedTerms;
        userNeedsOnboarding = !user.phoneNumber || !user.phoneVerifiedAt || !user.acceptedTerms;
        userName = user.fullName;
        userInitials = user.fullName
          .split(' ')
          .filter(Boolean)
          .map(n => n[0])
          .join('')
          .substring(0, 2)
          .toUpperCase() || 'U';

        const topRole =
          payload.roles.find(r => r.role === 'PLATFORM_ADMIN') ||
          payload.roles.find(r => r.role === 'CLASS_REPRESENTATIVE') ||
          payload.roles[0];

        userRole = topRole?.role?.replace('_', ' ')?.toLowerCase() || 'Student';
        unreadCount = await db.notification.count({
          where: { userId: user.id, isRead: false, deliveryStatus: 'DELIVERED' },
        });

        const canShowStudentCourses = !!user.schoolEmailVerifiedAt && !!user.phoneVerifiedAt;

        const enrollments =
          canShowStudentCourses && user.institutionId
            ? await db.enrollment.findMany({
                where: { studentId: user.id, status: 'ACTIVE', offering: { term: { institutionId: user.institutionId } } },
                include: { offering: { include: { unit: true, class: true, term: true } } },
              })
            : [];
        for (const e of enrollments) {
          personalOfferingIds.push(e.offering.id);
          availableOfferings.push({
            id: e.offering.id,
            unit: { title: e.offering.unit.title, code: e.offering.unit.code },
            class: { name: e.offering.class.name },
            term: { id: e.offering.term.id, name: e.offering.term.name, startDate: e.offering.term.startDate.toISOString(), endDate: e.offering.term.endDate.toISOString() },
          });
        }

        const repClassIds = payload.roles.filter(r => r.role === 'CLASS_REPRESENTATIVE' && r.classId).map(r => r.classId!);
        if (user.institutionId && (repClassIds.length || isAdmin)) {
          const managed = await db.courseOffering.findMany({
            where: {
              term: { institutionId: user.institutionId },
              ...(isAdmin ? {} : { classId: { in: repClassIds } }),
            },
            include: { unit: true, class: true, term: true },
            orderBy: { createdAt: 'desc' },
            take: 100,
          });
          for (const o of managed) {
            if (!availableOfferings.some(existing => existing.id === o.id)) {
              availableOfferings.push({
                id: o.id,
                unit: { title: o.unit.title, code: o.unit.code },
                class: { name: o.class.name },
                term: { id: o.term.id, name: o.term.name, startDate: o.term.startDate.toISOString(), endDate: o.term.endDate.toISOString() },
              });
            }
          }
        }
        const active = await resolveAuthorizedOffering(payload);
        activeOfferingId = active?.id ?? null;
        if (active && active.term.institutionId === user.institutionId && !availableOfferings.some(item => item.id === active.id)) {
          availableOfferings.push({
            id: active.id,
            unit: { title: active.unit.title, code: active.unit.code },
            class: { name: active.class.name },
            term: { id: active.term.id, name: active.term.name, startDate: active.term.startDate.toISOString(), endDate: active.term.endDate.toISOString() },
          });
        }
      }
    } catch (e) {
      logError('Failed to load dashboard shell layout', e, { module: 'Dashboard', action: 'SSR_LAYOUT' });
    }
  }

  const activeOffering = availableOfferings.find(o => o.id === activeOfferingId);
  const activeOfferingSummary: ActiveOfferingSummary | null = activeOffering
    ? {
        id: activeOffering.id,
        unitCode: activeOffering.unit.code,
        unitTitle: activeOffering.unit.title,
        className: activeOffering.class.name,
        termName: activeOffering.term.name,
      }
    : null;

  const courseContext = activeOfferingSummary
    ? `${activeOfferingSummary.unitCode} — ${activeOfferingSummary.unitTitle} · ${activeOfferingSummary.className} · ${activeOfferingSummary.termName}`
    : '';

  const sidebarContent = (
    <SidebarNav
      userRole={userRole}
      isAdmin={isAdmin}
      isRep={isRep}
      unreadCount={unreadCount}
      userName={userName}
      userInitials={userInitials}
      courseContext={courseContext}
      activeOfferingSummary={activeOfferingSummary}
    />
  );

  const courseSwitcher = (
    <React.Suspense fallback={null}>
      <CourseSwitcher personalOfferingIds={personalOfferingIds} availableOfferings={availableOfferings}
      activeOfferingId={activeOfferingId} asOf={new Date().toISOString()} />
    </React.Suspense>
  );
  const topbarContent = (
      <details className="workspace-account">
        <summary aria-label="Profile and settings"><span aria-hidden="true">{userInitials}</span><span className="workspace-account-label">Profile</span></summary>
        <div className="workspace-account-panel">
          <div className="workspace-account-name">{userName}</div>
          <Link className="btn-secondary" href="/profile">Profile and settings</Link>
          {isRep && <Link className="btn-secondary" href="/class-rep">Class rep tools</Link>}
          {isAdmin && <Link className="btn-secondary" href="/admin">Admin tools</Link>}
          <ThemeToggle />
          <form action="/api/v1/auth/logout" method="POST">
            <button type="submit" className="btn-secondary">Log out</button>
          </form>
        </div>
      </details>
  );

  if (userNeedsOnboarding) {
    return (
      <div className="flex min-h-[100dvh] w-full items-center justify-center overflow-y-auto bg-bg-base p-4">
        <PhoneOnboardingModal userId={currentUserId} initialPhoneNumber={currentPhoneNumber} termsAlreadyAccepted={acceptedTerms} />
      </div>
    );
  }

  return (
    <DashboardClientShell
      sidebarContent={sidebarContent}
      topbarContent={topbarContent}
      courseSwitcher={courseSwitcher}
      homeGreeting={currentUserId ? `Welcome back, ${userName.trim().split(/\s+/)[0]}` : 'Welcome to Talora'}
      userInitials={userInitials}
      canAccessRoster={canAccessRoster}
      isAdmin={isAdmin}
      isRep={isRep}
      activeOfferingSummary={activeOfferingSummary}
    >
      {children}
    </DashboardClientShell>
  );
}
