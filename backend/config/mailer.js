// Minimal email sender using the Resend REST API (no extra dependency).
// If RESEND_API_KEY is not configured the email is logged instead, so local dev still works.
const axios = require('axios');

const isConfigured = () => !!process.env.RESEND_API_KEY;

async function sendEmail({ to, subject, html }) {
  if (!isConfigured()) {
    console.log(`📧 [email not sent - RESEND_API_KEY missing] to=${to} subject="${subject}"`);
    return { sent: false };
  }
  await axios.post(
    'https://api.resend.com/emails',
    {
      from: process.env.EMAIL_FROM || 'FreeWheels <onboarding@resend.dev>',
      to: [to],
      subject,
      html,
    },
    { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, timeout: 15000 }
  );
  return { sent: true };
}

module.exports = { sendEmail, isConfigured };
