export const PHONE_CODE_COOLDOWN_MS = 60_000;

export function secondsUntilPhoneResend(availableAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((availableAt - now) / 1_000));
}

function firebaseCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  const code = error.code;
  return typeof code === 'string' ? code : undefined;
}

export function phoneSendError(error: unknown): string {
  switch (firebaseCode(error)) {
    case 'auth/invalid-phone-number':
      return 'Check the phone number, including its country code, and try again.';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return 'Phone verification is temporarily limited. Wait before trying again, or contact your institution administrator.';
    case 'auth/unauthorized-domain':
    case 'auth/invalid-app-credential':
    case 'auth/operation-not-allowed':
      return 'Phone verification is unavailable for this app. Contact your institution administrator.';
    case 'auth/captcha-check-failed':
    case 'auth/missing-client-identifier':
      return 'The phone security check could not finish. Retry the code request.';
    default:
      return 'We could not send a phone code. Check your connection and number, then try again.';
  }
}

export function phoneConfirmError(error: unknown): string {
  switch (firebaseCode(error)) {
    case 'auth/code-expired':
    case 'auth/session-expired':
      return 'The phone code expired. Request a new one.';
    case 'auth/invalid-verification-code':
      return 'That phone code is incorrect. Check it and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait before trying another phone code.';
    default:
      return 'The phone code could not be verified. Check it or request another.';
  }
}
