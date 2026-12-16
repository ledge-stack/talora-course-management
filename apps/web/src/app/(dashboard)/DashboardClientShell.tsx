'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Search } from 'lucide-react';
import CommandPalette from '../../components/CommandPalette';
import './workspace-shell.css';
import { getTopbarConfig, type ActiveOfferingSummary } from '@/lib/navigation';

export default function DashboardClientShell({
  sidebarContent,
  topbarContent,
  courseSwitcher,
  canAccessRoster,
  isAdmin = false,
  isRep,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  activeOfferingSummary = null,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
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
  const [commandOpen, setCommandOpen] = useState(false);
  const barRef = useRef<HTMLElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname() || '/';
  const topbar = getTopbarConfig(pathname);
  const isCoursesArea = pathname === '/courses' || pathname.startsWith('/courses/');
  const isHome = topbar.mode === 'home';
  const isGroups = pathname === '/groups' || pathname === '/groups/mine';
  const isGroupsArea = isGroups || pathname.startsWith('/groups/');
  const isSchedule = topbar.mode === 'semester';
  const resolvedRep = isRep ?? canAccessRoster;

  useEffect(() => {
    setIsSidebarOpen(false);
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
    <div
      className={`workspace-shell${isHome ? ' workspace-home' : ''}${isGroups ? ' workspace-groups' : ''}${isSchedule ? ' workspace-schedule' : ''}${desktopExpanded ? ' workspace-sidebar-expanded' : ''}`}
      style={{ display: 'flex', minHeight: '100dvh', background: 'var(--color-bg-base)' }}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <CommandPalette
        canAccessRoster={canAccessRoster}
        isAdmin={isAdmin}
        isRep={resolvedRep}
        open={commandOpen}
        onOpenChange={setCommandOpen}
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
        <button
          type="button"
          className="workspace-desktop-sidebar-toggle"
          aria-controls="primary-sidebar"
          aria-expanded={desktopExpanded}
          aria-label={desktopExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          onClick={() => {
            const next = !desktopExpanded;
            setDesktopExpanded(next);
            localStorage.setItem('talora-sidebar-expanded', String(next));
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M9 4v16" />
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
        <header
          id="workspace-context-panel"
          ref={barRef}
          className="workspace-topbar"
          data-mode={topbar.mode}
        >
          <div className="workspace-topbar-lead">
            {isHome ? (
              <h1 className="workspace-home-greeting">{homeGreeting}</h1>
            ) : (
              <nav aria-label="Breadcrumb" className="workspace-breadcrumb">
                {topbar.section && (
                  <>
                    {topbar.sectionHref ? (
                      <Link href={topbar.sectionHref} className="workspace-breadcrumb-section workspace-breadcrumb-link">
                        {topbar.section}
                      </Link>
                    ) : (
                      <span className="workspace-breadcrumb-section">{topbar.section}</span>
                    )}
                    <span aria-hidden="true" className="workspace-breadcrumb-sep">
                      /
                    </span>
                  </>
                )}
                {topbar.renderTitleAsHeading ? (
                  <h1 className="workspace-topbar-heading">
                    <span className="workspace-title-desktop">{topbar.title}</span>
                    <span className="workspace-title-mobile">{topbar.mobileTitle}</span>
                  </h1>
                ) : (
                  <span className="workspace-breadcrumb-current" aria-current="page">
                    <span className="workspace-title-desktop">{topbar.title}</span>
                    <span className="workspace-title-mobile">{topbar.mobileTitle}</span>
                  </span>
                )}
              </nav>
            )}
          </div>

          {topbar.mode !== 'global' && courseSwitcher && (
            <div className="workspace-topbar-switcher">{courseSwitcher}</div>
          )}

          <div className="workspace-topbar-actions">
            <button
              type="button"
              className="workspace-search-trigger"
              aria-label="Search pages and commands"
              onClick={() => setCommandOpen(true)}
            >
              <Search size={15} strokeWidth={1.75} aria-hidden="true" />
              <span className="workspace-search-label">Search</span>
              <kbd className="workspace-search-kbd">Ctrl K</kbd>
            </button>
            {topbarContent}
          </div>
        </header>

        <div className="content-wrapper" style={{ flex: 1, padding: '1.5rem 2rem' }}>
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
          <Link
            key={href}
            href={href}
            aria-current={pathname === href || (href === '/courses' && (isCoursesArea || isGroupsArea || pathname === '/enroll')) ? 'page' : undefined}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <path d={icon} />
            </svg>
            {label}
          </Link>
        ))}
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setIsSidebarOpen(true)}
          aria-label="Open navigation"
          aria-expanded={isSidebarOpen}
          aria-controls="primary-sidebar"
        >
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          More
        </button>
      </nav>
    </div>
  );
}
