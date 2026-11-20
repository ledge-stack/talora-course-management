import { logError, logInfo, resolveRequestId, type LogContext } from '@talora/observability';

type RequestLike = Pick<Request, 'headers'> | null | undefined;

export interface ApiLogContext extends Omit<LogContext, 'requestId' | 'module' | 'action'> {
  module?: string;
  action?: string;
  request?: RequestLike;
  requestId?: string;
  [key: string]: unknown;
}

export function getRequestId(request?: RequestLike): string {
  return resolveRequestId(request?.headers);
}

function normalizeContext(context: ApiLogContext): LogContext {
  const { request, requestId, module: mod = 'API', action = 'REQUEST', ...rest } = context;
  return {
    ...rest,
    module: mod,
    action,
    requestId: requestId ?? getRequestId(request),
  };
}

export function logApiEvent(message: string, context: ApiLogContext): void {
  logInfo(message, normalizeContext(context));
}

export function logApiError(message: string, error: unknown, context: ApiLogContext): void {
  logError(message, error, normalizeContext(context));
}
