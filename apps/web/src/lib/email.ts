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

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp-relay.brevo.com',
      port: Number(process.env.SMTP_PORT || 587),
      secure: false, // true for 465, false for other ports
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASSWORD,
      },
    });

    const info = await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to: toList.length > 0 ? toList.join(', ') : process.env.EMAIL_FROM,
      ...(bccList.length > 0 ? { bcc: bccList.join(', ') } : {}),
      subject,
      html,
    });

    return { success: true, messageId: info.messageId };
  } catch (error) {
    // SMTP errors can contain recipient addresses and credentials. Keep logs
    // free of provider payloads and let callers report delivery failure.
    console.error('Email delivery failed');
    return { success: false, error };
  }
};
