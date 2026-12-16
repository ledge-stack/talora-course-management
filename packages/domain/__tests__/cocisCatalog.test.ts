import {
  MAK_2026_2027_CALENDAR,
  MAK_COCIS_PROGRAMS,
  buildCocisActiveCohorts,
  collectSemester2OfferingSpecs,
  collectUniqueCocisCourseUnits,
  summarizeCocisCatalog,
} from '../src/catalogs/mak-cocis-undergraduate';

describe('Makerere CoCIS undergraduate catalog', () => {
  it('defines all 5 active SCIT and EASLIS programs with valid Day and Evening 2026/2027 cohorts', () => {
    expect(MAK_COCIS_PROGRAMS.map((p) => p.code)).toEqual(['BSCS', 'BIST', 'BSSE', 'BLIS', 'BRAM']);
    const cohorts = buildCocisActiveCohorts(2026);
    expect(cohorts).toHaveLength(32); // (3+3+4+3+3) * 2 streams (Day, Evening)
    expect(cohorts.filter((c) => c.programCode === 'BSSE' && c.stream === 'Day').map((c) => c.studyYear)).toEqual([1, 2, 3, 4]);
    expect(cohorts.filter((c) => c.programCode === 'BSSE' && c.stream === 'Evening').map((c) => c.studyYear)).toEqual([1, 2, 3, 4]);
    expect(cohorts.filter((c) => c.programCode === 'BLIS').map((c) => `${c.studyYear}:${c.stream}`)).toEqual([
      '1:Day',
      '1:Evening',
      '2:Day',
      '2:Evening',
      '3:Day',
      '3:Evening',
    ]);
    expect(cohorts.filter((c) => c.programCode === 'BRAM' && c.stream === 'Day').map((c) => c.studyYear)).toEqual([1, 2, 3]);
  });

  it('uses normalized official unit codes and has zero duplicate (year, semester, code) entries per program', () => {
    for (const program of MAK_COCIS_PROGRAMS) {
      const seen = new Set<string>();
      for (const entry of program.entries) {
        expect(entry.code).toMatch(/^[A-Z]{3,4} \d{4}$/);
        expect(entry.studyYear).toBeGreaterThanOrEqual(1);
        expect(entry.studyYear).toBeLessThanOrEqual(program.durationYears);
        expect([1, 2]).toContain(entry.semesterNumber);
        const key = `${entry.studyYear}:${entry.semesterNumber}:${entry.code}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });

  it('matches Semester 2 2026/2027 dates and keeps BLIS/BRAM transparent until official units are published', () => {
    const sem2 = MAK_2026_2027_CALENDAR.terms.find((t) => t.semesterNumber === 2);
    expect(sem2).toEqual({
      semesterNumber: 2,
      name: 'Semester 2 2026/2027',
      startDate: '2027-01-16T00:00:00.000Z',
      endDate: '2027-05-16T23:59:59.000Z',
    });

    const summary = summarizeCocisCatalog();
    expect(summary.programCount).toBe(5);
    expect(summary.unitCount).toBe(collectUniqueCocisCourseUnits().length);
    expect(summary.cohortCount).toBe(32);
    expect(summary.semester2OfferingCount).toBe(114);
    expect(summary.semester2OfferingCount).toBe(collectSemester2OfferingSpecs().length);
    expect(summary.pendingPrograms.map((p) => p.code)).toEqual(['BLIS', 'BRAM']);
  });
});
