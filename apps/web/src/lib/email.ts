import nodemailer from 'nodemailer';

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);

function normalizeRecipients(value?: string | string[]): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.map(entry => entry.trim()).filter(Boolean);
}

export const sendEmail = async ({
  to,
  bcc,
  subject,
  html,
}: {
  to?: string | string[];
  bcc?: string | string[];
  subject: string;
  html: string;
}) => {
  const toList = normalizeRecipients(to);
  const bccList = normalizeRecipients(bcc);
  if (toList.length === 0 && bccList.length === 0) {
    return { success: false, error: new Error('No email recipients provided') };
  }

  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  const from = process.env.EMAIL_FROM?.trim();
  const missing = [
    !user && 'SMTP_USER',
    !pass && 'SMTP_PASSWORD',
    !from && 'EMAIL_FROM',
  ].filter(Boolean);
  if (!user || !pass || !from) {
    console.error('Email delivery configuration incomplete', { missing });
    return { success: false, error: new Error('Email delivery configuration incomplete') };
  }

  const port = Number(process.env.SMTP_PORT || 587);
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from,
      to: toList.length > 0 ? toList.join(', ') : from,
      ...(bccList.length > 0 ? { bcc: bccList.join(', ') } : {}),
      subject,
      html,
    });

    return { success: true, messageId: info.messageId };
  } catch (error) {
    // Provider messages may contain recipient data. Log only SMTP status and known codes.
    const failure = error as { code?: unknown; responseCode?: unknown } | null;
    const knownCodes = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'EDNS', 'ETLS', 'ESOCKET', 'EENVELOPE', 'EMESSAGE'];
    const code = typeof failure?.code === 'string' && knownCodes.includes(failure.code) ? failure.code : 'UNKNOWN';
    const smtpStatus = typeof failure?.responseCode === 'number' &&
      Number.isInteger(failure.responseCode) && failure.responseCode >= 400 && failure.responseCode <= 599
      ? failure.responseCode : undefined;
    console.error('Email delivery failed', { code, smtpStatus });
    return { success: false, error };
  }
};
