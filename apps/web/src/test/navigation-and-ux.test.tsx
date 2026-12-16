import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FOOTER_NAV_ITEMS,
  getNavigationSections,
  getRouteBreadcrumb,
  getTopbarConfig,
  getWorkspaceNavigation,
  isNavItemActive,
  type ActiveOfferingSummary,
} from '@/lib/navigation';
import SidebarNav from '../app/(dashboard)/SidebarNav';
import DashboardClientShell from '../app/(dashboard)/DashboardClientShell';
import CourseSwitcher from '../components/CourseSwitcher';
import AccountMenu, { submitAccountLogout } from '../components/AccountMenu';

const mockPathname = vi.hoisted(() => vi.fn(() => '/'));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => mockPathname(),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock('next-themes', () => ({
  useTheme: () => ({
    resolvedTheme: 'dark',
    setTheme: vi.fn(),
  }),
}));
vi.mock('../components/CommandPalette', () => ({
  default: () => null,
}));

function parseThemeTokens(css: string, blockSelector: ':root' | "[data-theme='light']"): Record<string, string> {
  const escaped = blockSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm'));
  if (!match) {
    throw new Error(`Could not find token block ${blockSelector}`);
  }
  const tokens: Record<string, string> = {};
  const lineRegex = /--([a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let entry: RegExpExecArray | null;
  while ((entry = lineRegex.exec(match[1])) !== null) {
    tokens[`--${entry[1]}`] = entry[2].trim();
  }
  return tokens;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map(offset => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const SAMPLE_OFFERING: ActiveOfferingSummary = {
  id: 'off-1',
  unitCode: 'CSC2100',
  unitTitle: 'Very Long Distributed Systems Engineering Title',
  className: 'BSCS Year 2 Day Stream Cohort A',
  termName: 'Semester 1 2026/2027',
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPathname.mockReturnValue('/');
});

describe('role navigation, offering context, accessibility landmarks, and WCAG AA tokens', () => {
  it('groups menus by role task model without exposing unauthorized admin/rep links to students', () => {
    const studentSections = getNavigationSections({ isAdmin: false, isRep: false });
    const studentHrefs = studentSections.flatMap(s => s.items.map(i => i.href));
    expect(studentSections.map(s => s.label)).toEqual(['Home', 'Coursework', 'Groups', 'Updates']);
    expect(studentHrefs).not.toContain('/roster');
    expect(studentHrefs).not.toContain('/admin/academic-planning');
    expect(studentHrefs).not.toContain('/groups/requests');

    const repSections = getNavigationSections({ isAdmin: false, isRep: true });
    const repHrefs = repSections.flatMap(s => s.items.map(i => i.href));
    expect(repSections.map(s => s.label)).toEqual([
      'Overview',
      'People',
      'Groups',
      'Coursework',
      'Communications',
      'Course setup',
    ]);
    expect(repHrefs).toContain('/roster');
    expect(repHrefs).toContain('/groups/requests');
    expect(repHrefs).toContain('/curriculum-suggestions');
    expect(repHrefs).not.toContain('/admin/academic-planning');

    const adminSections = getNavigationSections({ isAdmin: true, isRep: false });
    const adminHrefs = adminSections.flatMap(s => s.items.map(i => i.href));
    expect(adminSections.map(s => s.label)).toEqual([
      'Overview',
      'Institution',
      'Course operations',
      'Coursework & updates',
    ]);
    expect(adminHrefs).toContain('/admin/academic-planning');
    expect(adminHrefs).toContain('/admin/institutions');
    expect(adminHrefs).toContain('/roster');
  });

  it('highlights deepest matching route prefix cleanly for aria-current and builds readable breadcrumbs', () => {
    const allHrefs = ['/roster', '/roster/import', '/groups', '/groups/requests', '/assignments'];

    expect(isNavItemActive('/groups/requests', '/groups/requests', allHrefs)).toBe(true);
    expect(isNavItemActive('/groups/requests', '/groups', allHrefs)).toBe(false);
    expect(isNavItemActive('/roster/import', '/roster', allHrefs)).toBe(false);
    expect(isNavItemActive('/assignments/asg-123', '/assignments', allHrefs)).toBe(true);
    expect(isNavItemActive('/enroll', '/', allHrefs)).toBe(false);

    expect(getRouteBreadcrumb('/')).toEqual({ title: 'Home' });
    expect(getRouteBreadcrumb('/groups/requests')).toEqual({ section: 'Groups', title: 'Group change requests' });
    expect(getRouteBreadcrumb('/admin/academic-planning')).toEqual({ section: 'Institution', title: 'Academic planning' });
    expect(getRouteBreadcrumb('/assignments/asg-1')).toEqual({ section: 'Coursework', title: 'Assignments' });
  });

  it('renders SidebarNav with semantic sections, notifications badge, clickable profile footer, inline theme toggle, and aria-current="page"', () => {
    mockPathname.mockReturnValue('/class-rep');

    const repHtml = renderToStaticMarkup(
      <SidebarNav
        isAdmin={false}
        isRep={true}
        userName="Synthetic Rep"
        userInitials="SR"
        unreadCount={3}
        activeOfferingSummary={SAMPLE_OFFERING}
      />,
    );

    expect(repHtml).toContain('Class rep tools');
    expect(repHtml).toContain('href="/"');
    expect(repHtml).toContain('href="/class-rep"');
    expect(repHtml).toContain('aria-current="page"');
    expect(repHtml).toContain('Notifications');
    expect(repHtml).toContain('>3<');
    expect(repHtml).toContain('href="/profile"');
    expect(repHtml).toContain('Synthetic Rep');
    expect(repHtml).toContain('>Rep<');
    expect(repHtml).toContain('sidebar-theme-btn');
    expect(repHtml).toContain('aria-label="Theme toggle loading"');
    expect(repHtml).not.toContain('Active offering');
    expect(repHtml).not.toContain('nav-section-break');
    expect(repHtml).not.toContain('href="/admin/academic-planning"');

    mockPathname.mockReturnValue('/');
    const studentHtml = renderToStaticMarkup(
      <SidebarNav
        isAdmin={false}
        isRep={false}
        userName="Synthetic Student"
        userInitials="SS"
        activeOfferingSummary={SAMPLE_OFFERING}
      />,
    );
    expect(studentHtml).toContain('Course enrollment');
    expect(studentHtml).not.toContain('Class roster');
    expect(studentHtml).not.toContain('Institution setup');
  });

  it('renders DashboardClientShell, CourseSwitcher, and AccountMenu with context-aware topbar modes and accessibility landmarks', () => {
    mockPathname.mockReturnValue('/groups/requests');

    const sampleOfferings = [
      {
        id: 'off-1',
        unit: { code: 'CSC2100', title: 'Systems' },
        class: { name: 'BSCS Year 2' },
        term: { id: 'term-1', name: 'Semester 1 2026/2027', startDate: '2026-08-01T00:00:00Z', endDate: '2026-12-31T00:00:00Z' },
      },
    ];

    const shellHtml = renderToStaticMarkup(
      <DashboardClientShell
        canAccessRoster={true}
        isRep={true}
        isAdmin={false}
        activeOfferingSummary={SAMPLE_OFFERING}
        sidebarContent={<div>Nav content</div>}
        topbarContent={
          <AccountMenu
            userName="Synthetic Student"
            userInitials="SS"
            userRole="Class representative"
            isRep={true}
            isAdmin={false}
            unreadCount={2}
          />
        }
        courseSwitcher={
          <CourseSwitcher
            activeOfferingId="off-1"
            asOf="2026-12-08T12:00:00Z"
            availableOfferings={sampleOfferings}
          />
        }
      >
        <p>Page body</p>
      </DashboardClientShell>,
    );

    expect(shellHtml).toContain('class="skip-link"');
    expect(shellHtml).toContain('href="#main-content"');
    expect(shellHtml).toContain('id="main-content"');
    expect(shellHtml).toContain('id="workspace-context-panel"');
    expect(shellHtml).toContain('data-mode="offering"');
    expect(shellHtml).toContain('aria-label="Breadcrumb"');
    expect(shellHtml).toContain('href="/groups"');
    expect(shellHtml).toContain('Group change requests');
    expect(shellHtml).toContain('aria-label="Talora home"');
    expect(shellHtml).toContain('aria-label="Expand sidebar"');
    expect(shellHtml).toContain('aria-label="Close navigation"');
    expect(shellHtml).toContain('aria-controls="primary-sidebar"');
    expect(shellHtml).toContain('aria-label="Search pages and commands"');
    expect(shellHtml).toContain('aria-label="Profile and settings"');
    expect(shellHtml).toContain('>SS<');
    expect(shellHtml).toContain('aria-label="Current course offering"');
    expect(shellHtml).toContain('aria-label="Semester"');
    expect(shellHtml).toContain('Semester 1 2026/2027 · Current');
    expect(shellHtml).not.toContain('Hide context bar');
    expect(shellHtml).not.toContain('badge badge-subtle');
    expect(shellHtml).toContain('aria-label="Quick navigation"');
    expect(shellHtml).toContain('CSC2100 · Systems · BSCS Year 2 · Semester 1 2026/2027');

    // Global routes omit course & semester switchers completely
    mockPathname.mockReturnValue('/enroll');
    const enrollHtml = renderToStaticMarkup(
      <DashboardClientShell
        canAccessRoster={false}
        sidebarContent={null}
        topbarContent={<AccountMenu userName="Student" userInitials="ST" userRole="Student" isRep={false} isAdmin={false} />}
        courseSwitcher={<CourseSwitcher activeOfferingId="off-1" asOf="2026-12-08T12:00:00Z" availableOfferings={sampleOfferings} />}
      >
        <p>Enroll</p>
      </DashboardClientShell>,
    );
    expect(enrollHtml).toContain('data-mode="global"');
    expect(enrollHtml).toContain('Course enrollment');
    expect(enrollHtml).not.toContain('workspace-topbar-switcher');
    expect(enrollHtml).not.toContain('aria-label="Current course offering"');
    expect(enrollHtml).not.toContain('aria-label="Semester"');

    // Timetable renders Semester switcher only (no course offering selector)
    mockPathname.mockReturnValue('/timetable');
    const timetableHtml = renderToStaticMarkup(
      <DashboardClientShell
        canAccessRoster={false}
        sidebarContent={null}
        topbarContent={null}
        courseSwitcher={<CourseSwitcher activeOfferingId="off-1" asOf="2026-12-08T12:00:00Z" availableOfferings={sampleOfferings} />}
      >
        <p>Timetable</p>
      </DashboardClientShell>,
    );
    expect(timetableHtml).toContain('data-mode="semester"');
    expect(timetableHtml).toContain('aria-label="Semester"');
    expect(timetableHtml).not.toContain('aria-label="Current course offering"');

    // Home renders greeting h1 and omits offering switcher
    mockPathname.mockReturnValue('/');
    const homeHtml = renderToStaticMarkup(
      <DashboardClientShell
        canAccessRoster={false}
        sidebarContent={null}
        topbarContent={null}
        homeGreeting="Welcome back, Felix"
        courseSwitcher={<CourseSwitcher activeOfferingId="off-1" personalOfferingIds={['off-1']} asOf="2026-12-08T12:00:00Z" availableOfferings={sampleOfferings} />}
      >
        <p>Home</p>
      </DashboardClientShell>,
    );
    expect(homeHtml).toContain('data-mode="home"');
    expect(homeHtml).toContain('<h1 class="workspace-home-greeting">Welcome back, Felix</h1>');
    expect(homeHtml).not.toContain('aria-label="Current course offering"');

    expect(getTopbarConfig('/class-rep')).toMatchObject({ mode: 'global', title: 'Class rep tools', renderTitleAsHeading: false });
    expect(getTopbarConfig('/admin/users')).toMatchObject({ mode: 'global', section: 'Admin tools', sectionHref: '/admin', title: 'People & roles' });
    expect(getTopbarConfig('/assignments/asg-1')).toMatchObject({ mode: 'offering', section: 'Assignments', sectionHref: '/assignments', title: 'Assignment details' });
  });

  it('marks Courses as the mobile destination for Groups and its subpages', () => {
    for (const pathname of ['/groups', '/groups/mine', '/groups/requests']) {
      mockPathname.mockReturnValue(pathname);
      const markup = renderToStaticMarkup(
        <DashboardClientShell sidebarContent={null} topbarContent={null} canAccessRoster={false}>
          <p>Groups content</p>
        </DashboardClientShell>,
      );
      expect(markup).toContain('href="/courses" aria-current="page"');
      expect(markup).not.toContain('href="/" aria-current="page"');
      if (pathname === '/groups') {
        expect(markup).toContain('<h1 class="workspace-topbar-heading">');
        expect(markup).toContain('>Groups<');
        expect(markup).not.toContain('Hide context bar');
      }
    }
  });

  it('enforces >= 4.5:1 WCAG AA contrast ratios across dark and light tokens and removes feTurbulence noise', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
    expect(css).not.toContain('feTurbulence');

    const dark = parseThemeTokens(css, ':root');
    const light = parseThemeTokens(css, "[data-theme='light']");

    const darkFgKeys = [
      '--color-text-primary',
      '--color-text-secondary',
      '--color-text-muted',
      '--color-primary',
      '--color-success',
      '--color-danger',
      '--color-warning',
      '--color-info',
    ];
    for (const fgKey of darkFgKeys) {
      for (const bgKey of ['--color-bg-base', '--color-bg-surface', '--color-bg-sidebar']) {
        expect(contrastRatio(dark[fgKey], dark[bgKey]), `dark ${fgKey} on ${bgKey}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio('#ffffff', dark['--color-primary-btn']), 'dark primary button white text').toBeGreaterThanOrEqual(4.5);

    const lightFgKeys = [
      '--color-text-primary',
      '--color-text-secondary',
      '--color-text-muted',
      '--color-primary',
      '--color-success',
      '--color-danger',
      '--color-warning',
      '--color-info',
    ];
    for (const fgKey of lightFgKeys) {
      for (const bgKey of ['--color-bg-base', '--color-bg-surface', '--color-bg-sidebar']) {
        expect(contrastRatio(light[fgKey], light[bgKey]), `light ${fgKey} on ${bgKey}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrastRatio('#ffffff', light['--color-primary-btn']), 'light primary button white text').toBeGreaterThanOrEqual(4.5);
  });

  it('assigns a unique iconKey to every navigation item in every role without repeating sidebar icons', () => {
    const roleCases = [
      { label: 'student', isAdmin: false, isRep: false, path: '/' },
      { label: 'rep', isAdmin: false, isRep: true, path: '/class-rep' },
      { label: 'admin', isAdmin: true, isRep: false, path: '/admin/institutions' },
    ];

    for (const roleCase of roleCases) {
      const sectionKeys = [
        ...getNavigationSections({ isAdmin: roleCase.isAdmin, isRep: roleCase.isRep }).flatMap(s => s.items.map(i => i.iconKey)),
        ...FOOTER_NAV_ITEMS.map(i => i.iconKey),
      ];
      expect(new Set(sectionKeys).size, `${roleCase.label} sections should not repeat iconKey`).toBe(sectionKeys.length);

      const workspaceKeys = [
        ...getWorkspaceNavigation(roleCase.path, { isAdmin: roleCase.isAdmin, isRep: roleCase.isRep }).flatMap(s =>
          s.items.map(i => i.iconKey),
        ),
        ...FOOTER_NAV_ITEMS.map(i => i.iconKey),
      ];
      expect(new Set(workspaceKeys).size, `${roleCase.label} workspace nav should not repeat iconKey`).toBe(
        workspaceKeys.length,
      );
    }
  });

  it('standardizes Home Ubuntu Sans typography across globals, Courses pages, and dashboard/UI components', () => {
    const globalsCss = fs.readFileSync(path.resolve(__dirname, '../app/globals.css'), 'utf8');
    const coursesCss = fs.readFileSync(path.resolve(__dirname, '../app/(dashboard)/courses/courses.css'), 'utf8');
    const materialsCss = fs.readFileSync(path.resolve(__dirname, '../app/(dashboard)/materials/materials.css'), 'utf8');

    expect(coursesCss).not.toContain('--font-display');
    expect(coursesCss).not.toMatch(/font-style:\s*italic/);
    expect(materialsCss).not.toContain('--font-display');

    const baseHeadings = globalsCss.match(/h1,\s*h2,\s*h3,\s*h4,\s*h5,\s*h6\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(baseHeadings).toContain('var(--font-sans)');
    expect(baseHeadings).not.toContain('--font-display');

    for (const selector of ['.page-header h1', '.modal-title', '.kpi-value', '.policy-table caption']) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const block = globalsCss.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
      expect(block, `${selector} should use --font-sans`).toContain('var(--font-sans)');
      expect(block, `${selector} should not use --font-display`).not.toContain('--font-display');
      expect(block, `${selector} should not be italic`).not.toMatch(/font-style:\s*italic/);
    }

    // Only the brand wordmark/stamp may use var(--font-display) / font-display.
    const scanDirs = [
      path.resolve(__dirname, '../app/(dashboard)'),
      path.resolve(__dirname, '../components'),
    ];
    const collectFiles = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? collectFiles(full) : /\.(tsx?|css)$/.test(entry.name) ? [full] : [];
      });

    for (const file of scanDirs.flatMap(collectFiles)) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(path.resolve(__dirname, '..'), file).replace(/\\/g, '/');
      if (rel === 'components/rep-invites/RepInviteClaimClient.tsx') {
        // Brand stamp ("T" and "Talora") uses var(--font-display) twice before the main heading; everything else must not.
        const beforeH1 = content.split('<h1')[0] ?? '';
        const fromH1Onward = content.slice(beforeH1.length);
        expect((beforeH1.match(/var\(--font-display\)|\bfont-display\b/g) ?? []).length).toBeLessThanOrEqual(2);
        expect(fromH1Onward, `${rel} non-brand content must not use font-display`).not.toMatch(/var\(--font-display\)|\bfont-display\b/);
        continue;
      }
      expect(content, `${rel} must not use --font-display or font-display`).not.toMatch(/var\(--font-display\)|\bfont-display\b/);
    }
  });

  it('renders a persistent logout form outside the AccountMenu portal and submits via helper', () => {
    const html = renderToStaticMarkup(
      <AccountMenu
        userName="Synthetic Student"
        userInitials="SS"
        userRole="Student"
        isRep={false}
        isAdmin={false}
      />,
    );

    expect(html).toContain('action="/api/v1/auth/logout"');
    expect(html).toContain('method="POST"');

    const submit = vi.fn();
    expect(submitAccountLogout({ submit })).toBe(true);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submitAccountLogout(null)).toBe(false);
  });

  it('exposes the full Administration section in the sidebar for dual-role Admin + Rep users on admin routes', () => {
    const onAdminHome = getWorkspaceNavigation('/admin', { isAdmin: true, isRep: true });
    const adminSection = onAdminHome.find(section => section.id === 'administration');
    const managementSection = onAdminHome.find(section => section.id === 'workspaces');

    expect(managementSection?.items.map(i => i.href)).toEqual(['/class-rep', '/admin']);
    expect(adminSection?.label).toBe('Administration');
    expect(adminSection?.items.map(i => i.href)).toEqual([
      '/admin/institutions',
      '/admin/academic-planning',
      '/admin/users',
      '/admin/identifier-claims',
      '/admin/enrollment',
      '/curriculum-suggestions',
    ]);

    const adminAllIcons = onAdminHome.flatMap(section => section.items.map(item => item.iconKey));
    expect(new Set(adminAllIcons).size).toBe(adminAllIcons.length);

    const onStudentHome = getWorkspaceNavigation('/', { isAdmin: true, isRep: true });
    expect(onStudentHome.some(section => section.id === 'administration')).toBe(false);
    expect(onStudentHome.find(section => section.id === 'workspaces')?.items.map(i => i.href)).toEqual([
      '/class-rep',
      '/admin',
    ]);
  });
});
