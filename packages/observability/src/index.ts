/**
 * Edge-safe Structured Logging, Request Correlation, Sensitive Data Redaction,
 * and Audit Trail utilities for Talora.
 */

export const REQUEST_ID_HEADER = 'x-request-id';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

const SENSITIVE_KEY_NAMES = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'secret',
  'jwtsecret',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'verificationtoken',
  'resettoken',
  'schoolemailverificationtoken',
  'authorization',
  'cookie',
  'setcookie',
  'apikey',
  'accesskey',
  'accesskeyid',
  'secretaccesskey',
  'privatekey',
  'otp',
  'verificationcode',
  'databaseurl',
  'redisurl',
  'email',
  'schoolemail',
  'phone',
  'phonenumber',
  'studentnumber',
  'registrationnumber',
  'credentials',
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function fallbackUuid(): string {
  const bytes = new Uint8Array(16);
  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    webCrypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    hex.push(bytes[i].toString(16).padStart(2, '0'));
  }
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

export function isValidRequestId(value: string | null | undefined): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

export function resolveRequestId(
  headers?: Pick<Headers, 'get'> | Record<string, string | string[] | undefined> | null,
): string {
  let candidate: string | undefined;
  if (headers) {
    if (typeof (headers as Pick<Headers, 'get'>).get === 'function') {
      candidate = (headers as Pick<Headers, 'get'>).get(REQUEST_ID_HEADER) ?? undefined;
    } else {
      const record = headers as Record<string, string | string[] | undefined>;
      const raw = record[REQUEST_ID_HEADER] ?? record['X-Request-Id'];
      candidate = Array.isArray(raw) ? raw[0] : raw;
    }
  }
  const trimmed = candidate?.trim();
  if (isValidRequestId(trimmed)) return trimmed;

  const webCrypto = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (webCrypto && typeof webCrypto.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }
  return fallbackUuid();
}

export function redactSensitiveString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '[REDACTED_JWT]')
    .replace(/(?:postgres(?:ql)?|rediss?):\/\/[^\s"'`<>]+/gi, '[REDACTED_URL]')
    .replace(/([?&]X-Amz-(?:Signature|Credential|Security-Token|Algorithm|Date|SignedHeaders)=)[^&\s"'`]+/gi, '$1[REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\b\d{2}\/[A-Z]{1,4}\/\d{3,6}(?:\/[A-Z0-9]+)?\b/gi, '[REDACTED_REG_NO]')
    .replace(/\b(student[_ -]?number|reg(?:istration)?[_ -]?number)\s*[:=]\s*[^\s,;'"`]+/gi, '$1=[REDACTED]')
    .replace(/(^|[^0-9A-Za-z])\+[1-9]\d{7,14}\b/g, '$1[REDACTED_PHONE]');
}

export function redactSensitiveValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= 6) return '[Truncated]';

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveString(value.message),
      ...(typeof (value as { code?: unknown }).code === 'string'
        ? { code: (value as unknown as { code: string }).code }
        : {}),
    };
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map(item => redactSensitiveValue(item, depth + 1, seen));
    }

    const sanitized: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (let i = 0; i < entries.length; i += 1) {
      const [key, entryValue] = entries[i];
      if (SENSITIVE_KEY_NAMES.has(normalizeKey(key))) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = redactSensitiveValue(entryValue, depth + 1, seen);
      }
    }
    return sanitized;
  }

  return String(value);
}

export interface LogContext {
  requestId?: string;
  userId?: string;
  module: string;
  action: string;
  [key: string]: unknown;
}

function buildLogPayload(
  level: 'INFO' | 'WARN' | 'ERROR',
  message: string,
  context: LogContext,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  const sanitizedContext = redactSensitiveValue(context) as Record<string, unknown>;
  const sanitizedExtra = extra ? (redactSensitiveValue(extra) as Record<string, unknown>) : undefined;
  return {
    level,
    timestamp: new Date().toISOString(),
    message: redactSensitiveString(message),
    ...sanitizedContext,
    ...(sanitizedExtra ?? {}),
  };
}

export function logInfo(message: string, context: LogContext): void {
  console.log(JSON.stringify(buildLogPayload('INFO', message, context)));
}

export function logWarn(message: string, context: LogContext): void {
  console.warn(JSON.stringify(buildLogPayload('WARN', message, context)));
}

export function logError(message: string, error: unknown, context: LogContext): void {
  const errorText =
    error instanceof Error
      ? redactSensitiveString(error.message)
      : redactSensitiveString(String(error ?? 'Unknown error'));
  const errorCode =
    error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;

  console.error(
    JSON.stringify(
      buildLogPayload('ERROR', message, context, {
        error: errorText,
        ...(errorCode ? { errorCode } : {}),
      }),
    ),
  );
}

export function logRequestStart(details: {
  requestId: string;
  method: string;
  path: string;
  userId?: string;
}): void {
  logInfo('API request started', {
    module: 'HTTP',
    action: 'REQUEST_START',
    requestId: details.requestId,
    method: details.method,
    path: details.path.split('?')[0],
    ...(details.userId ? { userId: details.userId } : {}),
  });
}

export function logRequestEnd(details: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  userId?: string;
}): void {
  logInfo('API request completed', {
    module: 'HTTP',
    action: 'REQUEST_END',
    requestId: details.requestId,
    method: details.method,
    path: details.path.split('?')[0],
    status: details.status,
    durationMs: details.durationMs,
    ...(details.userId ? { userId: details.userId } : {}),
  });
}

export function recordAuditTrail(action: string, actorId: string, details: Record<string, unknown>): void {
  logInfo(`Audit Event: ${action}`, {
    module: 'Audit',
    action,
    userId: actorId,
    details,
  });
}
