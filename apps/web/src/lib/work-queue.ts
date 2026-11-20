export type WorkQueueCount =
  | { status: 'ready'; count: number }
  | { status: 'unavailable'; count: null };

export type WorkQueueKind = 'enrollment' | 'group' | 'issue';
export type WorkQueuePriority = 'high' | 'normal';

export type WorkQueueOfferingContext = {
  offeringId: string;
  unitCode: string;
  unitTitle: string;
  className: string;
  termName: string;
  label: string;
};

export type WorkQueueItem = {
  id: string;
  kind: WorkQueueKind;
  title: string;
  summary: string;
  priority: WorkQueuePriority;
  createdAt: string;
  href: string;
};

const KIND_ORDER: Record<WorkQueueKind, number> = {
  enrollment: 0,
  group: 1,
  issue: 2,
};

const PRIORITY_ORDER: Record<WorkQueuePriority, number> = {
  high: 0,
  normal: 1,
};

export function prioritizeWorkQueueItems(items: WorkQueueItem[], limit = 15): WorkQueueItem[] {
  return [...items]
    .sort((a, b) => {
      const priorityDelta = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      if (priorityDelta !== 0) return priorityDelta;

      const kindDelta = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      if (kindDelta !== 0) return kindDelta;

      const timeA = Date.parse(a.createdAt);
      const timeB = Date.parse(b.createdAt);
      const safeTimeA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
      const safeTimeB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
      if (safeTimeA !== safeTimeB) return safeTimeA - safeTimeB;

      return a.id.localeCompare(b.id);
    })
    .slice(0, Math.max(0, limit));
}

export function buildQueueItemHref(kind: WorkQueueKind, targetId: string): string {
  const encodedId = encodeURIComponent(targetId);
  switch (kind) {
    case 'enrollment':
      return `/roster?from=queue&focusEnrollment=${encodedId}#enrollment-requests`;
    case 'group':
      return `/groups/requests?from=queue&focusRequest=${encodedId}#request-${encodedId}`;
    case 'issue':
      return `/issues?from=queue&focusIssue=${encodedId}#issue-${encodedId}`;
  }
}

export function isWaitingOver48Hours(createdAtIso: string, nowMs = Date.now()): boolean {
  const timestamp = Date.parse(createdAtIso);
  if (!Number.isFinite(timestamp)) return false;
  return nowMs - timestamp >= 48 * 60 * 60 * 1000;
}

export function formatWaitingDuration(createdAtIso: string, nowMs = Date.now()): string {
  const timestamp = Date.parse(createdAtIso);
  if (!Number.isFinite(timestamp)) return 'Pending review';
  const elapsedMinutes = Math.max(0, Math.floor((nowMs - timestamp) / 60_000));
  if (elapsedMinutes < 60) return elapsedMinutes <= 1 ? 'Waiting just now' : `Waiting ${elapsedMinutes}m`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 48) return `Waiting ${elapsedHours}h`;
  const elapsedDays = Math.floor(elapsedHours / 24);
  return `Waiting ${elapsedDays}d`;
}
