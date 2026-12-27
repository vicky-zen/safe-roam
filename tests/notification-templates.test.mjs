import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import {
  ALL_NOTIFICATION_TEMPLATE_IDS,
  escapeHtml,
  renderNotificationTemplate,
  sanitizeHttpUrl,
} from '../services/alerting-service/dist/templates/notification-templates.js';

const SAMPLE_VARS = {
  recipientName: 'Meera Rao',
  userName: 'Asha Rao',
  code: '482913',
  resetCode: '991122',
  resetUrl: 'https://saferoam.app/?resetToken=abc123',
  appUrl: 'https://saferoam.app',
  trackingUrl: 'https://saferoam.app/track/tok123',
  responseUrl: 'https://saferoam.app/respond/resp123',
  consoleUrl: 'https://admin.saferoam.app/alerts',
  destAddress: 'Indiranagar Metro',
  deadline: '2026-12-27 21:30',
  endedAt: '2026-12-27 21:15',
  resolvedAt: '2026-12-27 21:20',
  scheduledFor: '2027-01-26',
  message: 'Reaching home soon',
  alertId: 'alert-001',
  alertType: 'manual_sos',
  severity: 'critical',
  escalationLevel: 2,
  levelsExhausted: 3,
  lastLat: '12.9716',
  lastLng: '77.5946',
  responderName: 'Priya',
  outcome: 'called_emergency',
  category: 'poor_lighting',
  zoneId: 'zone-001',
  eventType: 'impossible_travel',
  detail: 'Login from two distant cities within 10 minutes.',
  reason: 'Repeated abuse reports',
  incidentId: 'INC-42',
  priority: 'P1',
  summary: 'SMS delivery error spike',
  grantAction: 'granted',
  role: 'moderator',
  expiresAt: '2026-12-28 12:00',
  enabled: true,
  emergencyNumber: '112',
};

test('all 25 notification templates render cleanly for both email and SMS', () => {
  assert.equal(ALL_NOTIFICATION_TEMPLATE_IDS.length, 25);
  for (const templateId of ALL_NOTIFICATION_TEMPLATE_IDS) {
    const email = renderNotificationTemplate(templateId, 'email', SAMPLE_VARS);
    assert.equal(email.templateId, templateId);
    assert.equal(email.channel, 'email');
    assert.ok(email.subject.length > 0, `${templateId} email subject must be non-empty`);
    assert.ok(email.text.length > 0, `${templateId} email text must be non-empty`);
    assert.ok(email.html && email.html.includes('<!DOCTYPE html>'), `${templateId} email html must be rendered`);

    const sms = renderNotificationTemplate(templateId, 'sms', SAMPLE_VARS);
    assert.equal(sms.templateId, templateId);
    assert.equal(sms.channel, 'sms');
    assert.ok(sms.text.length > 0, `${templateId} sms text must be non-empty`);
    assert.equal(sms.html, undefined, `${templateId} sms must not include html`);
  }
});

test('HTML escaping prevents script injection and sanitizeHttpUrl blocks javascript: URLs', () => {
  const xss = '<script>alert("xss")</script> & \'test\'';
  const rendered = renderNotificationTemplate('emergency_alert', 'email', {
    recipientName: xss,
    userName: xss,
    responseUrl: 'javascript:alert(1)',
    lastLat: null,
    lastLng: null,
  });

  assert.equal(escapeHtml('<a&"b">'), '&lt;a&amp;&quot;b&quot;&gt;');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,hi'), null);
  assert.equal(sanitizeHttpUrl('https://saferoam.app/ok'), 'https://saferoam.app/ok');

  assert.ok(!rendered.html.includes('<script>'), 'raw <script> must never appear in HTML email');
  assert.ok(rendered.html.includes('&lt;script&gt;'), 'escaped script text must be safe');
  assert.ok(!rendered.html.includes('javascript:alert(1)'), 'unsafe href must be stripped');
  assert.ok(rendered.text.includes('Location unknown (not shared).'), 'null coords must say Location unknown');
});

test('emergency and covert duress templates carry safety-critical guidance', () => {
  const emergencySms = renderNotificationTemplate('emergency_alert', 'sms', SAMPLE_VARS);
  assert.ok(emergencySms.text.includes('112'));

  const missedCheckinEmail = renderNotificationTemplate('checkin_missed', 'email', SAMPLE_VARS);
  assert.ok(missedCheckinEmail.text.includes('112'));

  const duressEmail = renderNotificationTemplate('covert_duress_alert', 'email', SAMPLE_VARS);
  assert.ok(duressEmail.text.includes('do NOT call or message their device directly'));
  assert.ok(duressEmail.text.includes('112'));
});

test('internal templated notification endpoints dispatch text + html and reject invalid template IDs', async (t) => {
  const internalAuthSecret = 'template-test-internal-secret-32chars!';
  const sent = [];
  const fakeEmailProvider = {
    channel: 'email',
    providerName: 'fake-smtp',
    isConfigured: () => true,
    send: async (req) => {
      sent.push(req);
      return { provider: 'fake-smtp', providerMessageId: 'msg-1', status: 'sent' };
    },
  };
  const fakeSmsProvider = {
    channel: 'sms',
    providerName: 'fake-sms',
    isConfigured: () => true,
    send: async (req) => {
      sent.push(req);
      return { provider: 'fake-sms', providerMessageId: 'sms-1', status: 'sent' };
    },
  };

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret,
    providers: { email: fakeEmailProvider, sms: fakeSmsProvider },
  });
  const port = await alerting.listen(0);
  t.after(() => alerting.stop());

  const headers = {
    'content-type': 'application/json',
    'x-saferoam-internal-token': internalAuthSecret,
  };

  const listRes = await fetch(`http://127.0.0.1:${port}/internal/v1/notifications/templates`, { headers });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.data.templates.length, 25);

  const emailRes = await fetch(`http://127.0.0.1:${port}/internal/v1/notifications/templated`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      templateId: 'admin_system_incident',
      channel: 'email',
      to: 'ops@saferoam.app',
      recipientName: 'Ops Team',
      eventKey: 'inc-42',
      variables: { incidentId: 'INC-42', priority: 'P1', summary: 'Queue spike' },
    }),
  });
  assert.equal(emailRes.status, 200);
  const emailBody = await emailRes.json();
  assert.equal(emailBody.data.status, 'sent');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].htmlBody?.includes('INC-42'));

  const smsRes = await fetch(`http://127.0.0.1:${port}/internal/v1/notifications/templated`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      templateId: 'verification_code',
      channel: 'sms',
      to: '+919876543210',
      eventKey: 'otp-1',
      variables: { code: '123456' },
    }),
  });
  assert.equal(smsRes.status, 200);
  assert.equal(sent.length, 2);
  assert.ok(sent[1].body.includes('123456'));
  assert.equal(sent[1].htmlBody, undefined);

  const badRes = await fetch(`http://127.0.0.1:${port}/internal/v1/notifications/templated`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      templateId: 'does_not_exist',
      channel: 'email',
      to: 'ops@saferoam.app',
    }),
  });
  assert.equal(badRes.status, 400);
});
