import { describe, expect, it } from 'vitest';
import { enrollmentRequiresApproval, initialEnrollmentStatus } from '../lib/enrollment-policy';

describe('enrollment policy', () => {
  it('inherits the institution default when an offering has no override', () => {
    expect(enrollmentRequiresApproval(false, null)).toBe(false);
    expect(enrollmentRequiresApproval(true, null)).toBe(true);
  });

  it('uses the offering override when one is set', () => {
    expect(enrollmentRequiresApproval(true, false)).toBe(false);
    expect(enrollmentRequiresApproval(false, true)).toBe(true);
  });

  it('accepts enrollments by default and marks approval-required enrollments pending', () => {
    expect(initialEnrollmentStatus(enrollmentRequiresApproval(false, null))).toBe('ACTIVE');
    expect(initialEnrollmentStatus(enrollmentRequiresApproval(true, null))).toBe('PENDING');
  });
});
