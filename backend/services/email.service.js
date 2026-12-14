/**
 * Shared email-sending service (nodemailer over Gmail SMTP by default).
 *
 * Setup (backend/.env):
 *   EMAIL_USER=yourapp@gmail.com
 *   EMAIL_PASS=your_gmail_app_password   (NOT your normal Gmail password —
 *                                          generate one at myaccount.google.com
 *                                          → Security → App Passwords)
 *
 * If EMAIL_USER / EMAIL_PASS are not set, sendMail() resolves to
 * { success: false, skipped: true } instead of throwing, so features that
 * use email as one of several channels (e.g. SOS alerts) degrade
 * gracefully instead of crashing the request.
 */
/**
 * Shared email-sending service.
 *
 * Supports any of the following, in priority order (first one fully
 * configured in .env wins):
 *
 *   1. EMAIL_HOST / EMAIL_PORT / EMAIL_USER / EMAIL_PASS — generic SMTP
 *      (works for Gmail, Mailtrap, Outlook, Zoho, your own mail server, etc.)
 *   2. RESEND_API_KEY — Resend (https://resend.com), HTTP API, no SMTP needed
 *   3. SENDGRID_API_KEY — SendGrid, HTTP API via SMTP relay
 *   4. EMAIL_USER / EMAIL_PASS only (no EMAIL_HOST) — falls back to Gmail's
 *      well-known SMTP host as a convenience default
 *
 * Gmail setup: use an App Password, not your normal password.
 *   myaccount.google.com → Security → 2-Step Verification → App Passwords
 *
 * Mailtrap setup (recommended for local dev/testing — catches mail in a
 * sandbox inbox instead of sending real email):
 *   EMAIL_HOST=sandbox.smtp.mailtrap.io
 *   EMAIL_PORT=2525
 *   EMAIL_USER=<your mailtrap user>
 *   EMAIL_PASS=<your mailtrap pass>
 *
 * If nothing is configured, sendMail() resolves to
 * { success: false, skipped: true } instead of throwing, so features that
 * use email as one of several channels (e.g. SOS alerts) degrade
 * gracefully instead of crashing the request.
 */
const nodemailer = require('nodemailer');

let transporter = null;
let transportKind = null; // 'smtp' | 'resend' | 'sendgrid' | null
let warnedOnce = false;

const CONNECT_TIMEOUT_MS = 10_000;
const SEND_TIMEOUT_MS = 15_000;

function buildSmtpTransport() {
  // Generic SMTP (EMAIL_HOST set) — covers Mailtrap, Zoho, custom servers, etc.
  if (process.env.EMAIL_HOST) {
    const port = Number(process.env.EMAIL_PORT) || 587;
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port,
      secure: port === 465, // true for 465 (implicit TLS), false for 587/2525 (STARTTLS)
      requireTLS: port !== 465,
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
      connectionTimeout: CONNECT_TIMEOUT_MS,
      greetingTimeout: CONNECT_TIMEOUT_MS,
      socketTimeout: SEND_TIMEOUT_MS,
    });
  }

  // EMAIL_USER/PASS only, no host specified — assume Gmail as a convenience default
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
      connectionTimeout: CONNECT_TIMEOUT_MS,
      greetingTimeout: CONNECT_TIMEOUT_MS,
      socketTimeout: SEND_TIMEOUT_MS,
    });
  }

  return null;
}

function getTransporter() {
  if (transporter) return { transporter, kind: transportKind };

  const smtp = buildSmtpTransport();
  if (smtp) {
    transporter = smtp;
    transportKind = 'smtp';
    return { transporter, kind: transportKind };
  }

  if (process.env.RESEND_API_KEY) {
    transportKind = 'resend';
    return { transporter: null, kind: 'resend' };
  }

  if (process.env.SENDGRID_API_KEY) {
    // SendGrid's SMTP relay works through nodemailer directly
    transporter = nodemailer.createTransport({
      host: 'smtp.sendgrid.net',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'apikey', pass: process.env.SENDGRID_API_KEY },
      connectionTimeout: CONNECT_TIMEOUT_MS,
      greetingTimeout: CONNECT_TIMEOUT_MS,
      socketTimeout: SEND_TIMEOUT_MS,
    });
    transportKind = 'sendgrid';
    return { transporter, kind: transportKind };
  }

  if (!warnedOnce) {
    console.log(
      '⚠️  Email not configured — set EMAIL_HOST/EMAIL_USER/EMAIL_PASS (SMTP), ' +
      'RESEND_API_KEY, or SENDGRID_API_KEY in backend/.env. ' +
      'Forgot-password links and SOS emergency emails will be skipped (logged to console instead).'
    );
    warnedOnce = true;
  }
  return { transporter: null, kind: null };
}

async function sendViaResend({ to, subject, html }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || 'FreeWheels <onboarding@resend.dev>',
      to: [to],
      subject,
      html,
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend API error (${res.status}): ${body}`);
  }
  return res.json();
}

/**
 * @param {object} params
 * @param {string} params.to
 * @param {string} params.subject
 * @param {string} params.html
 * @returns {Promise<{success: boolean, skipped?: boolean, error?: string, provider?: string}>}
 */
async function sendMail({ to, subject, html }) {
  const { transporter: t, kind } = getTransporter();

  if (kind === null) {
    console.log(`ℹ️  Email not configured — skipped sending "${subject}" to ${to}`);
    return { success: false, skipped: true, reason: 'No email provider configured' };
  }

  try {
    if (kind === 'resend') {
      await sendViaResend({ to, subject, html });
      return { success: true, provider: 'resend' };
    }

    // SMTP (Gmail / Mailtrap / generic) or SendGrid-via-SMTP
    await t.sendMail({
      from: process.env.EMAIL_FROM || `"FreeWheels" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html,
    });
    return { success: true, provider: kind };
  } catch (err) {
    // Surface the real SMTP error (auth failure, timeout, TLS issue, etc.)
    // instead of a generic message, so misconfiguration is diagnosable
    // from the server log rather than a silent failure.
    console.error(`Email send error [${kind}]:`, err.code || '', err.message);
    return { success: false, error: err.message, provider: kind };
  }
}

module.exports = { sendMail };
