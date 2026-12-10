export type NavIconKey =
  | 'dashboard'
  | 'roster'
  | 'import'
  | 'timetable'
  | 'enroll'
  | 'groups'
  | 'requests'
  | 'assignments'
  | 'materials'
  | 'announcements'
  | 'issues'
  | 'offering'
  | 'suggestions'
  | 'institution'
  | 'users'
  | 'claims'
  | 'policy'
  | 'planning'
  | 'notifications'
  | 'profile';

export type NavLinkItem = {
  href: string;
  label: string;
  iconKey: NavIconKey;
  badgeKey?: 'unread';
  keywords?: string[];
};

export type NavSection = {
  id: string;
  label: string;
  items: NavLinkItem[];
};

export type ActiveOfferingSummary = {
  id: string;
  unitCode: string;
  unitTitle: string;
  className: string;
  termName: string;
};

export const FOOTER_NAV_ITEMS: readonly NavLinkItem[] = [
  { href: '/notifications', label: 'Notifications', iconKey: 'notifications', badgeKey: 'unread' },
  { href: '/profile', label: 'Profile', iconKey: 'profile' },
];

export function getNavigationSections({
  isAdmin,
  isRep,
}: {
  isAdmin: boolean;
  isRep: boolean;
}): NavSection[] {
  if (isAdmin) {
    return [
      {
        id: 'overview',
        label: 'Overview',
        items: [
          { href: '/admin', label: 'Admin tools', iconKey: 'dashboard' },
          { href: '/', label: 'Back to Home', iconKey: 'dashboard' },
        ],
      },
      {
        id: 'institution',
        label: 'Institution',
        items: [
          { href: '/admin/institutions', label: 'Institution setup', iconKey: 'institution' },
          { href: '/admin/academic-planning', label: 'Academic planning', iconKey: 'planning' },
          { href: '/admin/users', label: 'People & roles', iconKey: 'users' },
          { href: '/admin/identifier-claims', label: 'Identifier review', iconKey: 'claims' },
          { href: '/admin/enrollment', label: 'Enrollment policy', iconKey: 'policy' },
          { href: '/curriculum-suggestions', label: 'Curriculum suggestions', iconKey: 'suggestions' },
        ],
      },
      {
        id: 'operations',
        label: 'Course operations',
        items: [
          { href: '/roster', label: 'Class roster', iconKey: 'roster' },
          { href: '/roster/import', label: 'Roster import', iconKey: 'import' },
          { href: '/groups', label: 'Groups', iconKey: 'groups' },
          { href: '/groups/requests', label: 'Group requests', iconKey: 'requests' },
          { href: '/offerings/new', label: 'Create offering', iconKey: 'offering' },
          { href: '/courses', label: 'Your courses', iconKey: 'enroll' },
          { href: '/enroll', label: 'Course enrollment', iconKey: 'enroll' },
        ],
      },
      {
        id: 'coursework',
        label: 'Coursework & updates',
        items: [
          { href: '/assignments', label: 'Assignments', iconKey: 'assignments' },
          { href: '/materials', label: 'Materials', iconKey: 'materials' },
          { href: '/timetable', label: 'Timetable', iconKey: 'timetable' },
          { href: '/announcements', label: 'Announcements', iconKey: 'announcements' },
          { href: '/issues', label: 'Class issues', iconKey: 'issues' },
        ],
      },
    ];
  }

  if (isRep) {
    return [
      {
        id: 'overview',
        label: 'Overview',
        items: [
          { href: '/class-rep', label: 'Class rep tools', iconKey: 'dashboard' },
          { href: '/', label: 'Back to Home', iconKey: 'dashboard' },
        ],
      },
      {
        id: 'people',
        label: 'People',
        items: [
          { href: '/roster', label: 'Class roster', iconKey: 'roster' },
          { href: '/roster/import', label: 'Roster import', iconKey: 'import' },
          { href: '/courses', label: 'Your courses', iconKey: 'enroll' },
          { href: '/enroll', label: 'Course enrollment', iconKey: 'enroll' },
        ],
      },
      {
        id: 'groups',
        label: 'Groups',
        items: [
          { href: '/groups', label: 'Groups', iconKey: 'groups' },
          { href: '/groups/requests', label: 'Group requests', iconKey: 'requests' },
        ],
      },
      {
        id: 'coursework',
        label: 'Coursework',
        items: [
          { href: '/assignments', label: 'Assignments', iconKey: 'assignments' },
          { href: '/materials', label: 'Materials', iconKey: 'materials' },
          { href: '/timetable', label: 'Timetable', iconKey: 'timetable' },
        ],
      },
      {
        id: 'communications',
        label: 'Communications',
        items: [
          { href: '/announcements', label: 'Announcements', iconKey: 'announcements' },
          { href: '/issues', label: 'Class issues', iconKey: 'issues' },
        ],
      },
      {
        id: 'setup',
        label: 'Course setup',
        items: [
          { href: '/offerings/new', label: 'Create offering', iconKey: 'offering' },
          { href: '/curriculum-suggestions', label: 'Curriculum suggestions', iconKey: 'suggestions' },
        ],
      },
    ];
  }

  return [
    {
      id: 'home',
      label: 'Home',
      items: [
        { href: '/', label: 'Dashboard', iconKey: 'dashboard' },
        { href: '/courses', label: 'Your courses', iconKey: 'enroll' },
        { href: '/enroll', label: 'Course enrollment', iconKey: 'enroll' },
      ],
    },
    {
      id: 'coursework',
      label: 'Coursework',
      items: [
        { href: '/assignments', label: 'Assignments', iconKey: 'assignments' },
        { href: '/materials', label: 'Materials', iconKey: 'materials' },
        { href: '/timetable', label: 'Timetable', iconKey: 'timetable' },
      ],
    },
    {
      id: 'groups',
      label: 'Groups',
      items: [
        { href: '/groups', label: 'Groups', iconKey: 'groups' },
      ],
    },
    {
      id: 'updates',
      label: 'Updates',
      items: [
        { href: '/announcements', label: 'Announcements', iconKey: 'announcements' },
        { href: '/issues', label: 'Issues', iconKey: 'issues' },
      ],
    },
  ];
}

