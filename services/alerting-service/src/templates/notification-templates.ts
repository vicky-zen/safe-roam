export type TemplateChannel = 'email' | 'sms';

export type NotificationTemplateId =
  // User & trusted contact templates
  | 'verification_code'
  | 'welcome_account'
  | 'duplicate_registration_notice'
  | 'password_reset'
  | 'password_changed'
  | 'mfa_status_changed'
  | 'account_deletion_scheduled'
  | 'account_deletion_canceled'
  | 'trusted_contact_added'
  | 'journey_started'
  | 'journey_completed'
  | 'checkin_reminder'
  | 'checkin_missed'
  | 'emergency_alert'
  | 'covert_duress_alert'
  | 'alert_acknowledged'
  | 'alert_resolved'
  | 'zone_report_submitted'
  // Administrator templates
  | 'admin_critical_alert'
  | 'admin_escalation_timeout'
  | 'admin_security_anomaly'
  | 'admin_zone_pending_review'
  | 'admin_account_suspended'
  | 'admin_system_incident'
  | 'admin_privilege_grant';

export interface RenderedNotificationTemplate {
  readonly templateId: NotificationTemplateId;
  readonly channel: TemplateChannel;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
}

export type TemplateVariables = Record<string, string | number | boolean | null | undefined>;

const DEFAULT_EMERGENCY_NUMBER = '112';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function str(vars: TemplateVariables, key: string, fallback = ''): string {
  const val = vars[key];
  if (val === null || val === undefined) return fallback;
  const trimmed = String(val).trim();
  return trimmed || fallback;
}

