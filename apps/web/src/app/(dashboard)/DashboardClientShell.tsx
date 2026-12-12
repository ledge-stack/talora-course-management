'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import CommandPalette from '../../components/CommandPalette';
import './workspace-shell.css';
import { getRouteBreadcrumb, type ActiveOfferingSummary } from '@/lib/navigation';

export default function DashboardClientShell({
  sidebarContent,
  topbarContent,
  courseSwitcher,
  canAccessRoster,
  isAdmin = false,
  isRep,
  activeOfferingSummary = null,
  userInitials = 'U',
  homeGreeting = 'Welcome to Talora',
  children,
}: {
  sidebarContent: React.ReactNode;
  topbarContent: React.ReactNode;
  courseSwitcher?: React.ReactNode;
  canAccessRoster: boolean;
  isAdmin?: boolean;
  isRep?: boolean;
  activeOfferingSummary?: ActiveOfferingSummary | null;
  userInitials?: string;
  homeGreeting?: string;
  children: React.ReactNode;
}) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(false);
  const [contextVisible, setContextVisible] = useState(true);
  const barRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname() || '/';
  const breadcrumb = getRouteBreadcrumb(pathname);
  const isCoursesArea = pathname === '/courses' || pathname.startsWith('/courses/');
  const isManagementLanding = pathname === '/class-rep' || pathname === '/admin';
  const isHome = pathname === '/';
  const isGroups = pathname === '/groups' || pathname === '/groups/mine';
  const isGroupsArea = isGroups || pathname.startsWith('/groups/');
  const isClassRep = pathname === '/class-rep';
  const isSchedule = pathname === '/timetable';
  const mobileTitle = pathname.startsWith('/courses/') ? 'Course details'
    : pathname === '/notifications' ? 'Inbox' : isSchedule ? 'Schedule' : breadcrumb.title;
  const needsInlineCourseSwitcher = /^\/(assignments|materials|groups|announcements|issues|roster)(\/|$)/.test(pathname);
  const isProfile = pathname === '/profile';
  const resolvedRep = isRep ?? canAccessRoster;

  useEffect(() => {
    setIsSidebarOpen(false);
    setContextVisible(true);
    barRef.current?.querySelector('details[open]')?.removeAttribute('open');
  }, [pathname]);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1025px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setIsSidebarOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!isSidebarOpen) return;
    sidebarRef.current?.querySelector<HTMLElement>('.sidebar-mobile-close, .sidebar-nav a')?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSidebarOpen(false);
        requestAnimationFrame(() => toggleRef.current?.focus());
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isSidebarOpen]);

  useEffect(() => {
    setDesktopExpanded(localStorage.getItem('talora-sidebar-expanded') === 'true');
  }, []);

  const closeSidebar = () => {
    setIsSidebarOpen(false);
    requestAnimationFrame(() => toggleRef.current?.focus());
  };

  return (
    <div className={`workspace-shell${isHome ? " workspace-home" : ""}${isGroups ? " workspace-groups" : ""}${isSchedule ? " workspace-schedule" : ""}${isClassRep ? " workspace-class-rep" : ""}${isCoursesArea || isManagementLanding || isProfile ? " workspace-courses" : ""}${desktopExpanded ? " workspace-sidebar-expanded" : ""}`} style={{ display: 'flex', minHeight: '100dvh', background: 'var(--color-bg-base)' }}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <CommandPalette
        canAccessRoster={canAccessRoster}
        isAdmin={isAdmin}
        isRep={resolvedRep}
      />

      {isSidebarOpen && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(4px)',
            zIndex: 40,
          }}
          onClick={closeSidebar}
        />
      )}

      <aside
        id="primary-sidebar"
        ref={sidebarRef}
        className={`ledger-sidebar${isSidebarOpen ? ' open' : ''}`}
      >
        <div className="sidebar-mobile-header">
          <button
            type="button"
            className="sidebar-mobile-close btn-ghost"
            onClick={closeSidebar}
            aria-label="Close navigation"
            style={{ minWidth: '44px', minHeight: '44px', gap: '0.375rem', padding: '0 0.75rem' }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
            <span style={{ fontSize: '0.8125rem' }}>Close</span>
          </button>
        </div>
        <button type="button" className="workspace-desktop-sidebar-toggle" aria-controls="primary-sidebar"
          aria-expanded={desktopExpanded} aria-label={desktopExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          onClick={() => {
            const next = !desktopExpanded;
            setDesktopExpanded(next);
            localStorage.setItem('talora-sidebar-expanded', String(next));
          }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
          </svg>
          <span>Collapse sidebar</span>
        </button>
        {sidebarContent}
      </aside>

      <main
        id="main-content"
        tabIndex={-1}
        inert={isSidebarOpen ? true : undefined}
        className="with-sidebar"
        style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: '100dvh' }}
      >
        {!isGroups && <div className={`workspace-context${contextVisible ? '' : ' collapsed'}`}>
          <header id="workspace-context-panel" ref={barRef} className="ledger-topbar" hidden={!isHome && !contextVisible}
            onKeyDown={event => {
              const details = event.currentTarget.querySelector<HTMLDetailsElement>('details[open]');
              if (event.key === 'Escape' && details) {
                details.open = false;
                details.querySelector('summary')?.focus();
              }
            }}>
            {isHome ? <h1 className="workspace-home-greeting">{homeGreeting}</h1> : <div className="workspace-context-label">
            <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
              <span
                className="mobile-hidden"
                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-muted)', letterSpacing: '0.04em' }}
              >
                Talora
              </span>
              {breadcrumb.section && (
                <>
                  <span className="mobile-hidden" aria-hidden="true" style={{ color: 'var(--border-strong)', fontSize: '0.75rem' }}>
                    /
                  </span>
                  <span
                    className="mobile-hidden"
                    style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                  >
                    {breadcrumb.section}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="mobile-hidden" style={{ color: 'var(--border-strong)', fontSize: '0.75rem' }}>
                /
              </span>
              <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                {breadcrumb.title}
              </span>
            </nav>

            {activeOfferingSummary && !isCoursesArea && !isManagementLanding && !isProfile && (
              <span
                className="badge badge-subtle"
                title={`${activeOfferingSummary.unitCode} — ${activeOfferingSummary.unitTitle} · ${activeOfferingSummary.className} · ${activeOfferingSummary.termName}`}
                style={{ maxWidth: 'min(100%, 24rem)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {activeOfferingSummary.unitCode} · {activeOfferingSummary.termName}
              </span>
            )}
          </div>}

            <div className="workspace-context-actions">
              {!isHome && <span className="workspace-mobile-context-title">{mobileTitle}</span>}
              {courseSwitcher}
              {topbarContent}
            </div>
          </header>
          {!isHome && <button type="button" className="workspace-context-toggle"
            aria-expanded={contextVisible} aria-controls="workspace-context-panel"
            aria-label={contextVisible ? 'Hide context bar' : 'Show context bar'}
            onClick={() => setContextVisible(visible => !visible)}>
            {!contextVisible && <span>Talora · {userInitials} Profile</span>}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={contextVisible ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
            </svg>
          </button>}
        </div>}

        <div className="content-wrapper" style={{ flex: 1, padding: '1.5rem 2rem' }}>
          {isGroups && (
            <header ref={barRef} className="workspace-groups-header" onKeyDown={event => {
              const account = event.currentTarget.querySelector<HTMLDetailsElement>('.workspace-account[open]');
              if (event.key === 'Escape' && account) {
                account.open = false;
                account.querySelector('summary')?.focus();
              }
            }}>
              <h1>{breadcrumb.title}</h1>
              {topbarContent}
              {courseSwitcher}
            </header>
          )}
          {!isGroups && needsInlineCourseSwitcher && courseSwitcher && (
            <div className="workspace-inline-course-controls">{courseSwitcher}</div>
          )}
          {children}
        </div>
      </main>

      <nav className="workspace-mobile-nav" aria-label="Quick navigation" aria-hidden={isSidebarOpen || undefined} inert={isSidebarOpen || undefined}>
        {[
          { href: '/', label: 'Home', icon: 'M3 10l9-7 9 7v10H3z M9 20v-6h6v6' },
          { href: '/courses', label: 'Courses', icon: 'M4 4h16v16H4z M8 8h8m-8 4h8m-8 4h4' },
          { href: '/timetable', label: 'Schedule', icon: 'M4 6h16v14H4z M8 3v6m8-6v6M4 11h16' },
          { href: '/notifications', label: 'Inbox', icon: 'M4 5h16v14H4z M4 13h5l1 2h4l1-2h5' },
        ].map(({ href, label, icon }) => (
          <Link key={href} href={href} aria-current={(pathname === href || (href === '/courses' && (isCoursesArea || isGroupsArea || pathname === '/enroll'))) ? 'page' : undefined}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d={icon}/></svg>
            {label}
          </Link>
        ))}
        <button ref={toggleRef} type="button" onClick={() => setIsSidebarOpen(true)}
          aria-label="Open navigation" aria-expanded={isSidebarOpen} aria-controls="primary-sidebar">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          More
        </button>
      </nav>
    </div>
  );
}
