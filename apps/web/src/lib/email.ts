import nodemailer from 'nodemailer';

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] || char);

export const sendEmail = async ({
  to,
  subject,
  html,
}: {
  to: string | string[];
  subject: string;
  html: string;
}) => {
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
      to: Array.isArray(to) ? to.join(', ') : to, // list of receivers
      subject: subject, // Subject line
      html: html, // html body
    });

    return { success: true, messageId: info.messageId };
  } catch (error) {
    // SMTP errors can contain recipient addresses and credentials. Keep logs
    // free of provider payloads and let callers report delivery failure.
    console.error('Email delivery failed');
    return { success: false, error };
  }
};
