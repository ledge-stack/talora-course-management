import nodemailer from 'nodemailer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendEmail } from '@/lib/email';

const sendMail = vi.hoisted(() => vi.fn());
vi.mock('nodemailer', () => ({ default: { createTransport: vi.fn(() => ({ sendMail })) } }));

const mail = { to: 'student@example.test', subject: 'Test', html: '<p>Test</p>' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SMTP_USER', 'synthetic-smtp-login');
  vi.stubEnv('SMTP_PASSWORD', 'synthetic-smtp-key');
  vi.stubEnv('EMAIL_FROM', 'Talora <sender@example.test>');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('transactional mail relay', () => {
  it('reports missing settings before attempting delivery', async () => {
    vi.stubEnv('SMTP_USER', '');
    vi.stubEnv('EMAIL_FROM', '');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(sendEmail(mail)).resolves.toMatchObject({ success: false });
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('Email delivery configuration incomplete', { missing: ['SMTP_USER', 'EMAIL_FROM'] });
  });

  it.each([[465, true], [587, false]] as const)('sets the correct TLS mode for port %i', async (port, secure) => {
    vi.stubEnv('SMTP_PORT', String(port));
    sendMail.mockResolvedValueOnce({ messageId: 'synthetic-id' });
    await expect(sendEmail(mail)).resolves.toEqual({ success: true, messageId: 'synthetic-id' });
    expect(nodemailer.createTransport).toHaveBeenCalledWith(expect.objectContaining({ port, secure, requireTLS: !secure }));
  });

  it('logs only safe provider diagnostics', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendMail.mockRejectedValueOnce({ code: 'EAUTH', responseCode: 535, response: 'Student or SMTP details' });
    await expect(sendEmail(mail)).resolves.toMatchObject({ success: false });
    expect(log).toHaveBeenCalledExactlyOnceWith('Email delivery failed', { code: 'EAUTH', smtpStatus: 535 });
  });
});
