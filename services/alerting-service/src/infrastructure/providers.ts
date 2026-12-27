import crypto from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import { timingSafeEqualString } from '@saferoam/contracts';
import type { DeliveryChannel } from '../domain/models.js';

export interface NotificationDispatchRequest {
  readonly deliveryId: string;
  readonly alertId: string;
  readonly destination: string;
  readonly contactName: string;
  readonly subject: string;
  readonly body: string;
  readonly htmlBody?: string;
  readonly responseUrl: string;
  readonly data?: Record<string, string>;
}

export interface NotificationDispatchResult {
  readonly provider: string;
  readonly providerMessageId: string;
  readonly status: 'sent' | 'delivered';
}

export class ProviderDeliveryError extends Error {
  public readonly retryable: boolean;
  public readonly statusCode?: number;

  constructor(message: string, options: { retryable: boolean; statusCode?: number }) {
    super(message);
    this.name = 'ProviderDeliveryError';
    this.retryable = options.retryable;
    this.statusCode = options.statusCode;
  }
}

export interface NotificationProvider {
  readonly channel: DeliveryChannel;
  readonly providerName: string;
  isConfigured(): boolean;
  send(request: NotificationDispatchRequest): Promise<NotificationDispatchResult>;
}

export interface NotificationProviderRegistry {
  readonly sms?: NotificationProvider;
  readonly email?: NotificationProvider;
  readonly push?: NotificationProvider;
}

type FetchFn = typeof fetch;

function isNonPlaceholderValue(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (
    upper.startsWith('REPLACE_WITH_') ||
    upper.startsWith('CHANGEME') ||
    upper.startsWith('YOUR_') ||
    upper === 'PLACEHOLDER'
  ) {
    return false;
  }
  return true;
}

function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

// ── 1. Twilio SMS Adapter ──────────────────────────────────────────

export interface TwilioSmsConfig {
  readonly accountSid?: string;
  readonly authToken?: string;
  readonly fromNumber?: string;
  readonly statusCallbackUrl?: string;
  readonly apiBaseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchFn;
}

export class TwilioSmsAdapter implements NotificationProvider {
  public readonly channel: DeliveryChannel = 'sms';
  public readonly providerName = 'twilio';
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;
  private readonly statusCallbackUrl: string;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchFn;

  constructor(config: TwilioSmsConfig = {}) {
    this.accountSid = isNonPlaceholderValue(config.accountSid) ? config.accountSid.trim() : '';
    this.authToken = isNonPlaceholderValue(config.authToken) ? config.authToken.trim() : '';
    this.fromNumber = isNonPlaceholderValue(config.fromNumber) ? config.fromNumber.trim() : '';
    this.statusCallbackUrl = isNonPlaceholderValue(config.statusCallbackUrl)
      ? config.statusCallbackUrl.trim()
      : '';
    this.apiBaseUrl = (config.apiBaseUrl ?? 'https://api.twilio.com').replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 8_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return Boolean(this.accountSid && this.authToken && this.fromNumber);
  }

  public async send(request: NotificationDispatchRequest): Promise<NotificationDispatchResult> {
    if (!this.isConfigured()) {
      throw new ProviderDeliveryError(
        'Twilio SMS provider is not configured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER).',
        { retryable: false }
      );
    }

    const url = `${this.apiBaseUrl}/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Messages.json`;
    const form = new URLSearchParams({
      To: request.destination,
      From: this.fromNumber,
      Body: request.body,
    });
    if (this.statusCallbackUrl) {
      form.set('StatusCallback', this.statusCallbackUrl);
    }

    const authHeader = `Basic ${Buffer.from(`${this.accountSid}:${this.authToken}`, 'utf8').toString('base64')}`;

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ProviderDeliveryError(
        `Twilio SMS network error: ${err instanceof Error ? err.message : String(err)}`,
        { retryable: true }
      );
    }

    const rawText = await response.text().catch(() => '');
    let parsed: { sid?: string; status?: string; message?: string; code?: number } = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as typeof parsed) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const detail = parsed.message || rawText || `HTTP ${response.status}`;
      throw new ProviderDeliveryError(`Twilio SMS failed (${response.status}): ${detail}`, {
        retryable: isRetryableHttpStatus(response.status),
        statusCode: response.status,
      });
    }

    if (!parsed.sid) {
      throw new ProviderDeliveryError('Twilio SMS response did not include a message SID.', {
        retryable: true,
        statusCode: response.status,
      });
    }

    return {
      provider: this.providerName,
      providerMessageId: parsed.sid,
      status: parsed.status === 'delivered' ? 'delivered' : 'sent',
    };
  }
}

