import { describe, expect, it } from 'vitest';
import { isSchoolEmailAddress } from '../lib/school-email';

describe('school email domain matching', () => {
  it('matches configured institutional domains case-insensitively', () => {
    expect(isSchoolEmailAddress('Student@Students.MAK.ac.ug', ['students.mak.ac.ug'])).toBe(true);
    expect(isSchoolEmailAddress('student@students.mak.ac.ug', ['@students.mak.ac.ug'])).toBe(true);
  });

  it('does not accept lookalike domain suffixes or personal email domains', () => {
    expect(isSchoolEmailAddress('student@notstudents.mak.ac.ug', ['students.mak.ac.ug'])).toBe(false);
    expect(isSchoolEmailAddress('student@example.com', ['students.mak.ac.ug'])).toBe(false);
  });
});
