/**
 * src/services/notification.service.ts
 *
 * Real-time notification services supporting actual Twilio and Nodemailer integration.
 * Fallbacks to console mocks if credentials are not configured.
 */

import twilio from 'twilio';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

// ── SMS Dispatcher (Twilio) ───────────────────────────────────

export async function sendSms(to: string, body: string): Promise<boolean> {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER } = env;

  if (TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_PHONE_NUMBER) {
    try {
      const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
      await client.messages.create({
        to,
        from: TWILIO_PHONE_NUMBER,
        body,
      });
      console.log(`[SMS] Real-time message successfully sent to ${to} via Twilio.`);
      return true;
    } catch (err) {
      console.error('[SMS] Real-time Twilio sending failed. Error:', err);
      return false;
    }
  } else {
    console.log(`[SMS MOCK] Twilio not configured. SMS content to ${to}:\n  "${body}"`);
    return true;
  }
}

// ── Email Dispatcher (Nodemailer SMTP) ─────────────────────────

export interface EmailParams {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export async function sendEmail(params: EmailParams): Promise<boolean> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = env;

  if (SMTP_HOST && SMTP_PORT && SMTP_USER && SMTP_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        host: SMTP_HOST,
        port: SMTP_PORT,
        secure: SMTP_PORT === 465, // true for port 465, false for other ports
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      });

      await transporter.sendMail({
        from: SMTP_FROM,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });

      console.log(`[Email] Real-time mail successfully sent to ${params.to} via SMTP.`);
      return true;
    } catch (err) {
      console.error('[Email] Real-time SMTP sending failed. Error:', err);
      return false;
    }
  } else {
    console.log(`[Email MOCK] SMTP not configured. Email to ${params.to}: Subject: "${params.subject}"\n  Body: "${params.text}"`);
    return true;
  }
}

// ── Email Templates & Decoupled Send Helpers ──────────────────

/**
 * Renders a premium responsive HTML email template using SafeRoam design tokens:
 * Warm Ivory (#FCFBF8) background, Soft Linen (#F5F2EC) container,
 * Rich Graphite (#242826) action button, and Forest Sage (#5E8A69) header accents.
 */
export function getEmailHtmlTemplate(title: string, bodyHtml: string, actionUrl?: string, actionText?: string): string {
  const buttonHtml = actionUrl && actionText
    ? `
      <div style="margin: 32px 0; text-align: center;">
        <a href="${actionUrl}" style="background-color: #242826; color: #FCFBF8; padding: 14px 28px; text-decoration: none; border-radius: 14px; font-weight: bold; display: inline-block; font-family: 'Plus Jakarta Sans', -apple-system, sans-serif; transition: transform 0.2s ease-in-out;">
          ${actionText}
        </a>
      </div>
    `
    : '';

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${title}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:wght@700&family=Plus+Jakarta+Sans:wght@400;700&display=swap');
        body {
          background-color: #FCFBF8;
          color: #242826;
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          margin: 0;
          padding: 0;
          -webkit-font-smoothing: antialiased;
        }
        .container {
          max-width: 600px;
          margin: 40px auto;
          background-color: #F5F2EC;
          border-radius: 24px;
          padding: 40px;
          box-shadow: 0 24px 60px rgba(36, 40, 38, 0.05);
          border: 1px solid #EEE9E0;
        }
        .header {
          text-align: center;
          margin-bottom: 32px;
          font-family: 'Fraunces', serif;
          font-weight: 700;
          color: #5E8A69;
          font-size: 28px;
        }
        .content {
          font-size: 16px;
          line-height: 1.6;
          color: #242826;
        }
        .footer {
          margin-top: 40px;
          text-align: center;
          font-size: 13px;
          color: #9C978D;
          border-top: 1px solid #EEE9E0;
          padding-top: 20px;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          SafeRoam
        </div>
        <div class="content">
          ${bodyHtml}
          ${buttonHtml}
        </div>
        <div class="footer">
          &copy; ${new Date().getFullYear()} SafeRoam. All rights reserved. <br>
          Your premium, passive personal safety platform.
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Sends a password reset email using the premium HTML email template.
 */
export async function sendPasswordResetEmail(to: string, userName: string, resetUrl: string): Promise<boolean> {
  const subject = 'SafeRoam Password Reset Request';
  const text = `Hello ${userName},\n\nYou requested a password reset for your SafeRoam account. Please click the link below to reset your password:\n\n${resetUrl}\n\nThis link expires in 15 minutes. If you did not request this, you can ignore this email.`;
  
  const bodyHtml = `
    <p>Hello ${userName},</p>
    <p>You requested a password reset for your SafeRoam account. Please click the button below to safely reset your password:</p>
    <p style="color: #9C978D; font-size: 14px; margin-top: 20px;">This link will expire in 15 minutes. If you did not request a password reset, you can safely ignore this email.</p>
  `;
  
  const html = getEmailHtmlTemplate(subject, bodyHtml, resetUrl, 'Reset Password');
  return sendEmail({ to, subject, text, html });
}