/**
 * Verifies a Twilio StatusCallback webhook using Twilio's official HMAC-SHA1 signature scheme:
 * base64(HMAC-SHA1(authToken, fullUrl + concat(sortedKey + value)))
 */
export function verifyTwilioWebhookSignature(
  authToken: string,
  fullUrl: string,
  params: Record<string, string>,
  signatureHeader: string | undefined
): boolean {
  if (!isNonPlaceholderValue(authToken) || !signatureHeader) {
    return false;
  }
  const sortedKeys = Object.keys(params).sort();
  let data = fullUrl;
  for (const key of sortedKeys) {
    data += `${key}${params[key] ?? ''}`;
  }
  const expected = crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
  return timingSafeEqualString(expected, signatureHeader.trim());
}

// ── 2a. SendGrid Email Adapter ─────────────────────────────────────

export interface SendGridEmailConfig {
  readonly apiKey?: string;
  readonly fromEmail?: string;
  readonly apiBaseUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchFn;
}

export class SendGridEmailAdapter implements NotificationProvider {
  public readonly channel: DeliveryChannel = 'email';
  public readonly providerName = 'sendgrid';
  private readonly apiKey: string;
  private readonly fromEmail: string;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchFn;

  constructor(config: SendGridEmailConfig = {}) {
    this.apiKey = isNonPlaceholderValue(config.apiKey) ? config.apiKey.trim() : '';
    this.fromEmail = isNonPlaceholderValue(config.fromEmail) ? config.fromEmail.trim() : '';
    this.apiBaseUrl = (config.apiBaseUrl ?? 'https://api.sendgrid.com').replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 8_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.fromEmail);
  }

  public async send(request: NotificationDispatchRequest): Promise<NotificationDispatchResult> {
    if (!this.isConfigured()) {
      throw new ProviderDeliveryError(
        'SendGrid email provider is not configured (set SENDGRID_API_KEY and SENDGRID_FROM_EMAIL or SMTP_FROM).',
        { retryable: false }
      );
    }

    const url = `${this.apiBaseUrl}/v3/mail/send`;
    const payload = {
      personalizations: [
        {
          to: [{ email: request.destination, name: request.contactName }],
          custom_args: {
            deliveryId: request.deliveryId,
            alertId: request.alertId,
          },
        },
      ],
      from: { email: this.fromEmail, name: 'SafeRoam Emergency Alerts' },
      subject: request.subject,
      content: request.htmlBody
        ? [
            { type: 'text/plain', value: request.body },
            { type: 'text/html', value: request.htmlBody },
          ]
        : [{ type: 'text/plain', value: request.body }],
    };

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ProviderDeliveryError(
        `SendGrid network error: ${err instanceof Error ? err.message : String(err)}`,
        { retryable: true }
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new ProviderDeliveryError(
        `SendGrid email failed (${response.status}): ${detail || response.statusText}`,
        {
          retryable: isRetryableHttpStatus(response.status),
          statusCode: response.status,
        }
      );
    }

    const providerMessageId =
      response.headers.get('x-message-id')?.trim() || `sg_${request.deliveryId}`;

    return {
      provider: this.providerName,
      providerMessageId,
      status: 'sent',
    };
  }
}

export function verifySendGridWebhookSecret(
  expectedSecret: string | undefined,
  providedHeader: string | undefined
): boolean {
  if (!isNonPlaceholderValue(expectedSecret) || !providedHeader) {
    return false;
  }
  const normalized = providedHeader.startsWith('Bearer ')
    ? providedHeader.slice('Bearer '.length).trim()
    : providedHeader.trim();
  return timingSafeEqualString(expectedSecret.trim(), normalized);
}

// ── 2b. SMTP Email Adapter (Nodemailer) ────────────────────────────

export interface SmtpEmailConfig {
  readonly host?: string;
  readonly port?: number;
  readonly secure?: boolean;
  readonly user?: string;
  readonly pass?: string;
  readonly fromEmail?: string;
  readonly timeoutMs?: number;
  readonly transport?: Pick<Transporter, 'sendMail'>;
}

export class SmtpEmailAdapter implements NotificationProvider {
  public readonly channel: DeliveryChannel = 'email';
  public readonly providerName = 'smtp';
  private readonly host: string;
  private readonly port: number;
  private readonly secure: boolean;
  private readonly user: string;
  private readonly pass: string;
  private readonly fromEmail: string;
  private readonly timeoutMs: number;
  private transport: Pick<Transporter, 'sendMail'> | null;

