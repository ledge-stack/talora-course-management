import { describe, expect, it } from 'vitest';
import { phoneConfirmError, phoneSendError, secondsUntilPhoneResend } from '../lib/phone-code';

describe('phone challenge recovery messages and timing', () => {
  it('distinguishes invalid numbers, provider configuration, quotas, and generic failures', () => {
    expect(phoneSendError({ code: 'auth/invalid-phone-number' })).toContain('country code');
    expect(phoneSendError({ code: 'auth/unauthorized-domain' })).toContain('administrator');
    expect(phoneSendError({ code: 'auth/quota-exceeded' })).toContain('Wait');
    expect(phoneSendError(new Error('recipient@example.test'))).not.toContain('recipient@example.test');
  });

  it('explains an expired or incorrect code without exposing the provider error', () => {
    expect(phoneConfirmError({ code: 'auth/code-expired' })).toContain('expired');
    expect(phoneConfirmError({ code: 'auth/invalid-verification-code' })).toContain('incorrect');
  });

  it('rounds the resend cooldown up and reaches zero at its deadline', () => {
    expect(secondsUntilPhoneResend(60_000, 1)).toBe(60);
    expect(secondsUntilPhoneResend(60_000, 59_999)).toBe(1);
    expect(secondsUntilPhoneResend(60_000, 60_000)).toBe(0);
  });
});
