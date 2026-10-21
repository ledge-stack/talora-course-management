const nodemailer = require('nodemailer');

async function main() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  if (!host || !user || !pass) {
    throw new Error('Set SMTP_HOST, SMTP_USER, and SMTP_PASSWORD in the local environment.');
  }

  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid TCP port.');
  }
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user, pass },
  });

  await transporter.verify();
  console.log('SMTP connection verified.');

  if (process.argv.includes('--send')) {
    const from = process.env.SMTP_FROM;
    const to = process.env.SMTP_TEST_RECIPIENT;
    if (!from || !to) throw new Error('Set SMTP_FROM and SMTP_TEST_RECIPIENT to send a test message.');
    const result = await transporter.sendMail({
      from,
      to,
      subject: 'Talora SMTP transport check',
      text: 'This is a requested SMTP transport check.',
    });
    console.log('Test email accepted by the configured SMTP provider:', result.messageId);
  } else {
    console.log('No message sent. Pass --send with SMTP_FROM and SMTP_TEST_RECIPIENT to send one.');
  }
  transporter.close();
}

main().catch(error => {
  console.error('SMTP transport check failed:', error.message);
  process.exitCode = 1;
});