  constructor(config: SmtpEmailConfig = {}) {
    this.host = isNonPlaceholderValue(config.host) ? config.host.trim() : '';
    this.port = config.port ?? 587;
    this.secure = config.secure ?? this.port === 465;
    this.user = isNonPlaceholderValue(config.user) ? config.user.trim() : '';
    this.pass = isNonPlaceholderValue(config.pass) ? config.pass.trim() : '';
    this.fromEmail = isNonPlaceholderValue(config.fromEmail) ? config.fromEmail.trim() : '';
    this.timeoutMs = config.timeoutMs ?? 10_000;
    this.transport = config.transport ?? null;
  }

  public isConfigured(): boolean {
    return Boolean(this.transport || (this.host && this.fromEmail));
  }

  private getTransport(): Pick<Transporter, 'sendMail'> {
    if (!this.transport) {
      this.transport = nodemailer.createTransport({
        host: this.host,
        port: this.port,
        secure: this.secure,
        auth: this.user ? { user: this.user, pass: this.pass } : undefined,
        connectionTimeout: this.timeoutMs,
        greetingTimeout: this.timeoutMs,
        socketTimeout: this.timeoutMs,
      });
    }
    return this.transport;
  }

  public async send(request: NotificationDispatchRequest): Promise<NotificationDispatchResult> {
    if (!this.isConfigured()) {
      throw new ProviderDeliveryError(
        'SMTP email provider is not configured (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM).',
        { retryable: false }
      );
    }

    try {
      const info = await this.getTransport().sendMail({
        from: this.fromEmail || 'alerts@saferoam.local',
        to: request.destination,
        subject: request.subject,
        text: request.body,
        ...(request.htmlBody ? { html: request.htmlBody } : {}),
        headers: {
          'X-SafeRoam-Alert-Id': request.alertId,
          'X-SafeRoam-Delivery-Id': request.deliveryId,
        },
      });
      return {
        provider: this.providerName,
        providerMessageId: info.messageId || `smtp_${request.deliveryId}`,
        status: 'sent',
      };
    } catch (err) {
      const errorObj = err as Error & { responseCode?: number; code?: string };
      const responseCode = errorObj.responseCode;
      const code = errorObj.code ?? '';
      const retryable =
        (typeof responseCode === 'number' && responseCode >= 400 && responseCode < 500) ||
        ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'EAI_AGAIN'].includes(code) ||
        typeof responseCode !== 'number';
      throw new ProviderDeliveryError(
        `SMTP email failed: ${errorObj.message || String(err)}`,
        { retryable, statusCode: responseCode }
      );
    }
  }
}

// ── 3. Firebase Admin Push Adapter (FCM HTTP v1 via Service Account JWT) ──

export interface FirebaseServiceAccount {
  readonly project_id: string;
  readonly client_email: string;
  readonly private_key: string;
  readonly token_uri?: string;
}

