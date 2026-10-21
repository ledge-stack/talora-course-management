export interface CurriculumEntryInput {
  courseUnitId: string;
  studyYear: number;
  semesterNumber: number;
  minGroupSize?: number;
  maxGroupSize?: number;
}

export interface CurriculumVersionCandidate {
  id: string;
  version: number;
  effectiveFromYear: number;
}

export function studyYearForCohort(intakeYear: number, academicYear: number, durationYears: number): number | null {
  if (![intakeYear, academicYear, durationYears].every(Number.isInteger) || durationYears < 1 || academicYear < intakeYear) return null;
  const studyYear = academicYear - intakeYear + 1;
  return studyYear <= durationYears ? studyYear : null;
}

export function selectCurriculumVersion<T extends CurriculumVersionCandidate>(versions: T[], academicYear: number): T | null {
  return versions
    .filter(version => version.effectiveFromYear <= academicYear)
    .sort((a, b) => b.effectiveFromYear - a.effectiveFromYear || b.version - a.version)[0] ?? null;
}

export function validateCurriculumEntries(
  entries: CurriculumEntryInput[],
  durationYears: number,
  semesterNumbers: number[],
): string[] {
  const errors: string[] = [];
  if (!entries.length) errors.push('Add at least one course unit to the curriculum plan.');
  const allowedSemesters = new Set(semesterNumbers);
  const seen = new Set<string>();

  entries.forEach((entry, index) => {
    const row = index + 1;
    if (!entry.courseUnitId.trim()) errors.push(`Plan row ${row} must select a course unit.`);
    if (!Number.isInteger(entry.studyYear) || entry.studyYear < 1 || entry.studyYear > durationYears)
      errors.push(`Plan row ${row} has a study year outside the program duration.`);
    if (!Number.isInteger(entry.semesterNumber) || !allowedSemesters.has(entry.semesterNumber))
      errors.push(`Plan row ${row} uses a semester that is not configured for the academic year.`);
    const min = entry.minGroupSize ?? 5;
    const max = entry.maxGroupSize ?? 10;
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min)
      errors.push(`Plan row ${row} must have a valid group size range.`);

    const key = `${entry.courseUnitId}:${entry.studyYear}:${entry.semesterNumber}`;
    if (seen.has(key)) errors.push(`Plan row ${row} duplicates a course unit, study year, and semester.`);
    seen.add(key);
  });
  return errors;
}

export function offeringGenerationKey(academicYearId: string, cohortId: string, courseUnitId: string, termId: string): string {
  return `${academicYearId}:${cohortId}:${courseUnitId}:${termId}`;
}

export function offeringCreationKey(courseUnitId: string, termId: string, classId: string): string {
  return `v1:${JSON.stringify([courseUnitId, termId, classId])}`;
}
