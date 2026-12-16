'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';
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
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <span className="nav-item-icon">
        <NavIcon iconKey={iconKey} size={17} />
        {badge && badge > 0 ? <span className="nav-icon-dot" aria-hidden="true" /> : null}
      </span>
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
        className="sidebar-theme-btn"
        disabled
        aria-label="Theme toggle loading"
      >
        <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
    );
  }

  const isLight = resolvedTheme === 'light';
  const label = isLight ? 'Switch to dark theme' : 'Switch to light theme';

  return (
    <button
      type="button"
      className="sidebar-theme-btn"
      onClick={() => setTheme(isLight ? 'dark' : 'light')}
      title={label}
      aria-label={label}
    >
      {isLight ? (
        <Moon size={16} strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Sun size={16} strokeWidth={1.75} aria-hidden="true" />
      )}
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
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  courseContext = '',
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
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
  const pathname = usePathname() || '/';
  const resolvedAdmin = isAdmin ?? userRole.toLowerCase().includes('admin');
  const resolvedRep = isRep ?? userRole.toLowerCase().includes('representative');

  const roleLabel = resolvedAdmin ? 'Admin' : resolvedRep ? 'Rep' : 'Student';
  const sections = getWorkspaceNavigation(pathname, { isAdmin: resolvedAdmin, isRep: resolvedRep });
  const allHrefs = [
    ...sections.flatMap(section => section.items.map(item => item.href)),
    ...FOOTER_NAV_ITEMS.map(item => item.href),
  ];

  const profileActive = isNavItemActive(pathname, '/profile', allHrefs);

  return (
    <>
      <nav className="sidebar-nav" aria-label="Primary">
        {sections.map(section => (
          <React.Fragment key={section.id}>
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
      </nav>

      <div className="sidebar-footer">
        <NavItem
          href="/notifications"
          iconKey="notifications"
          label="Notifications"
          badge={unreadCount}
          allHrefs={allHrefs}
        />

        <div className="sidebar-user-row">
          <Link
            href="/profile"
            className={`sidebar-profile-link${profileActive ? ' active' : ''}`}
            aria-current={profileActive ? 'page' : undefined}
            aria-label={`${userName || 'Profile'} (${roleLabel})`}
            title={`${userName || 'Profile'} — Profile & settings`}
          >
            <div className="signoff-avatar">
              <div className="signoff-avatar-inner">{userInitials}</div>
            </div>
            <div className="signoff-text">
              <span className="signoff-name">{userName}</span>
              <span className="signoff-role">{roleLabel}</span>
            </div>
          </Link>
          <SidebarThemeToggle />
        </div>
      </div>
    </>
  );
}
