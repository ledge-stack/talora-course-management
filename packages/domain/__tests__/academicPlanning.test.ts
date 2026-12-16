import {
  formatClassCohortName,
  formatCohortName,
  isValidStreamLabel,
  normalizeStreamLabel,
  normalizeStreamList,
  offeringCreationKey,
  offeringGenerationKey,
  selectCurriculumVersion,
  studyYearForCohort,
  validateCurriculumEntries,
} from '../src/rules/academicPlanning';

describe('academic planning rules', () => {
  it('maps a continuing intake cohort to its study year and stops at program duration', () => {
    expect(studyYearForCohort(2024, 2024, 4)).toBe(1);
    expect(studyYearForCohort(2024, 2026, 4)).toBe(3);
    expect(studyYearForCohort(2024, 2028, 4)).toBeNull();
    expect(studyYearForCohort(2025, 2024, 4)).toBeNull();
  });

  it('selects the latest curriculum version effective for an academic year', () => {
    const versions = [
      { id: 'v1', version: 1, effectiveFromYear: 2024 },
      { id: 'v2', version: 2, effectiveFromYear: 2026 },
      { id: 'v3', version: 3, effectiveFromYear: 2028 },
    ];
    expect(selectCurriculumVersion(versions, 2025)?.id).toBe('v1');
    expect(selectCurriculumVersion(versions, 2026)?.id).toBe('v2');
    expect(selectCurriculumVersion(versions, 2023)).toBeNull();
  });

  it('rejects duplicate, invalid, and out-of-plan curriculum entries', () => {
    const errors = validateCurriculumEntries([
      { courseUnitId: 'unit-1', studyYear: 1, semesterNumber: 1 },
      { courseUnitId: 'unit-1', studyYear: 1, semesterNumber: 1 },
      { courseUnitId: 'unit-2', studyYear: 5, semesterNumber: 3, minGroupSize: 10, maxGroupSize: 4 },
    ], 4, [1, 2]);
    expect(errors).toHaveLength(4);
    expect(errors.join(' ')).toContain('duplicates');
    expect(errors.join(' ')).toContain('study year');
    expect(errors.join(' ')).toContain('semester');
    expect(errors.join(' ')).toContain('group size');
  });

  it('creates a deterministic key for a generated course offering', () => {
    expect(offeringGenerationKey('year-1', 'cohort-1', 'unit-1', 'term-2'))
      .toBe('year-1:cohort-1:unit-1:term-2');
  });

  it('shares a collision-safe identity between manual and generated offerings', () => {
    expect(offeringCreationKey('unit-1', 'term-1', 'class-1')).toBe('v1:["unit-1","term-1","class-1"]');
    expect(offeringCreationKey('unit:1', 'term-1', 'class-1')).not.toBe(offeringCreationKey('unit', '1:term-1', 'class-1'));
  });

  it('normalizes and formats cohort streams cleanly', () => {
    expect(normalizeStreamLabel('  Day   A  ')).toBe('Day A');
    expect(isValidStreamLabel('')).toBe(true);
    expect(isValidStreamLabel('Evening')).toBe(true);
    expect(isValidStreamLabel('Bad<>Stream')).toBe(false);

    expect(normalizeStreamList('Day A, Day B, day a, Evening')).toEqual({
      ok: true,
      streams: ['Day A', 'Day B', 'Evening'],
    });
    expect(normalizeStreamList(['Day', 'Bad!@#'])).toEqual({
      ok: false,
      error: expect.stringContaining('1–32 characters'),
    });

    expect(formatCohortName('BSCS', 2025, 'Day A')).toBe('BSCS 2025 intake · Day A');
    expect(formatCohortName('BSCS', 2025, '')).toBe('BSCS 2025 intake');
    expect(formatClassCohortName('BSCS', 2, 2025, 'Evening')).toBe('BSCS Year 2 · Evening (2025 intake)');
    expect(formatClassCohortName('BSCS', 2, 2025, '')).toBe('BSCS Year 2 (2025 intake)');
  });
});
