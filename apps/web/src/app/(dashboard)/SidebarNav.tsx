'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { NavIcon } from '@/components/NavIcon';
import {
  FOOTER_NAV_ITEMS,
  getWorkspaceNavigation,
  isNavItemActive,
  type ActiveOfferingSummary,
  type NavIconKey,
} from '@/lib/navigation';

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
      <span className="nav-item-icon"><NavIcon iconKey={iconKey} size={17} /></span>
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