export function isNavItemActive(pathname: string, href: string, allHrefs: string[]): boolean {
  if (pathname === href) return true;
  if (href === '/') return false;
  if (!pathname.startsWith(`${href}/`)) return false;

  // Prefer a deeper sibling navigation item when both share the same URL prefix (e.g. /groups vs /groups/requests).
  return !allHrefs.some(
    otherHref =>
      otherHref !== href &&
      otherHref.length > href.length &&
      (pathname === otherHref || pathname.startsWith(`${otherHref}/`)),
  );
}

const ROUTE_BREADCRUMBS: ReadonlyArray<{ prefix: string; section?: string; title: string }> = [
  { prefix: '/roster/import', section: 'People', title: 'Roster import' },
  { prefix: '/roster', section: 'People', title: 'Class roster' },
  { prefix: '/imports', section: 'People', title: 'Roster import' },
  { prefix: '/groups/requests', section: 'Groups', title: 'Group change requests' },
  { prefix: '/groups/mine', section: 'Groups', title: 'My group' },
  { prefix: '/groups', section: 'Groups', title: 'Groups' },
  { prefix: '/courses', section: 'Home', title: 'Your courses' },
  { prefix: '/enroll', section: 'Home', title: 'Course enrollment' },
  { prefix: '/assignments', section: 'Coursework', title: 'Assignments' },
  { prefix: '/materials', section: 'Coursework', title: 'Materials' },
  { prefix: '/timetable', section: 'Coursework', title: 'Timetable' },
  { prefix: '/announcements', section: 'Updates', title: 'Announcements' },
  { prefix: '/issues', section: 'Updates', title: 'Issues' },
  { prefix: '/notifications', section: 'Account', title: 'Notifications' },
  { prefix: '/profile', section: 'Account', title: 'Profile' },
  { prefix: '/offerings/new', section: 'Course setup', title: 'Create offering' },
  { prefix: '/curriculum-suggestions', section: 'Course setup', title: 'Curriculum suggestions' },
  { prefix: '/admin/institutions', section: 'Institution', title: 'Institution setup' },
  { prefix: '/admin/academic-planning', section: 'Institution', title: 'Academic planning' },
  { prefix: '/admin/users', section: 'Institution', title: 'People & roles' },
  { prefix: '/admin/identifier-claims', section: 'Institution', title: 'Identifier review' },
  { prefix: '/admin/enrollment', section: 'Institution', title: 'Enrollment policy' },
];

export function getWorkspaceNavigation(pathname: string, roles: { isAdmin: boolean; isRep: boolean }): NavSection[] {
  const admin = roles.isAdmin && (pathname === '/admin' || pathname.startsWith('/admin/'));
  const rep = roles.isRep && (pathname === '/class-rep' || pathname.startsWith('/class-rep/'));
  if (admin) return getNavigationSections({ isAdmin: true, isRep: false });
  if (rep) {
    return [
      { id: 'class-workspace', label: 'Class management', items: [
        { href: '/class-rep', label: 'Class rep tools', iconKey: 'roster' },
        { href: '/', label: 'Back to Home', iconKey: 'dashboard' },
      ] },
      ...getNavigationSections({ isAdmin: false, isRep: true }).filter(section => section.id === 'setup'),
    ];
  }

  const sections = getNavigationSections({ isAdmin: false, isRep: false });
  const items: NavLinkItem[] = [];
  if (roles.isRep) items.push({ href: '/class-rep', label: 'Class rep tools', iconKey: 'roster' });
  if (roles.isAdmin) items.push({ href: '/admin', label: 'Admin tools', iconKey: 'institution' });
  return items.length ? [...sections, { id: 'workspaces', label: 'Management', items }] : sections;
}

export function getRouteBreadcrumb(pathname: string): { section?: string; title: string } {
  if (!pathname || pathname === '/') {
    return { title: 'Home' };
  }
  if (pathname === '/admin') return { title: 'Admin tools' };
  if (pathname === '/class-rep') return { title: 'Class rep tools' };
  const matched = ROUTE_BREADCRUMBS.find(
    route => pathname === route.prefix || pathname.startsWith(`${route.prefix}/`),
  );
  if (matched) {
    return { section: matched.section, title: matched.title };
  }
  const segment = pathname.split('/').filter(Boolean)[0] ?? 'Home';
  const title = segment.replace(/-/g, ' ').replace(/^\w/, char => char.toUpperCase());
  return { title };
}
