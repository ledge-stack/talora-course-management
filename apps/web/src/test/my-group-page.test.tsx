import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import MyGroupPage from '../app/(dashboard)/groups/mine/page';

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-user-scope': 'synthetic-scope' }),
}));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(async () => ({ userId: 'stu-2', roles: [{ role: 'STUDENT' }] })),
}));
vi.mock('@/lib/getActiveOffering', () => ({
  resolveAuthorizedOffering: vi.fn(),
}));
vi.mock('@talora/database', () => ({
  db: {
    groupMembership: { findUnique: vi.fn() },
    groupChangeRequest: { findMany: vi.fn() },
    assignment: { findMany: vi.fn() },
    group: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

import { resolveAuthorizedOffering } from '@/lib/getActiveOffering';

const SYNTHETIC_OFFERING = {
  id: 'off-1',
  unit: { code: 'CSC2101', title: 'Synthetic Systems' },
  class: { name: 'CS-2' },
  term: { id: 'term-1', name: 'Semester 1 2026/2027' },
  minGroupSize: 3,
  maxGroupSize: 5,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolveAuthorizedOffering).mockResolvedValue(SYNTHETIC_OFFERING as never);
  vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);
  vi.mocked(db.assignment.findMany).mockResolvedValue([]);
  vi.mocked(db.group.findMany).mockResolvedValue([]);
  vi.mocked(db.user.findMany).mockResolvedValue([]);
});

describe('MyGroupPage alignment and privacy', () => {
  it('renders prioritized coursework, roll-call status, primary/secondary CTAs, and keeps personal contact private', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({
      archivedAt: null,
      group: {
        id: 'grp-1',
        name: 'Group 1',
        leaderId: 'stu-1',
        status: 'COMPLETE',
        isLocked: false,
        memberships: [
          {
            id: 'mem-1',
            studentId: 'stu-1',
            student: {
              fullName: 'Synthetic Leader',
              phoneNumber: '+256700999001',
              email: 'leader-secret@synthetic.example.test',
              studentNumber: '2500799001',
            },
          },
          {
            id: 'mem-2',
            studentId: 'stu-2',
            student: {
              fullName: 'Synthetic Member Two',
              phoneNumber: '+256700999002',
              email: 'member2-secret@synthetic.example.test',
              studentNumber: '2500799002',
            },
          },
          {
            id: 'mem-3',
            studentId: 'stu-3',
            student: {
              fullName: 'Synthetic Member Three',
              phoneNumber: '+256700999003',
              email: 'member3-secret@synthetic.example.test',
              studentNumber: '2500799003',
            },
          },
        ],
      },
    } as never);

    const past = new Date(Date.now() - 86_400_000);
    const futureSoon = new Date(Date.now() + 86_400_000);
    const futureLater = new Date(Date.now() + 3 * 86_400_000);
    const submittedAt = new Date(Date.now() - 43_200_000);

    vi.mocked(db.assignment.findMany).mockResolvedValue([
      { id: 'asg-overdue', title: 'Overdue Kernel Lab', dueDate: past, submissions: [] },
      { id: 'asg-next', title: 'Upcoming Architecture Spec', dueDate: futureSoon, submissions: [] },
      { id: 'asg-later', title: 'Final Sprint Demo', dueDate: futureLater, submissions: [] },
      {
        id: 'asg-done',
        title: 'Submitted Proposal',
        dueDate: past,
        submissions: [{ submittedAt, student: { fullName: 'Synthetic Leader' } }],
      },
    ] as never);

    const html = renderToStaticMarkup(await MyGroupPage({}));

    expect(html).toContain('Group 1');
    expect(html).toContain('Met minimum');
    expect(html).toContain('CSC2101 · CS-2 · 3 of 5 members');
    expect(html).toContain('class="my-group-browse-link"');
    expect(html).toContain('href="/groups?offering=off-1"');
    expect(html).toContain('Met minimum · 2 open');
    expect(html).toContain('3 / 5');
    expect(html).toContain('Synthetic Member Two');
    expect(html).toContain('my-group-you');

    // Overdue precedes Next deadline precedes Submission history
    const overdueIdx = html.indexOf('Overdue coursework');
    const nextIdx = html.indexOf('Next deadline');
    const laterIdx = html.indexOf('Later deadlines');
    const historyIdx = html.indexOf('Submission history');
    expect(overdueIdx).toBeGreaterThan(-1);
    expect(nextIdx).toBeGreaterThan(overdueIdx);
    expect(laterIdx).toBeGreaterThan(nextIdx);
    expect(historyIdx).toBeGreaterThan(laterIdx);

    expect(html).toContain('Open assignment');
    expect(html).toContain('btn-primary');

    // Never expose member phones, emails, or student numbers in My group markup
    expect(html).not.toContain('+256700999001');
    expect(html).not.toContain('+256700999002');
    expect(html).not.toContain('leader-secret@synthetic.example.test');
    expect(html).not.toContain('2500799001');
  });

  it('uses View submission as secondary action when only submitted work exists', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({
      archivedAt: null,
      group: {
        id: 'grp-1',
        name: 'Group 1',
        leaderId: 'stu-1',
        status: 'FORMING',
        isLocked: false,
        memberships: [{ id: 'mem-1', studentId: 'stu-1', student: { fullName: 'Synthetic Leader' } }],
      },
    } as never);
    vi.mocked(db.assignment.findMany).mockResolvedValue([
      {
        id: 'asg-done',
        title: 'Submitted Lab 1',
        dueDate: new Date(Date.now() - 86_400_000),
        submissions: [{ submittedAt: new Date(Date.now() - 43_200_000), student: { fullName: 'Synthetic Leader' } }],
      },
    ] as never);

    const html = renderToStaticMarkup(await MyGroupPage({}));
    expect(html).toContain('Latest submission');
    expect(html).toContain('View submission');
    expect(html).toContain('class="btn-secondary min-h-[44px]"');
    expect(html).toContain('Needs 2 more for minimum');
  });

  it('renders Schedule-aligned empty state with Open assignments link when there are zero assignments', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue({
      archivedAt: null,
      group: {
        id: 'grp-2',
        name: 'Group 2',
        leaderId: 'stu-1',
        status: 'FORMING',
        isLocked: false,
        memberships: [{ id: 'mem-1', studentId: 'stu-2', student: { fullName: 'Synthetic Student' } }],
      },
    } as never);
    vi.mocked(db.assignment.findMany).mockResolvedValue([]);

    const html = renderToStaticMarkup(await MyGroupPage({}));
    expect(html).toContain('No assignments posted yet');
    expect(html).toContain('Open assignments');
    expect(html).toContain('href="/assignments?offering=off-1"');
  });

  it('renders inline pending join request controls or ungrouped empty state cleanly', async () => {
    vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([
      {
        id: 'req-1',
        groupId: 'grp-3',
        targetGroupId: null,
        group: { name: 'Group 3', leaderId: 'stu-leader', status: 'FORMING', isLocked: false },
      },
    ] as never);
    vi.mocked(db.user.findMany).mockResolvedValue([{ id: 'stu-leader', fullName: 'Synthetic Group Three Lead' }] as never);

    const pendingHtml = renderToStaticMarkup(await MyGroupPage({}));
    expect(pendingHtml).toContain('CSC2101 · CS-2');
    expect(pendingHtml).toContain('Join request pending');
    expect(pendingHtml).toContain('Join Group 3 — Pending');
    expect(pendingHtml).toContain('Show leader contact');
    expect(pendingHtml).toContain('Cancel request');

    vi.mocked(db.groupChangeRequest.findMany).mockResolvedValue([]);
    const emptyHtml = renderToStaticMarkup(await MyGroupPage({}));
    expect(emptyHtml).toContain('You haven’t joined a group');
    expect(emptyHtml).toContain('Find a group');
    expect(emptyHtml).toContain('href="/groups?offering=off-1"');
  });
});
