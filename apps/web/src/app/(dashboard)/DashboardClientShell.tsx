'use client';

import React, { useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import CommandPalette from '../../components/CommandPalette';
import { getRouteBreadcrumb, type ActiveOfferingSummary } from '@/lib/navigation';

export default function DashboardClientShell({
  sidebarContent,
  topbarContent,
  canAccessRoster,
  isAdmin = false,
  isRep,
  activeOfferingSummary = null,
  children,
}: {
  sidebarContent: React.ReactNode;
  topbarContent: React.ReactNode;
  canAccessRoster: boolean;
  isAdmin?: boolean;
  isRep?: boolean;
  activeOfferingSummary?: ActiveOfferingSummary | null;
  children: React.ReactNode;
}) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname() || '/';
  const breadcrumb = getRouteBreadcrumb(pathname);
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

  const closeSidebar = () => {
    setIsSidebarOpen(false);
    requestAnimationFrame(() => toggleRef.current?.focus());
  };

  return (
    <div style={{ display: 'flex', minHeight: '100dvh', background: 'var(--color-bg-base)' }}>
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
        {sidebarContent}
      </aside>

      <main
        id="main-content"
        tabIndex={-1}
        inert={isSidebarOpen ? true : undefined}
        className="with-sidebar"
        style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: '100dvh' }}
      >
        <header className="ledger-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flexWrap: 'wrap' }}>
            <button
              ref={toggleRef}
              type="button"
              className="btn-ghost"
              style={{ minWidth: '44px', minHeight: '44px', padding: '0.375rem', display: 'none' }}
              id="sidebar-toggle"
              onClick={() => setIsSidebarOpen(true)}
              aria-label="Open navigation"
              aria-expanded={isSidebarOpen}
              aria-controls="primary-sidebar"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="3" y1="8" x2="21" y2="8" />
                <line x1="3" y1="16" x2="21" y2="16" />
              </svg>
            </button>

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

            {activeOfferingSummary && (
              <span
                className="badge badge-subtle"
                title={`${activeOfferingSummary.unitCode} — ${activeOfferingSummary.unitTitle} · ${activeOfferingSummary.className} · ${activeOfferingSummary.termName}`}
                style={{ maxWidth: 'min(100%, 24rem)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {activeOfferingSummary.unitCode} · {activeOfferingSummary.termName}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            {topbarContent}
          </div>
        </header>

        <div className="content-wrapper" style={{ flex: 1, padding: '1.5rem 2rem' }}>
          {children}
        </div>
      </main>

      <style>{`
        @media (max-width: 1024px) {
          #sidebar-toggle { display: flex !important; }
        }
      `}</style>
    </div>
  );
}
