export const ANNOUNCEMENT_TAGS = [
  'GENERAL',
  'URGENT',
  'ACADEMIC',
  'EVENTS',
  'EXAM',
  'DEADLINE',
  'SCHEDULE',
] as const;

export type AnnouncementTag = (typeof ANNOUNCEMENT_TAGS)[number];

type ValidationResult<T> = { ok: true; data: T } | { ok: false; message: string };

function asRecord(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return input as Record<string, unknown>;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateCreateAnnouncement(input: unknown): ValidationResult<{
  offeringId: string;
  title: string;
  content: string;
  tag: AnnouncementTag;
}> {
  const body = asRecord(input);
  if (!body) return { ok: false, message: 'Invalid announcement payload.' };

  const offeringId = typeof body.offeringId === 'string' ? body.offeringId.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const content = typeof body.content === 'string' ? body.content.trim() : '';

  if (!offeringId) return { ok: false, message: 'offeringId is required.' };
  if (!title || title.length > 200) {
    return { ok: false, message: 'Title must be between 1 and 200 characters.' };
  }
  if (!content || content.length > 5000) {
    return { ok: false, message: 'Message must be between 1 and 5000 characters.' };
  }

  let tag: AnnouncementTag = 'GENERAL';
  if (body.tag !== undefined) {
    if (typeof body.tag !== 'string' || !ANNOUNCEMENT_TAGS.includes(body.tag as AnnouncementTag)) {
      return { ok: false, message: 'Invalid announcement tag.' };
    }
    tag = body.tag as AnnouncementTag;
  }

  return { ok: true, data: { offeringId, title, content, tag } };
}

export function validateUpdateAnnouncement(input: unknown): ValidationResult<{
  title?: string;
  content?: string;
  tag?: AnnouncementTag;
}> {
  const body = asRecord(input);
  if (!body) return { ok: false, message: 'Invalid announcement payload.' };

  const data: { title?: string; content?: string; tag?: AnnouncementTag } = {};

  if (body.title !== undefined) {
    if (typeof body.title !== 'string') return { ok: false, message: 'Title must be text.' };
    const title = body.title.trim();
    if (!title || title.length > 200) {
      return { ok: false, message: 'Title must be between 1 and 200 characters.' };
    }
    data.title = title;
  }

  if (body.content !== undefined) {
    if (typeof body.content !== 'string') return { ok: false, message: 'Message must be text.' };
    const content = body.content.trim();
    if (!content || content.length > 5000) {
      return { ok: false, message: 'Message must be between 1 and 5000 characters.' };
    }
    data.content = content;
  }

  if (body.tag !== undefined) {
    if (typeof body.tag !== 'string' || !ANNOUNCEMENT_TAGS.includes(body.tag as AnnouncementTag)) {
      return { ok: false, message: 'Invalid announcement tag.' };
    }
    data.tag = body.tag as AnnouncementTag;
  }

  if (data.title === undefined && data.content === undefined && data.tag === undefined) {
    return { ok: false, message: 'Provide at least one field to update.' };
  }

  return { ok: true, data };
}

function parseDayOfWeek(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 7 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 7 ? parsed : null;
  }
  return null;
}

export function validateCreateTimetableEvent(input: unknown): ValidationResult<{
  offeringId: string;
  title: string;
  location: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}> {
  const body = asRecord(input);
  if (!body) return { ok: false, message: 'Invalid timetable event payload.' };

  const offeringId = typeof body.offeringId === 'string' ? body.offeringId.trim() : '';
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const dayOfWeek = parseDayOfWeek(body.dayOfWeek);
  const startTime = typeof body.startTime === 'string' ? body.startTime.trim() : '';
  const endTime = typeof body.endTime === 'string' ? body.endTime.trim() : '';

  if (!offeringId) return { ok: false, message: 'offeringId is required.' };
  if (!title || title.length > 160) {
    return { ok: false, message: 'Title must be between 1 and 160 characters.' };
  }
  if (!location || location.length > 160) {
    return { ok: false, message: 'Location must be between 1 and 160 characters.' };
  }
  if (dayOfWeek === null) {
    return { ok: false, message: 'Day of week must be an integer between 1 and 7.' };
  }
  if (!TIME_PATTERN.test(startTime) || !TIME_PATTERN.test(endTime)) {
    return { ok: false, message: 'Start and end times must use 24-hour HH:MM format.' };
  }
  if (startTime >= endTime) {
    return { ok: false, message: 'End time must be after start time.' };
  }

  return { ok: true, data: { offeringId, title, location, dayOfWeek, startTime, endTime } };
}

export function validateUpdateTimetableEvent(input: unknown): ValidationResult<{
  title?: string;
  location?: string;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
}> {
  const body = asRecord(input);
  if (!body) return { ok: false, message: 'Invalid timetable event payload.' };

  const data: {
    title?: string;
    location?: string;
    dayOfWeek?: number;
    startTime?: string;
    endTime?: string;
  } = {};

  if (body.title !== undefined) {
    if (typeof body.title !== 'string') return { ok: false, message: 'Title must be text.' };
    const title = body.title.trim();
    if (!title || title.length > 160) {
      return { ok: false, message: 'Title must be between 1 and 160 characters.' };
    }
    data.title = title;
  }

  if (body.location !== undefined) {
    if (typeof body.location !== 'string') return { ok: false, message: 'Location must be text.' };
    const location = body.location.trim();
    if (!location || location.length > 160) {
      return { ok: false, message: 'Location must be between 1 and 160 characters.' };
    }
    data.location = location;
  }

  if (body.dayOfWeek !== undefined) {
    const dayOfWeek = parseDayOfWeek(body.dayOfWeek);
    if (dayOfWeek === null) {
      return { ok: false, message: 'Day of week must be an integer between 1 and 7.' };
    }
    data.dayOfWeek = dayOfWeek;
  }

  if (body.startTime !== undefined) {
    if (typeof body.startTime !== 'string' || !TIME_PATTERN.test(body.startTime.trim())) {
      return { ok: false, message: 'Start time must use 24-hour HH:MM format.' };
    }
    data.startTime = body.startTime.trim();
  }

  if (body.endTime !== undefined) {
    if (typeof body.endTime !== 'string' || !TIME_PATTERN.test(body.endTime.trim())) {
      return { ok: false, message: 'End time must use 24-hour HH:MM format.' };
    }
    data.endTime = body.endTime.trim();
  }

  if (
    data.title === undefined &&
    data.location === undefined &&
    data.dayOfWeek === undefined &&
    data.startTime === undefined &&
    data.endTime === undefined
  ) {
    return { ok: false, message: 'Provide at least one field to update.' };
  }

  return { ok: true, data };
}
