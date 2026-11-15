const key = 'talora-recovery-email';

export function saveRecoveryEmail(email: string): void {
  try { sessionStorage.setItem(key, email.trim().toLowerCase()); } catch { /* Manual entry remains available. */ }
}

export function readRecoveryEmail(query: string | null): string {
  if (query && query !== 'undefined') return query;
  try { return sessionStorage.getItem(key) || ''; } catch { return ''; }
}

export function clearRecoveryEmail(): void {
  try { sessionStorage.removeItem(key); } catch { /* The reset already succeeded. */ }
}
