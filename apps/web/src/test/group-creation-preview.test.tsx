import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { db } from '@talora/database';
import { canViewOffering, loadCurrentScope } from '@/lib/authorization';
import { createGroupWithNextNumber } from '@/lib/group-membership';
import CreateGroupModal from '../app/(dashboard)/groups/CreateGroupModal';
import { POST as createGroupRoute } from '../app/api/v1/offerings/[id]/groups/route';

vi.mock('@/components/ui/Modal', () => ({
  Modal: ({
    title,
    description,
    children,
  }: {
    title: string;
    description?: string;
    children: React.ReactNode;
  }) => (
    <section role="dialog" aria-label={title}>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {children}
    </section>
  ),
}));
vi.mock('@/lib/authorization', () => ({
  loadCurrentScope: vi.fn(),
  canViewOffering: vi.fn(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));
vi.mock('@/lib/api-logging', () => ({
  logApiError: vi.fn(),
}));
vi.mock('@/lib/group-membership', () => ({
  createGroupWithNextNumber: vi.fn(),
  GroupCreationStateConflict: class GroupCreationStateConflict extends Error {},
}));
vi.mock('@talora/database', () => ({
  db: {
    courseOffering: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    groupMembership: { findUnique: vi.fn() },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadCurrentScope).mockResolvedValue({
    userId: 'student-1',
    roles: [{ role: 'STUDENT' }],
  } as never);
  vi.mocked(canViewOffering).mockResolvedValue(true);
  vi.mocked(db.courseOffering.findUnique).mockResolvedValue({
    id: 'off-1',
    classId: 'class-1',
  } as never);
  vi.mocked(db.enrollment.findUnique).mockResolvedValue({ id: 'enr-1' } as never);
  vi.mocked(db.groupMembership.findUnique).mockResolvedValue(null);
  vi.mocked(createGroupWithNextNumber).mockResolvedValue({
    id: 'grp-4',
    sequenceNumber: 4,
    name: 'Synthetic Study Team',
    isOpen: false,
  } as never);
});

describe('group creation sequence preview and optional name/visibility payload', () => {
  it('renders sequential Group N preview, non-reuse notice, optional display name, and join access controls', () => {
    const html = renderToStaticMarkup(
      <CreateGroupModal
        offeringId="off-1"
        nextGroupSequence={4}
        offeringLabel="Semester 1 · CSC2100 — Systems · BSCS Year 2"
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain('Create a new group');
    expect(html).toContain('Assigned number: Group 4');
    expect(html).toContain('never reused, even if a group is archived');
    expect(html).toContain('Display name (optional)');
    expect(html).toContain('placeholder="Group 4 (optional)"');
    expect(html).toContain('Join access');
    expect(html).toContain('Closed · Request only');
  });

  it('passes validated optional displayName and isOpen on POST /api/v1/offerings/[id]/groups and rejects invalid input', async () => {
    const okRes = await createGroupRoute(
      new Request('https://talora.test/api/v1/offerings/off-1/groups', {
        method: 'POST',
        headers: { 'x-user-scope': 'synthetic-scope', 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: '  Synthetic Study Team ', isOpen: false }),
      }),
      { params: Promise.resolve({ id: 'off-1' }) },
    );

    expect(okRes.status).toBe(201);
    expect(createGroupWithNextNumber).toHaveBeenCalledWith('off-1', 'student-1', {
      addLeaderAsMember: true,
      displayName: 'Synthetic Study Team',
      isOpen: false,
    });

    const tooLongRes = await createGroupRoute(
      new Request('https://talora.test/api/v1/offerings/off-1/groups', {
        method: 'POST',
        headers: { 'x-user-scope': 'synthetic-scope', 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: 'x'.repeat(61) }),
      }),
      { params: Promise.resolve({ id: 'off-1' }) },
    );
    expect(tooLongRes.status).toBe(400);

    const emptyBodyRes = await createGroupRoute(
      new Request('https://talora.test/api/v1/offerings/off-1/groups', {
        method: 'POST',
        headers: { 'x-user-scope': 'synthetic-scope' },
      }),
      { params: Promise.resolve({ id: 'off-1' }) },
    );
    expect(emptyBodyRes.status).toBe(201);
  });
});
