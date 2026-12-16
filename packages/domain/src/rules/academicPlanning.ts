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

const STREAM_LABEL_REGEX = /^[A-Za-z0-9][A-Za-z0-9 /&()-]{0,31}$/;

/** Trims and collapses internal whitespace for a stream label ("Day", "Evening", "Day A"). */
export function normalizeStreamLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** Validates an optional or explicit stream label (empty string allowed for legacy/single-stream cohorts). */
export function isValidStreamLabel(value: string): boolean {
  const normalized = normalizeStreamLabel(value);
  return normalized === '' || STREAM_LABEL_REGEX.test(normalized);
}

/** Parses an array or comma-separated list of default streams, deduplicating case-insensitively. */
export function normalizeStreamList(values: unknown): { ok: true; streams: string[] } | { ok: false; error: string } {
  const rawItems: string[] = [];
  if (values == null) {
    return { ok: true, streams: [] };
  }
  if (typeof values === 'string') {
    for (const part of values.split(',')) {
      const normalized = normalizeStreamLabel(part);
      if (normalized) rawItems.push(normalized);
    }
  } else if (Array.isArray(values)) {
    for (const item of values) {
      if (typeof item !== 'string') {
        return { ok: false, error: 'Each stream must be a text label (e.g. Day, Evening, Day A).' };
      }
      const normalized = normalizeStreamLabel(item);
      if (normalized) rawItems.push(normalized);
    }
  } else {
    return { ok: false, error: 'Default streams must be a comma-separated string or list of stream names.' };
  }

  const seen = new Set<string>();
  const streams: string[] = [];
  for (const item of rawItems) {
    if (!STREAM_LABEL_REGEX.test(item)) {
      return {
        ok: false,
        error: 'Stream labels may be 1–32 characters using letters, numbers, spaces, /, &, (), or -.',
      };
    }
    const lower = item.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      streams.push(item);
    }
  }

  if (streams.length > 12) {
    return { ok: false, error: 'Specify at most 12 default streams per program.' };
  }
  return { ok: true, streams };
}

export function formatCohortName(programCode: string, intakeYear: number, stream?: string | null): string {
  const normalizedStream = stream ? normalizeStreamLabel(stream) : '';
  return normalizedStream
    ? `${programCode} ${intakeYear} intake · ${normalizedStream}`
    : `${programCode} ${intakeYear} intake`;
}

export function formatClassCohortName(
  programCode: string,
  studyYear: number,
  intakeYear: number,
  stream?: string | null,
): string {
  const normalizedStream = stream ? normalizeStreamLabel(stream) : '';
  return normalizedStream
    ? `${programCode} Year ${studyYear} · ${normalizedStream} (${intakeYear} intake)`
    : `${programCode} Year ${studyYear} (${intakeYear} intake)`;
}
