/**
 * Validates that a client or query-supplied redirect path is a safe same-origin
 * relative path (starts with a single `/`, no protocol, backslash, or newlines).
 */
export function safeRedirectPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
  if (/[\r\n\\]/.test(trimmed)) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;
  if (trimmed.includes(':')) return null;
  return trimmed;
}
