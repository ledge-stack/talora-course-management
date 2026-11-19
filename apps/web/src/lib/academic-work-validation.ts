export const ISSUE_CATEGORIES = ['ACADEMIC', 'ADMINISTRATIVE', 'FACILITY', 'OTHER'] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const ISSUE_STATUSES = ['OPEN', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const ALLOWED_ISSUE_TRANSITIONS: Record<IssueStatus, readonly IssueStatus[]> = {
  OPEN: ['TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  TRIAGED: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'],
  IN_PROGRESS: ['TRIAGED', 'RESOLVED', 'REJECTED'],
  RESOLVED: [],
  REJECTED: [],
};

export const ASSIGNMENT_TYPES = ['HOMEWORK', 'PROJECT', 'QUIZ', 'EXAM'] as const;
export type AssignmentType = (typeof ASSIGNMENT_TYPES)[number];

export type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function parsePositiveInt(raw: string | null, fallback: number, max = 50): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(max, parsed);
}

export function validateCreateIssueInput(raw: unknown): ValidationResult<{
  offeringId: string;
  title: string;
  description: string;
  category: IssueCategory;
}> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const offeringId = typeof raw.offeringId === 'string' ? raw.offeringId.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const category = typeof raw.category === 'string' ? raw.category.trim().toUpperCase() : '';

  if (!offeringId) return { ok: false, error: 'offeringId is required.' };
  if (title.length < 3 || title.length > 160) {
    return { ok: false, error: 'Issue title must be between 3 and 160 characters.' };
  }
  if (description.length < 5 || description.length > 4000) {
    return { ok: false, error: 'Issue description must be between 5 and 4000 characters.' };
  }
  if (!ISSUE_CATEGORIES.includes(category as IssueCategory)) {
    return { ok: false, error: 'Invalid issue category.' };
  }

  return {
    ok: true,
    data: {
      offeringId,
      title,
      description,
      category: category as IssueCategory,
    },
  };
}

export function validateUpdateIssueInput(raw: unknown): ValidationResult<{
  status: IssueStatus;
  resolutionNotes?: string | null;
  expectedStatus?: IssueStatus;
  expectedUpdatedAt?: string;
}> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const status = typeof raw.status === 'string' ? raw.status.trim().toUpperCase() : '';
  if (!ISSUE_STATUSES.includes(status as IssueStatus)) {
    return { ok: false, error: 'Invalid issue status.' };
  }

  let resolutionNotes: string | null | undefined = undefined;
  if (raw.resolutionNotes !== undefined) {
    if (raw.resolutionNotes === null) {
      resolutionNotes = null;
    } else if (typeof raw.resolutionNotes === 'string') {
      const trimmed = raw.resolutionNotes.trim();
      if (trimmed.length > 2000) {
        return { ok: false, error: 'Resolution notes must be at most 2000 characters.' };
      }
      resolutionNotes = trimmed.length > 0 ? trimmed : null;
    } else {
      return { ok: false, error: 'Resolution notes must be text.' };
    }
  }

  let expectedStatus: IssueStatus | undefined = undefined;
  if (raw.expectedStatus !== undefined) {
    if (typeof raw.expectedStatus !== 'string') {
      return { ok: false, error: 'expectedStatus must be a valid status.' };
    }
    const normalized = raw.expectedStatus.trim().toUpperCase();
    if (!ISSUE_STATUSES.includes(normalized as IssueStatus)) {
      return { ok: false, error: 'expectedStatus is invalid.' };
    }
    expectedStatus = normalized as IssueStatus;
  }

  let expectedUpdatedAt: string | undefined = undefined;
  if (raw.expectedUpdatedAt !== undefined) {
    if (typeof raw.expectedUpdatedAt !== 'string' || !raw.expectedUpdatedAt.trim()) {
      return { ok: false, error: 'expectedUpdatedAt must be an ISO timestamp string.' };
    }
    const parsed = new Date(raw.expectedUpdatedAt);
    if (Number.isNaN(parsed.getTime())) {
      return { ok: false, error: 'expectedUpdatedAt must be a valid date.' };
    }
    expectedUpdatedAt = parsed.toISOString();
  }

  return {
    ok: true,
    data: {
      status: status as IssueStatus,
      resolutionNotes,
      expectedStatus,
      expectedUpdatedAt,
    },
  };
}

