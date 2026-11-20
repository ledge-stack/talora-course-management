import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { describeEnrollmentState } from '@/lib/activation-state';
import EnrollPage from '../app/(dashboard)/enroll/page';

describe('enrollment participation states and limited-access messaging', () => {
  it('describes all five enrollment states with explicit denial/removal reasons and reapplication rules', () => {
    const active = describeEnrollmentState('ACTIVE', null, false, false);
    expect(active.label).toBe('Enrolled');
    expect(active.badgeClass).toBe('badge-success');
    expect(active.withdrawConsequence).toContain('active group access');

    const pending = describeEnrollmentState('PENDING', null, false, true);
    expect(pending.label).toBe('Pending approval');
    expect(pending.badgeClass).toBe('badge-warning');
    expect(pending.withdrawConsequence).toContain('Cancelling withdraws this request');
    expect(pending.withdrawConsequence).toContain('enroll again');

    const pendingAfterRemoval = describeEnrollmentState('PENDING', null, true, false);
    expect(pendingAfterRemoval.withdrawConsequence).toContain('keeps the requirement for representative approval');

    const denied = describeEnrollmentState('DENIED', 'Class roster verification required', true, false);
    expect(denied.label).toBe('Denied');
    expect(denied.badgeClass).toBe('badge-danger');
    expect(denied.detail).toContain('Request denied: Class roster verification required');
    expect(denied.nextRule).toContain('Approval is required after a previous denial or removal');

    const removed = describeEnrollmentState('REMOVED', 'Transferred to evening stream', true, false);
    expect(removed.label).toBe('Removed');
    expect(removed.badgeClass).toBe('badge-danger');
    expect(removed.detail).toContain('Removed by a representative or administrator: Transferred to evening stream');
    expect(removed.nextRule).toContain('Approval is required after a previous denial or removal');

    const withdrawn = describeEnrollmentState('WITHDRAWN', null, false, false);
    expect(withdrawn.label).toBe('Withdrawn');
    expect(withdrawn.badgeClass).toBe('badge-subtle');
    expect(withdrawn.nextRule).toContain('accepted automatically');
  });

  it('renders an accessible enrollment page explaining personal-email enrollment vs private course data gating', () => {
    const markup = renderToStaticMarkup(<EnrollPage />);

    expect(markup).toContain('<h1');
    expect(markup).toContain('href="/profile"');
    expect(markup).toContain('Loading your courses');
    expect(markup).toContain('aria-live="polite"');
  });
});
