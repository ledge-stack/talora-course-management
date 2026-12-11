'use client';

import { UsersRound } from 'lucide-react';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  FOOTER_NAV_ITEMS,
  getWorkspaceNavigation,
  isNavItemActive,
  type ActiveOfferingSummary,
  type NavIconKey,
} from '@/lib/navigation';

function renderIcon(key: NavIconKey) {
  switch (key) {
    case 'dashboard':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />
          <rect x="14" y="14" width="7" height="7" rx="1" />
        </svg>
      );
    case 'class-rep':
      return <UsersRound size={17} aria-hidden="true" />;
    case 'roster':
    case 'users':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <circle cx="3" cy="6" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="3" cy="12" r="1.5" fill="currentColor" stroke="none" />
          <circle cx="3" cy="18" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'import':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
      );
    case 'timetable':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'enroll':
    case 'offering':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <line x1="12" y1="8" x2="12" y2="14" />
          <line x1="9" y1="11" x2="15" y2="11" />
        </svg>
      );
    case 'groups':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="9" cy="7" r="4" />
          <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          <path d="M21 21v-2a4 4 0 0 0-3-3.87" />
        </svg>
      );
    case 'requests':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="17 1 21 5 17 9" />
          <path d="M3 11V9a4 4 0 0 1 4-4h14" />
          <polyline points="7 23 3 19 7 15" />
          <path d="M21 13v2a4 4 0 0 1-4 4H3" />
        </svg>
      );
    case 'assignments':
    case 'materials':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      );
    case 'announcements':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
      );
    case 'issues':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <circle cx="12" cy="16" r="0.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'notifications':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case 'profile':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      );
    case 'institution':
    case 'planning':
    case 'suggestions':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      );
    case 'claims':
    case 'policy':
      return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
      );
  }
}

function NavItem({
  href,
  iconKey,
  label,
  badge,
  allHrefs,
}: {
  href: string;
  iconKey: NavIconKey;
  label: string;
  badge?: number;
  allHrefs: string[];
}) {
  const pathname = usePathname() || '/';
  const active = isNavItemActive(pathname, href, allHrefs);

  return (
    <Link
      href={href}
      className={`nav-item${active ? ' active' : ''}`}
      title={label}
      aria-current={active ? 'page' : undefined}
    >
      <span className="nav-item-icon">{renderIcon(iconKey)}</span>
      <span className="nav-item-label">{label}</span>
      {badge && badge > 0 ? <span className="nav-badge">{badge}</span> : null}
    </Link>
  );
}

function SidebarThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <button
        type="button"
        className="nav-item"
        disabled
        aria-label="Theme toggle loading"
        style={{ width: '100%', minHeight: '44px', background: 'transparent', border: 'none', textAlign: 'left', padding: 0 }}
      >
        <span className="nav-item-icon" aria-hidden="true" />
        <span className="nav-item-label">Theme</span>
      </button>
    );
  }

  const isLight = resolvedTheme === 'light';

  return (
    <button
      type="button"
      className="nav-item"
      onClick={() => setTheme(isLight ? 'dark' : 'light')}
      title={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
      aria-label={isLight ? 'Switch to dark theme' : 'Switch to light theme'}
      style={{ width: '100%', minHeight: '44px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}
    >
      <span className="nav-item-icon">
        {isLight ? (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="5" />
            <line x1="12" y1="1" x2="12" y2="3" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
            <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
            <line x1="1" y1="12" x2="3" y2="12" />
            <line x1="21" y1="12" x2="23" y2="12" />
            <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
            <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
          </svg>
        ) : (
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        )}
      </span>
      <span className="nav-item-label">{isLight ? 'Dark theme' : 'Light theme'}</span>
    </button>
  );
}

export default function SidebarNav({
  userRole = 'Student',
  isAdmin,
  isRep,
  unreadCount = 0,
  userName = '',
  userInitials = 'U',
  courseContext = '',
  activeOfferingSummary = null,
}: {
  userRole?: string;
  isAdmin?: boolean;
  isRep?: boolean;
  unreadCount?: number;
  userName?: string;
  userInitials?: string;
  courseContext?: string;
  activeOfferingSummary?: ActiveOfferingSummary | null;
}) {
  const resolvedAdmin = isAdmin ?? userRole.toLowerCase().includes('admin');
  const resolvedRep = isRep ?? userRole.toLowerCase().includes('representative');

  const roleLabel = resolvedAdmin ? 'Admin' : resolvedRep ? 'Rep' : 'Student';
  const sections = getWorkspaceNavigation(usePathname() || '/', { isAdmin: resolvedAdmin, isRep: resolvedRep });
  const allHrefs = [
    ...sections.flatMap(section => section.items.map(item => item.href)),
    ...FOOTER_NAV_ITEMS.map(item => item.href),
  ];

  return (
    <>
      <div className="sidebar-stamp" aria-label="Talora">
        <span className="sidebar-stamp-letter" aria-hidden="true">T</span>
        <span className="sidebar-stamp-wordmark" aria-hidden="true">alora</span>
      </div>

      <nav className="sidebar-nav" aria-label="Primary">
        {sections.map((section, index) => (
          <React.Fragment key={section.id}>
            {index > 0 && <div className="nav-section-break" />}
            <span className="nav-section-label">{section.label}</span>
            {section.items.map(item => (
              <NavItem
                key={item.href}
                href={item.href}
                iconKey={item.iconKey}
                label={item.label}
                badge={item.badgeKey === 'unread' ? unreadCount : undefined}
                allHrefs={allHrefs}
              />
            ))}
          </React.Fragment>
        ))}

        {(activeOfferingSummary || courseContext) && (
          <div className="sidebar-context" style={{ marginTop: '0.375rem' }}>
            <div className="sidebar-context-inner">
              <div className="sidebar-context-icon" aria-hidden="true">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
              </div>
              <div className="sidebar-context-text">
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.625rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-text-muted)' }}>
                  Active offering
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--color-text-secondary)',
                    fontWeight: 500,
                    lineHeight: 1.35,
                    maxWidth: '165px',
                    overflowWrap: 'anywhere',
                    whiteSpace: 'normal',
                  }}
                >
                  {activeOfferingSummary
                    ? `${activeOfferingSummary.unitCode} — ${activeOfferingSummary.unitTitle}`
                    : courseContext}
                </span>
                {activeOfferingSummary && (
                  <span
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--color-text-muted)',
                      lineHeight: 1.3,
                      maxWidth: '165px',
                      overflowWrap: 'anywhere',
                      whiteSpace: 'normal',
                    }}
                  >
                    {activeOfferingSummary.className} · {activeOfferingSummary.termName}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </nav>

      <div style={{ padding: '0.375rem 0', borderTop: '1px solid var(--border-subtle)' }}>
        {FOOTER_NAV_ITEMS.map(item => (
          <NavItem
            key={item.href}
            href={item.href}
            iconKey={item.iconKey}
            label={item.label}
            badge={item.badgeKey === 'unread' ? unreadCount : undefined}
            allHrefs={allHrefs}
          />
        ))}
        <SidebarThemeToggle />
      </div>

      <div className="sidebar-signoff">
        <div className="signoff-avatar">
          <div className="signoff-avatar-inner">{userInitials}</div>
        </div>
        <div className="signoff-text">
          <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-text-primary)', lineHeight: 1.2 }}>{userName}</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.625rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--color-text-muted)', marginTop: '0.1rem' }}>
            {roleLabel}
          </span>
        </div>
      </div>
    </>
  );
}