function parseDueDate(raw: unknown): ValidationResult<Date> {
  if (typeof raw !== 'string' && !(raw instanceof Date)) {
    return { ok: false, error: 'A valid due date is required.' };
  }
  const date = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, error: 'A valid due date is required.' };
  }
  return { ok: true, data: date };
}

export function validateCreateAssignmentInput(raw: unknown): ValidationResult<{
  offeringId: string;
  title: string;
  description: string;
  dueDate: Date;
  type: AssignmentType;
}> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const offeringId = typeof raw.offeringId === 'string' ? raw.offeringId.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';
  const type = typeof raw.type === 'string' ? raw.type.trim().toUpperCase() : '';

  if (!offeringId) return { ok: false, error: 'offeringId is required.' };
  if (title.length < 2 || title.length > 160) {
    return { ok: false, error: 'Assignment title must be between 2 and 160 characters.' };
  }
  if (raw.description !== undefined && typeof raw.description !== 'string') {
    return { ok: false, error: 'Assignment description must be text.' };
  }
  if (description.length > 5000) {
    return { ok: false, error: 'Assignment description must be at most 5000 characters.' };
  }
  if (!ASSIGNMENT_TYPES.includes(type as AssignmentType)) {
    return { ok: false, error: 'Invalid assignment type.' };
  }

  const dueDate = parseDueDate(raw.dueDate);
  if (!dueDate.ok) return dueDate;

  return {
    ok: true,
    data: {
      offeringId,
      title,
      description: description || 'No description provided.',
      dueDate: dueDate.data,
      type: type as AssignmentType,
    },
  };
}

export function validateUpdateAssignmentInput(raw: unknown): ValidationResult<{
  title?: string;
  description?: string;
  dueDate?: Date;
  type?: AssignmentType;
}> {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const data: {
    title?: string;
    description?: string;
    dueDate?: Date;
    type?: AssignmentType;
  } = {};

  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') {
      return { ok: false, error: 'Assignment title must be text.' };
    }
    const title = raw.title.trim();
    if (title.length < 2 || title.length > 160) {
      return { ok: false, error: 'Assignment title must be between 2 and 160 characters.' };
    }
    data.title = title;
  }

  if (raw.description !== undefined) {
    if (typeof raw.description !== 'string') {
      return { ok: false, error: 'Assignment description must be text.' };
    }
    const description = raw.description.trim();
    if (description.length > 5000) {
      return { ok: false, error: 'Assignment description must be at most 5000 characters.' };
    }
    data.description = description || 'No description provided.';
  }

  if (raw.type !== undefined) {
    if (typeof raw.type !== 'string') {
      return { ok: false, error: 'Invalid assignment type.' };
    }
    const type = raw.type.trim().toUpperCase();
    if (!ASSIGNMENT_TYPES.includes(type as AssignmentType)) {
      return { ok: false, error: 'Invalid assignment type.' };
    }
    data.type = type as AssignmentType;
  }

  if (raw.dueDate !== undefined) {
    const dueDate = parseDueDate(raw.dueDate);
    if (!dueDate.ok) return dueDate;
    data.dueDate = dueDate.data;
  }

  if (
    data.title === undefined &&
    data.description === undefined &&
    data.type === undefined &&
    data.dueDate === undefined
  ) {
    return { ok: false, error: 'Provide at least one field to update.' };
  }

  return { ok: true, data };
}

export function validateSubmissionUrl(raw: unknown): ValidationResult<string> {
  if (!isRecord(raw) || typeof raw.fileUrl !== 'string') {
    return { ok: false, error: 'Provide a valid HTTPS submission link.' };
  }
  const fileUrl = raw.fileUrl.trim();
  if (!fileUrl) {
    return { ok: false, error: 'Provide a valid HTTPS submission link.' };
  }
  if (fileUrl.length > 2048) {
    return { ok: false, error: 'Submission link is too long.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(fileUrl);
  } catch {
    return { ok: false, error: 'Provide a valid HTTPS submission link.' };
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    return { ok: false, error: 'Provide a valid HTTPS submission link without embedded credentials.' };
  }
  return { ok: true, data: fileUrl };
}