export interface FirebaseAdminPushConfig {
  readonly serviceAccountBase64?: string;
  readonly serviceAccount?: FirebaseServiceAccount;
  readonly fcmApiBaseUrl?: string;
  readonly tokenUri?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchFn;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function parseServiceAccountBase64(encoded: string | undefined): FirebaseServiceAccount | null {
  if (!isNonPlaceholderValue(encoded)) return null;
  try {
    const raw = Buffer.from(encoded.trim(), 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseServiceAccount>;
    if (
      typeof parsed.project_id === 'string' &&
      parsed.project_id.trim() &&
      typeof parsed.client_email === 'string' &&
      parsed.client_email.trim() &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        project_id: parsed.project_id.trim(),
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export class FirebaseAdminPushAdapter implements NotificationProvider {
  public readonly channel: DeliveryChannel = 'push';
  public readonly providerName = 'firebase_admin';
  private readonly serviceAccount: FirebaseServiceAccount | null;
  private readonly fcmApiBaseUrl: string;
  private readonly tokenUri: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchFn;
  private cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

  constructor(config: FirebaseAdminPushConfig = {}) {
    this.serviceAccount =
      config.serviceAccount ?? parseServiceAccountBase64(config.serviceAccountBase64);
    this.fcmApiBaseUrl = (config.fcmApiBaseUrl ?? 'https://fcm.googleapis.com').replace(/\/+$/, '');
    this.tokenUri =
      config.tokenUri ?? this.serviceAccount?.token_uri ?? 'https://oauth2.googleapis.com/token';
    this.timeoutMs = config.timeoutMs ?? 8_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return this.serviceAccount !== null;
  }

  private async getAccessToken(): Promise<string> {
    if (!this.serviceAccount) {
      throw new ProviderDeliveryError(
        'Firebase Admin push provider is not configured (set FIREBASE_SERVICE_ACCOUNT_BASE64).',
        { retryable: false }
      );
    }

    if (this.cachedAccessToken && Date.now() < this.cachedAccessToken.expiresAtMs - 60_000) {
      return this.cachedAccessToken.token;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: this.serviceAccount.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: this.tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const unsigned = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = base64UrlEncode(signer.sign(this.serviceAccount.private_key));
    const assertion = `${unsigned}.${signature}`;

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });

    let res: Response;
    try {
      res = await this.fetchImpl(this.tokenUri, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ProviderDeliveryError(
        `Firebase Admin OAuth token request failed: ${err instanceof Error ? err.message : String(err)}`,
        { retryable: true }
      );
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new ProviderDeliveryError(
        `Firebase Admin OAuth token rejected (${res.status}): ${detail || res.statusText}`,
        { retryable: isRetryableHttpStatus(res.status), statusCode: res.status }
      );
    }

    const tokenData = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!tokenData.access_token) {
      throw new ProviderDeliveryError('Firebase Admin OAuth response missing access_token.', {
        retryable: true,
      });
    }

    this.cachedAccessToken = {
      token: tokenData.access_token,
      expiresAtMs: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    };
    return this.cachedAccessToken.token;
  }

  public async send(request: NotificationDispatchRequest): Promise<NotificationDispatchResult> {
    if (!this.serviceAccount) {
      throw new ProviderDeliveryError(
        'Firebase Admin push provider is not configured (set FIREBASE_SERVICE_ACCOUNT_BASE64).',
        { retryable: false }
      );
    }

    const accessToken = await this.getAccessToken();
    const url = `${this.fcmApiBaseUrl}/v1/projects/${encodeURIComponent(this.serviceAccount.project_id)}/messages:send`;

    const payload = {
      message: {
        token: request.destination,
        notification: {
          title: request.subject,
          body: request.body,
        },
        data: {
          alertId: request.alertId,
          deliveryId: request.deliveryId,
          responseUrl: request.responseUrl,
          ...(request.data ?? {}),
        },
        android: {
          priority: 'HIGH',
        },
        apns: {
          headers: { 'apns-priority': '10' },
        },
      },
    };

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ProviderDeliveryError(
        `Firebase push network error: ${err instanceof Error ? err.message : String(err)}`,
        { retryable: true }
      );
    }

    const rawText = await response.text().catch(() => '');
    let parsed: { name?: string; error?: { message?: string; status?: string } } = {};
    try {
      parsed = rawText ? (JSON.parse(rawText) as typeof parsed) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      if (response.status === 401) {
        this.cachedAccessToken = null;
      }
      const detail = parsed.error?.message || rawText || `HTTP ${response.status}`;
      const fcmStatus = parsed.error?.status;
      const retryable =
        isRetryableHttpStatus(response.status) || fcmStatus === 'UNAVAILABLE' || fcmStatus === 'INTERNAL';
      throw new ProviderDeliveryError(`Firebase push failed (${response.status}): ${detail}`, {
        retryable,
        statusCode: response.status,
      });
    }

    if (!parsed.name) {
      throw new ProviderDeliveryError('Firebase push response did not include message name.', {
        retryable: true,
        statusCode: response.status,
      });
    }

    return {
      provider: this.providerName,
      providerMessageId: parsed.name,
      status: 'sent',
    };
  }
}

export function createNotificationProvidersFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchFn
): NotificationProviderRegistry {
  const sms = new TwilioSmsAdapter({
    accountSid: env.TWILIO_ACCOUNT_SID,
    authToken: env.TWILIO_AUTH_TOKEN,
    fromNumber: env.TWILIO_PHONE_NUMBER,
    statusCallbackUrl: env.TWILIO_STATUS_CALLBACK_URL,
    fetchImpl,
  });

  const sendgrid = new SendGridEmailAdapter({
    apiKey: env.SENDGRID_API_KEY,
    fromEmail: env.SENDGRID_FROM_EMAIL || env.SMTP_FROM,
    fetchImpl,
  });

  const smtp = new SmtpEmailAdapter({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT ? parseInt(env.SMTP_PORT, 10) || 587 : 587,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    fromEmail: env.SMTP_FROM,
  });

  const email: NotificationProvider = sendgrid.isConfigured() ? sendgrid : smtp;

  const push = new FirebaseAdminPushAdapter({
    serviceAccountBase64: env.FIREBASE_SERVICE_ACCOUNT_BASE64,
    fetchImpl,
  });

  return { sms, email, push };
}