function num(vars: TemplateVariables, key: string, fallback: number): number {
  const val = vars[key];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function bool(vars: TemplateVariables, key: string): boolean {
  const val = vars[key];
  return val === true || val === 'true';
}

interface HtmlEmailOptions {
  readonly badge?: string;
  readonly tone?: 'neutral' | 'emergency' | 'warning' | 'success';
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly highlightBox?: { readonly label: string; readonly value: string };
  readonly action?: { readonly label: string; readonly url: string };
  readonly emergencyNumber?: string;
  readonly showEmergencyCallout?: boolean;
  readonly footerNote?: string;
}

function renderHtmlEmail(options: HtmlEmailOptions): string {
  const tone = options.tone ?? 'neutral';
  const accentBg =
    tone === 'emergency'
      ? '#C9243F'
      : tone === 'warning'
        ? '#8F4F06'
        : tone === 'success'
          ? '#146B46'
          : '#111318';
  const badgeBg =
    tone === 'emergency'
      ? '#FFF1F3'
      : tone === 'warning'
        ? '#FEF6E7'
        : tone === 'success'
          ? '#ECF8F2'
          : '#F4F1EC';
  const badgeInk =
    tone === 'emergency'
      ? '#8E142B'
      : tone === 'warning'
        ? '#783F04'
        : tone === 'success'
          ? '#0F5134'
          : '#111318';
  const emergencyNumber = options.emergencyNumber ?? DEFAULT_EMERGENCY_NUMBER;

  const badgeHtml = options.badge
    ? `<p style="margin:0 0 12px 0;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${badgeBg};color:${badgeInk};font-size:12px;font-weight:700;letter-spacing:0.02em;">${escapeHtml(
        options.badge
      )}</span></p>`
    : '';

  const paragraphsHtml = options.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.55;color:#111318;">${escapeHtml(p)}</p>`
    )
    .join('\n');

  const highlightHtml = options.highlightBox
    ? `<div style="margin:18px 0;padding:16px;border-radius:12px;background:#F4F1EC;border:1px solid #E8E3DC;">
        <p style="margin:0 0 6px 0;font-size:12px;font-weight:700;color:#57534E;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(
          options.highlightBox.label
        )}</p>
        <p style="margin:0;font-family:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace;font-size:20px;font-weight:700;color:#111318;letter-spacing:0.08em;word-break:break-word;">${escapeHtml(
          options.highlightBox.value
        )}</p>
      </div>`
    : '';

  const safeActionUrl = sanitizeHttpUrl(options.action?.url);
  const actionHtml =
    options.action && safeActionUrl
      ? `<p style="margin:20px 0 6px 0;">
          <a href="${escapeHtml(safeActionUrl)}" style="display:inline-block;padding:13px 22px;border-radius:10px;background:${accentBg};color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;">${escapeHtml(
            options.action.label
          )}</a>
        </p>
        <p style="margin:6px 0 0 0;font-size:12px;color:#57534E;word-break:break-all;">Or open: <a href="${escapeHtml(
          safeActionUrl
        )}" style="color:#1E4E8C;">${escapeHtml(safeActionUrl)}</a></p>`
      : '';

  const emergencyHtml = options.showEmergencyCallout
    ? `<div style="margin:20px 0 0 0;padding:14px 16px;border-radius:10px;background:#FFF1F3;border:1px solid #C9243F;">
        <p style="margin:0;font-size:14px;font-weight:700;color:#8E142B;">Immediate danger? Call ${escapeHtml(
          emergencyNumber
        )} right away.</p>
      </div>`
    : '';

  const footerText =
    options.footerNote ??
    'SafeRoam personal safety. Do not reply to automated security alerts unless instructed.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(options.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#FAF9F7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Atkinson Hyperlegible',Arial,sans-serif;color:#111318;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#FAF9F7;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E8E3DC;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="height:4px;background:${accentBg};font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:24px 24px 20px 24px;">
              <p style="margin:0 0 18px 0;font-size:14px;font-weight:700;color:#111318;letter-spacing:-0.01em;">SafeRoam</p>
              ${badgeHtml}
              <h1 style="margin:0 0 14px 0;font-size:22px;line-height:1.3;font-weight:700;color:#111318;">${escapeHtml(
                options.heading
              )}</h1>
              ${paragraphsHtml}
              ${highlightHtml}
              ${actionHtml}
              ${emergencyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;background:#F4F1EC;border-top:1px solid #E8E3DC;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:#57534E;">${escapeHtml(footerText)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildLocationText(vars: TemplateVariables): { text: string; mapUrl: string | null } {
  const lat = str(vars, 'lastLat');
  const lng = str(vars, 'lastLng');
  const explicitMapUrl = sanitizeHttpUrl(str(vars, 'mapUrl'));
  if (explicitMapUrl) {
    return { text: `Last known location: ${explicitMapUrl}`, mapUrl: explicitMapUrl };
  }
  if (lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
    return { text: `Last known location: ${mapUrl}`, mapUrl };
  }
  return { text: 'Location unknown (not shared).', mapUrl: null };
}

export const ALL_NOTIFICATION_TEMPLATE_IDS: readonly NotificationTemplateId[] = [
  'verification_code',
  'welcome_account',
  'duplicate_registration_notice',
  'password_reset',
  'password_changed',
  'mfa_status_changed',
  'account_deletion_scheduled',
  'account_deletion_canceled',
  'trusted_contact_added',
  'journey_started',
  'journey_completed',
  'checkin_reminder',
  'checkin_missed',
  'emergency_alert',
  'covert_duress_alert',
  'alert_acknowledged',
  'alert_resolved',
  'zone_report_submitted',
  'admin_critical_alert',
  'admin_escalation_timeout',
  'admin_security_anomaly',
  'admin_zone_pending_review',
  'admin_account_suspended',
  'admin_system_incident',
  'admin_privilege_grant',
];

export function renderNotificationTemplate(
  templateId: NotificationTemplateId,
  channel: TemplateChannel,
  variables: TemplateVariables = {}
): RenderedNotificationTemplate {
  const emergencyNumber = str(variables, 'emergencyNumber', DEFAULT_EMERGENCY_NUMBER);
  const recipientName = str(variables, 'recipientName', 'SafeRoam user');
  const userName = str(variables, 'userName', 'SafeRoam user');

  switch (templateId) {
    case 'verification_code': {
      const code = str(variables, 'code', '000000');
      const expiryMinutes = num(variables, 'expiryMinutes', 10);
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam verification',
          text: `Your SafeRoam verification code is ${code}. It expires in ${expiryMinutes} minutes.`,
        };
      }
      const subject = 'Your SafeRoam verification code';
      const paragraphs = [
        `Hi ${recipientName},`,
        `Use the code below to verify your contact details. It expires in ${expiryMinutes} minutes.`,
        'If you did not request this code, you can safely ignore this email.',
      ];
      return {
        templateId,
        channel,
        subject,
        text: `Your SafeRoam verification code is ${code}. It expires in ${expiryMinutes} minutes. If you did not request this, you can safely ignore this email.`,
        html: renderHtmlEmail({
          badge: 'Verification',
          heading: 'Verify your SafeRoam contact',
          paragraphs,
          highlightBox: { label: 'Verification code', value: code },
        }),
      };
    }

    case 'welcome_account': {
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'Welcome to SafeRoam',
          text: `Welcome to SafeRoam, ${recipientName}. Add a trusted contact so alerts can reach them. In an emergency, call ${emergencyNumber}.`,
        };
      }
      const subject = 'Welcome to SafeRoam';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, welcome to SafeRoam. Add at least one trusted contact and verify your email or phone so safety alerts can reach you. In an immediate emergency, always call ${emergencyNumber}. Open SafeRoam: ${appUrl}`,
        html: renderHtmlEmail({
          badge: 'Welcome',
          tone: 'success',
          heading: 'Your SafeRoam account is ready',
          paragraphs: [
            `Hi ${recipientName},`,
            'To make sure help can reach your circle quickly, add at least one trusted contact and verify your email and phone number.',
          ],
          action: { label: 'Open SafeRoam', url: appUrl },
          emergencyNumber,
          showEmergencyCallout: true,
        }),
      };
    }

    case 'duplicate_registration_notice': {
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam sign-up attempt',
          text: 'Someone tried to create a SafeRoam account using your details. If it was you, sign in instead.',
        };
      }
      const subject = 'Attempt to sign up with your SafeRoam email';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, someone tried to create a new SafeRoam account using this email address. Your existing account is unchanged. If this was you, sign in or reset your password at ${appUrl}. If it was not you, you can safely ignore this email.`,
        html: renderHtmlEmail({
          badge: 'Security notice',
          tone: 'warning',
          heading: 'Existing account sign-up attempt',
          paragraphs: [
            `Hi ${recipientName},`,
            'Someone tried to create a new SafeRoam account using your email address. Your existing account was not changed.',
            'If this was you, sign in or use Forgot password. If not, no action is needed.',
          ],
          action: { label: 'Go to sign in', url: appUrl },
        }),
      };
    }

    case 'password_reset': {
      const resetCode = str(variables, 'resetCode');
      const resetUrl = str(variables, 'resetUrl');
      const expiryMinutes = num(variables, 'expiryMinutes', 30);
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam password reset',
          text: `Your SafeRoam password reset code is ${resetCode}. It expires in ${expiryMinutes} minutes. Resetting clears your covert duress code.`,
        };
      }
      const subject = 'Reset your SafeRoam password';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, use this one-time code to reset your SafeRoam password: ${resetCode}. It expires in ${expiryMinutes} minutes. For security, resetting your password clears your covert duress code—set it again in Settings afterward if you use one.${resetUrl ? ` Reset link: ${resetUrl}` : ''} If you did not request this, you can safely ignore this email.`,
        html: renderHtmlEmail({
          badge: 'Password reset',
          tone: 'warning',
          heading: 'Reset your password',
          paragraphs: [
            `Hi ${recipientName},`,
            `Enter the one-time reset code below within ${expiryMinutes} minutes.`,
            'For security, resetting your password clears your covert duress code. Set it again in Settings afterward if you use one.',
          ],
          highlightBox: resetCode ? { label: 'One-time reset code', value: resetCode } : undefined,
          action: resetUrl ? { label: 'Reset password', url: resetUrl } : undefined,
        }),
      };
    }

    case 'password_changed': {
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam password updated',
          text: 'Your SafeRoam password was changed. If this was not you, reset it right away.',
        };
      }
      const subject = 'Your SafeRoam password was changed';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, your SafeRoam primary password was just updated. If you did not make this change, recover your account right away at ${appUrl}.`,
        html: renderHtmlEmail({
          badge: 'Security alert',
          tone: 'warning',
          heading: 'Your password was changed',
          paragraphs: [
            `Hi ${recipientName},`,
            'Your SafeRoam primary password was just updated.',
            'If you did not make this change, recover your account right away.',
          ],
          action: { label: 'Open SafeRoam', url: appUrl },
        }),
      };
    }

    case 'mfa_status_changed': {
      const enabled = bool(variables, 'enabled');
      const actionLabel = enabled ? 'turned on' : 'turned off';
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam 2-factor update',
          text: `Two-factor authentication was ${actionLabel} on your SafeRoam account. If this was not you, secure your account immediately.`,
        };
      }
      const subject = `Two-factor authentication ${actionLabel} on SafeRoam`;
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, two-factor authentication was ${actionLabel} on your SafeRoam account. If you did not make this change, secure your account immediately at ${appUrl}.`,
        html: renderHtmlEmail({
          badge: 'Account security',
          tone: enabled ? 'success' : 'warning',
          heading: `Two-factor authentication ${actionLabel}`,
          paragraphs: [
            `Hi ${recipientName},`,
            `Two-factor authentication was just ${actionLabel} on your SafeRoam account.`,
            'If you did not make this change, sign in and review your security settings right away.',
          ],
          action: { label: 'Review settings', url: appUrl },
        }),
      };
    }

    case 'account_deletion_scheduled': {
      const scheduledFor = str(variables, 'scheduledFor', 'in 30 days');
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam account deletion scheduled',
          text: `Your SafeRoam account is scheduled for deletion on ${scheduledFor}. Sign in before then to cancel.`,
        };
      }
      const subject = 'SafeRoam account deletion scheduled';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, your SafeRoam account is scheduled to be deleted on ${scheduledFor}. Sign back in before that date to cancel automatically.`,
        html: renderHtmlEmail({
          badge: 'Account update',
          tone: 'warning',
          heading: 'Account deletion scheduled',
          paragraphs: [
            `Hi ${recipientName},`,
            `Your SafeRoam account is scheduled for final deletion on ${scheduledFor}.`,
            'Changed your mind? Sign back in before that date and the deletion request will be canceled automatically.',
          ],
          action: { label: 'Sign in to cancel', url: appUrl },
        }),
      };
    }

    case 'account_deletion_canceled': {
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam deletion canceled',
          text: 'Your scheduled SafeRoam account deletion has been canceled. Your account remains active.',
        };
      }
      const subject = 'SafeRoam account deletion canceled';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, welcome back. Your scheduled SafeRoam account deletion has been canceled and your account remains active.`,
        html: renderHtmlEmail({
          badge: 'Account active',
          tone: 'success',
          heading: 'Account deletion canceled',
          paragraphs: [
            `Hi ${recipientName},`,
            'Your scheduled SafeRoam account deletion has been canceled. Your account, trusted contacts, and settings remain active.',
          ],
          action: { label: 'Open SafeRoam', url: appUrl },
        }),
      };
    }

    case 'trusted_contact_added': {
      const appUrl = str(variables, 'appUrl', 'https://saferoam.app');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam trusted contact',
          text: `${userName} added you as a trusted contact on SafeRoam. You may receive alerts if they need help. In danger, call ${emergencyNumber}.`,
        };
      }
      const subject = `${userName} added you as a SafeRoam trusted contact`;
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, ${userName} added you as a trusted contact on SafeRoam. You may receive emergency alerts or live journey links if they ask for help. In an immediate emergency, call ${emergencyNumber}.`,
        html: renderHtmlEmail({
          badge: 'Trusted circle',
          heading: `${userName} added you as a trusted contact`,
          paragraphs: [
            `Hi ${recipientName},`,
            `${userName} chose you to receive safety alerts and live journey links if they need help.`,
            'You do not need a SafeRoam account to open an alert link and respond.',
          ],
          action: { label: 'Learn more', url: appUrl },
          emergencyNumber,
          showEmergencyCallout: true,
        }),
      };
    }

    case 'journey_started': {
      const destination = str(variables, 'destAddress', 'a monitored destination');
      const trackingUrl = str(variables, 'trackingUrl');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: `SafeRoam journey: ${userName}`,
          text: `${userName} started a SafeRoam journey to ${destination}.${trackingUrl ? ` Live link: ${trackingUrl}` : ''}`,
        };
      }
      const subject = `${userName} is sharing a SafeRoam journey`;
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, ${userName} started a SafeRoam journey to ${destination}.${trackingUrl ? ` Follow live updates until they end the journey: ${trackingUrl}` : ''} The link stops working as soon as the journey ends.`,
        html: renderHtmlEmail({
          badge: 'Live journey',
          tone: 'success',
          heading: `${userName} started a journey`,
          paragraphs: [
            `Hi ${recipientName},`,
            `${userName} is heading to ${destination} and shared this journey with you.`,
            'Live sharing expires automatically when they end the journey.',
          ],
          action: trackingUrl ? { label: 'Open live tracking', url: trackingUrl } : undefined,
        }),
      };
    }

    case 'journey_completed': {
      const endedAt = str(variables, 'endedAt');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: `${userName} arrived safely`,
          text: `${userName} confirmed they arrived safely on SafeRoam${endedAt ? ` at ${endedAt}` : ''}. Live sharing has stopped.`,
        };
      }
      const subject = `${userName} confirmed they arrived safely`;
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, ${userName} confirmed they arrived safely${endedAt ? ` at ${endedAt}` : ''}. Live sharing has stopped.`,
        html: renderHtmlEmail({
          badge: 'Arrived safely',
          tone: 'success',
          heading: `${userName} arrived safely`,
          paragraphs: [
            `Hi ${recipientName},`,
            `${userName} confirmed they arrived safely${endedAt ? ` at ${endedAt}` : ''}.`,
            'Live sharing has now stopped.',
          ],
        }),
      };
    }

    case 'checkin_reminder': {
      const deadline = str(variables, 'deadline', 'soon');
      const note = str(variables, 'message');
      const responseUrl = str(variables, 'responseUrl', 'https://saferoam.app/checkins');
      const notePart = note ? ` ("${note}")` : '';
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam Check-in Reminder',
          text: `SafeRoam reminder: your check-in${notePart} is due at ${deadline}. Confirm you are safe: ${responseUrl}`,
        };
      }
      const subject = 'SafeRoam Check-in Reminder';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, your SafeRoam safety check-in${notePart} is due at ${deadline}. Tap "I'm safe" before the deadline to prevent an alert to your trusted contacts: ${responseUrl}`,
        html: renderHtmlEmail({
          badge: 'Check-in due',
          tone: 'warning',
          heading: 'Time to check in',
          paragraphs: [
            `Hi ${recipientName},`,
            `Your safety check-in${notePart} is due at ${deadline}.`,
            'Tap "I\'m safe" before the deadline so SafeRoam does not alert your trusted contacts.',
          ],
          action: { label: "I'm safe", url: responseUrl },
        }),
      };
    }

    case 'checkin_missed': {
      const deadline = str(variables, 'deadline', 'the scheduled time');
      const note = str(variables, 'message');
      const responseUrl = str(variables, 'responseUrl');
      const loc = buildLocationText(variables);
      const notePart = note ? ` Note: "${note}".` : '';
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: `Missed check-in: ${userName}`,
          text: `SafeRoam: ${userName} missed their check-in due ${deadline}.${notePart} ${loc.text} Respond: ${responseUrl} Call ${emergencyNumber} if urgent.`,
        };
      }
      const subject = `[SafeRoam] Missed check-in for ${userName}`;
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, ${userName} missed their SafeRoam safety check-in due at ${deadline}.${notePart} Please check on them and respond here: ${responseUrl}. ${loc.text} Call ${emergencyNumber} if you think they are in danger.`,
        html: renderHtmlEmail({
          badge: 'Missed check-in',
          tone: 'emergency',
          heading: `${userName} missed a check-in`,
          paragraphs: [
            `Hi ${recipientName},`,
            `${userName} did not confirm their safety check-in due at ${deadline}.${notePart}`,
            loc.text,
          ],
          action: responseUrl ? { label: 'Open alert & respond', url: responseUrl } : undefined,
          emergencyNumber,
          showEmergencyCallout: true,
        }),
      };
    }

    case 'emergency_alert': {
      const alertType = str(variables, 'alertType', 'sos').replace(/_/g, ' ').toUpperCase();
      const severity = str(variables, 'severity', 'critical');
      const escalationLevel = num(variables, 'escalationLevel', 1);
      const responseUrl = str(variables, 'responseUrl');
      const loc = buildLocationText(variables);
      const escPrefix = escalationLevel > 1 ? `ESCALATION L${escalationLevel} ` : '';
      const subject = `[SafeRoam ${escPrefix}${severity.toUpperCase()}] ${alertType} alert for ${userName}`;
      const body =
        escalationLevel > 1
          ? `ESCALATED (Level ${escalationLevel}) SafeRoam alert for ${userName} (${alertType}) remains unanswered. Hi ${recipientName}, please check on them immediately and acknowledge here: ${responseUrl}. ${loc.text} Call ${emergencyNumber} if urgent.`
          : `URGENT SafeRoam alert for ${userName} (${alertType}, severity: ${severity}). Hi ${recipientName}, please check on them immediately and acknowledge here: ${responseUrl}. ${loc.text} Call ${emergencyNumber} if urgent.`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text: body };
      }
      return {
        templateId,
        channel,
        subject,
        text: body,
        html: renderHtmlEmail({
          badge: escalationLevel > 1 ? `Escalation Level ${escalationLevel}` : `${alertType} alert`,
          tone: 'emergency',
          heading: `${userName} may need help`,
          paragraphs: [
            `Hi ${recipientName},`,
            escalationLevel > 1
              ? `An unanswered SafeRoam alert (${alertType}) for ${userName} has escalated to Level ${escalationLevel}. Please check on them right away.`
              : `${userName} triggered a SafeRoam alert (${alertType}, priority: ${severity}). Please check on them right away.`,
            loc.text,
          ],
          action: responseUrl ? { label: 'Open alert & respond', url: responseUrl } : undefined,
          emergencyNumber,
          showEmergencyCallout: true,
        }),
      };
    }

    case 'covert_duress_alert': {
      const escalationLevel = num(variables, 'escalationLevel', 1);
      const responseUrl = str(variables, 'responseUrl');
      const loc = buildLocationText(variables);
      const escPrefix = escalationLevel > 1 ? `ESCALATION L${escalationLevel} ` : '';
      const subject = `[SafeRoam ${escPrefix}COVERT DURESS] Silent emergency alert for ${userName}`;
      const body =
        escalationLevel > 1
          ? `ESCALATED (Level ${escalationLevel}) COVERT DURESS ALERT for ${userName} remains unanswered. They signed in with their silent duress code. Hi ${recipientName}, do NOT call or message their device directly in a way that could alert someone nearby. Check on them discreetly or contact emergency services (${emergencyNumber}), and acknowledge here: ${responseUrl}. ${loc.text}`
          : `COVERT DURESS ALERT for ${userName}. They signed in with their silent duress code. Hi ${recipientName}, do NOT call or message their device directly in a way that could alert someone nearby. Check on them discreetly or contact emergency services (${emergencyNumber}), and acknowledge here: ${responseUrl}. ${loc.text}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text: body };
      }
      return {
        templateId,
        channel,
        subject,
        text: body,
        html: renderHtmlEmail({
          badge: escalationLevel > 1 ? `Silent duress · Level ${escalationLevel}` : 'Silent duress alert',
          tone: 'emergency',
          heading: `Silent emergency alert for ${userName}`,
          paragraphs: [
            `Hi ${recipientName},`,
            `${userName} signed in using their silent duress code.`,
            'Do NOT call or message their device directly in a way that could alert someone nearby. Check on them discreetly or contact emergency services.',
            loc.text,
          ],
          action: responseUrl ? { label: 'Acknowledge discreetly', url: responseUrl } : undefined,
          emergencyNumber,
          showEmergencyCallout: true,
        }),
      };
    }

    case 'alert_acknowledged': {
      const responderName = str(variables, 'responderName', 'A trusted contact');
      const outcome = str(variables, 'outcome', 'acknowledged');
      const calledEmergency = outcome === 'called_emergency';
      const detail = calledEmergency
        ? `${responderName} reported that they called ${emergencyNumber}.`
        : `${responderName} acknowledged the alert and is responding.`;
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam alert update',
          text: `SafeRoam update for ${userName}: ${detail} Further automated escalation is paused.`,
        };
      }
      const subject = `SafeRoam update: ${responderName} responded`;
      return {
        templateId,
        channel,
        subject,
        text: `${detail} Further automated escalation levels have been paused for ${userName}'s alert.`,
        html: renderHtmlEmail({
          badge: 'Response recorded',
          tone: 'success',
          heading: `${responderName} responded`,
          paragraphs: [
            detail,
            'Further automated escalation levels have been paused.',
          ],
        }),
      };
    }

    case 'alert_resolved': {
      const resolvedAt = str(variables, 'resolvedAt');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam alert resolved',
          text: `SafeRoam: ${userName}'s alert has been marked safe and resolved${resolvedAt ? ` at ${resolvedAt}` : ''}.`,
        };
      }
      const subject = `SafeRoam alert resolved for ${userName}`;
      return {
        templateId,
        channel,
        subject,
        text: `${userName}'s SafeRoam alert has been marked safe and resolved${resolvedAt ? ` at ${resolvedAt}` : ''}.`,
        html: renderHtmlEmail({
          badge: 'Resolved',
          tone: 'success',
          heading: 'Alert marked safe and resolved',
          paragraphs: [
            `${userName}'s SafeRoam alert has been marked safe and resolved${resolvedAt ? ` at ${resolvedAt}` : ''}.`,
          ],
        }),
      };
    }

    case 'zone_report_submitted': {
      const category = str(variables, 'category', 'safety notice').replace(/_/g, ' ');
      if (channel === 'sms') {
        return {
          templateId,
          channel,
          subject: 'SafeRoam report received',
          text: `Thank you. Your anonymous ${category} report was received and queued for review.`,
        };
      }
      const subject = 'Your anonymous SafeRoam safety report was received';
      return {
        templateId,
        channel,
        subject,
        text: `Hi ${recipientName}, thank you for submitting an anonymous ${category} report. Your name is never shown publicly.`,
        html: renderHtmlEmail({
          badge: 'Community safety',
          tone: 'success',
          heading: 'Report received',
          paragraphs: [
            `Hi ${recipientName},`,
            `Your anonymous ${category} report has been received.`,
            'Your name is never displayed on the public community feed.',
          ],
        }),
      };
    }

    // ── Administrator Templates ─────────────────────────────────────────
    case 'admin_critical_alert': {
      const alertId = str(variables, 'alertId', 'unknown');
      const alertType = str(variables, 'alertType', 'sos').replace(/_/g, ' ').toUpperCase();
      const severity = str(variables, 'severity', 'critical').toUpperCase();
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/alerts');
      const loc = buildLocationText(variables);
      const subject = `[Admin ${severity}] ${alertType} alert (${alertId})`;
      const text = `SafeRoam Admin Alert: ${alertType} (${severity}) triggered for ${userName}. Alert ID: ${alertId}. ${loc.text} Triage in Admin Console: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: `Admin · ${severity}`,
          tone: 'emergency',
          heading: `${alertType} alert requires triage`,
          paragraphs: [
            `An alert was raised for ${userName}.`,
            loc.text,
          ],
          highlightBox: { label: 'Alert ID', value: alertId },
          action: { label: 'Open Alerts queue', url: consoleUrl },
        }),
      };
    }

    case 'admin_escalation_timeout': {
      const alertId = str(variables, 'alertId', 'unknown');
      const attempts = num(variables, 'levelsExhausted', 0);
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/escalations');
      const subject = `[Admin Escalation] Unacknowledged alert ${alertId}`;
      const text = `SafeRoam Admin: All ${attempts} trusted-contact escalation level(s) for ${userName}'s alert (${alertId}) went unanswered. Review immediately: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: 'Escalation timeout',
          tone: 'emergency',
          heading: 'Trusted-contact escalation unanswered',
          paragraphs: [
            `All ${attempts} trusted-contact escalation level(s) for ${userName} went unanswered.`,
            'Review the dispatch log and take action if needed.',
          ],
          highlightBox: { label: 'Alert ID', value: alertId },
          action: { label: 'Open Escalations', url: consoleUrl },
        }),
      };
    }

    case 'admin_security_anomaly': {
      const eventType = str(variables, 'eventType', 'suspicious_login').replace(/_/g, ' ');
      const detail = str(variables, 'detail', 'Unusual authentication activity detected.');
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/security');
      const subject = `[Admin Security] ${eventType}`;
      const text = `SafeRoam Security Alert: ${eventType}. ${detail} Review: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: 'Security ops',
          tone: 'warning',
          heading: `Security event: ${eventType}`,
          paragraphs: [detail],
          action: { label: 'Open Security Ops', url: consoleUrl },
        }),
      };
    }

    case 'admin_zone_pending_review': {
      const zoneId = str(variables, 'zoneId', 'unknown');
      const category = str(variables, 'category', 'safety_notice').replace(/_/g, ' ');
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/zones');
      const subject = `[Admin Moderation] New ${category} zone report`;
      const text = `SafeRoam Admin: New community report (${category}, ID: ${zoneId}) is pending verification. Review: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: 'Moderation queue',
          tone: 'warning',
          heading: 'New community zone report',
          paragraphs: [`A new anonymous ${category} report is waiting for verification.`],
          highlightBox: { label: 'Zone ID', value: zoneId },
          action: { label: 'Review zones', url: consoleUrl },
        }),
      };
    }

    case 'admin_account_suspended': {
      const reason = str(variables, 'reason', 'Policy violation');
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/users');
      const subject = `[SafeRoam] Account suspended`;
      const text = `Account notice for ${userName}: suspended. Reason: ${reason}.`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: 'Account action',
          tone: 'warning',
          heading: 'Account suspended',
          paragraphs: [`Account: ${userName}`, `Reason: ${reason}`],
          action: { label: 'Open Citizens', url: consoleUrl },
        }),
      };
    }

    case 'admin_system_incident': {
      const incidentId = str(variables, 'incidentId', 'unknown');
      const priority = str(variables, 'priority', 'P2').toUpperCase();
      const summary = str(variables, 'summary', 'Service degradation detected.');
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/incidents');
      const subject = `[Admin ${priority}] Incident ${incidentId}: ${summary}`;
      const text = `SafeRoam Incident (${priority}) ${incidentId}: ${summary}. View: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: `Incident · ${priority}`,
          tone: priority === 'P1' ? 'emergency' : 'warning',
          heading: summary,
          paragraphs: ['Review live telemetry and delivery backlog in the Incidents view.'],
          highlightBox: { label: 'Incident ID', value: incidentId },
          action: { label: 'Open Incidents', url: consoleUrl },
        }),
      };
    }

    case 'admin_privilege_grant': {
      const grantAction = str(variables, 'grantAction', 'granted');
      const role = str(variables, 'role', 'admin');
      const expiresAt = str(variables, 'expiresAt');
      const consoleUrl = str(variables, 'consoleUrl', 'https://admin.saferoam.app/governance');
      const subject = `[Admin Governance] Privilege ${grantAction} (${role})`;
      const text = `SafeRoam Governance: Temporary "${role}" privilege was ${grantAction} for ${userName}${expiresAt ? ` (expires ${expiresAt})` : ''}. Audit: ${consoleUrl}`;
      if (channel === 'sms') {
        return { templateId, channel, subject, text };
      }
      return {
        templateId,
        channel,
        subject,
        text,
        html: renderHtmlEmail({
          badge: 'Governance',
          tone: 'warning',
          heading: `Temporary privilege ${grantAction}`,
          paragraphs: [
            `User: ${userName}`,
            `Role: ${role}${expiresAt ? ` (expires ${expiresAt})` : ''}`,
          ],
          action: { label: 'Open Governance', url: consoleUrl },
        }),
      };
    }
  }
}
