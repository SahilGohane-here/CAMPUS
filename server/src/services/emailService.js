import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (env.smtp.host && env.smtp.user && env.smtp.pass) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
    });
  }
  return transporter;
}

export async function sendMail({ to, subject, text, html }) {
  const activeTransporter = getTransporter();
  if (!activeTransporter) {
    if (env.nodeEnv === 'development') {
      console.log(`[Email Dev Preview] To: ${to} | Subject: ${subject}\n${text}`);
    }
    return { sent: false, mode: 'dev-preview' };
  }

  await activeTransporter.sendMail({
    from: env.smtp.from,
    to,
    subject,
    text,
    html,
  });
  return { sent: true, mode: 'smtp' };
}

export async function sendVerificationEmail({ to, fullName, token }) {
  const verifyUrl = `${env.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
  return sendMail({
    to,
    subject: 'Verify your CAMPUS account email',
    text: `Hi ${fullName},\n\nWelcome to CAMPUS! Verify your email by visiting:\n${verifyUrl}\n\nThis link expires in 24 hours.`,
    html: `<p>Hi <strong>${fullName}</strong>,</p><p>Welcome to <strong>CAMPUS</strong>! Verify your email by clicking below:</p><p><a href="${verifyUrl}">Verify Email Address</a></p><p>This link expires in 24 hours.</p>`,
  });
}

export async function sendPasswordResetEmail({ to, fullName, token }) {
  const resetUrl = `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  return sendMail({
    to,
    subject: 'Reset your CAMPUS password',
    text: `Hi ${fullName},\n\nReset your CAMPUS password using the link below:\n${resetUrl}\n\nThis link expires in 1 hour.`,
    html: `<p>Hi <strong>${fullName}</strong>,</p><p>Reset your CAMPUS password using the link below:</p><p><a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour.</p>`,
  });
}
