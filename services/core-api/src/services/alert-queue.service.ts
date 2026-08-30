import { randomBytes, randomUUID } from 'crypto';
import type { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { AlertQueue } from '../entities/AlertQueue.js';
import type { Alert } from '../entities/Alert.js';
import type { TrustedContact } from '../entities/TrustedContact.js';
import { sendFcmNotification } from './firebase.service.js';
import { sendSms } from './notification.service.js';
import { logger } from '../utils/logger.js';
import { ContactResponseGrant } from '../entities/ContactResponseGrant.js';
import { hashOpaqueToken } from '../utils/tokens.js';
import { decryptBytes, encryptBytes, type EncryptedEnvelope } from './encryption.service.js';
import { env } from '../config/env.js';

export async function persistDeliveryAttempts(
  manager: EntityManager,
  alert: Alert,
  contacts: TrustedContact[],
  critical: boolean,
  message: string,
  phase = 'alert',
): Promise<AlertQueue[]> {
  const repo = manager.getRepository(AlertQueue);
  const grantRepo = manager.getRepository(ContactResponseGrant);
  const rows: AlertQueue[] = [];
  for (const contact of contacts) {
    const responseToken = randomBytes(32).toString('hex');
    const encryptedResponseToken = encryptBytes(Buffer.from(responseToken, 'utf8'));
    await grantRepo.save(grantRepo.create({
      tokenHash: hashOpaqueToken(responseToken),
      alertId: alert.id,
      sessionId: alert.sessionId,
      contactId: contact.id,
      expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
      usedAt: null,
      revokedAt: null,
    }));
    let fcmKey: string | null = null;
    if (contact.fcmToken) {
      fcmKey = `${alert.id}:${contact.id}:${phase}:fcm`;
      rows.push(repo.create({ alertId: alert.id, contactId: contact.id, channel: 'fcm', status: 'pending', attempts: 0, maxAttempts: 5, idempotencyKey: fcmKey, nextAttemptAt: new Date(), payload: { token: contact.fcmToken, title: 'SafeRoam safety alert', message, encryptedResponseToken } }));
    }
    if (contact.contactPhone) {
      rows.push(repo.create({ alertId: alert.id, contactId: contact.id, channel: 'sms', status: critical || !fcmKey ? 'pending' : 'cancelled', attempts: 0, maxAttempts: 5, idempotencyKey: `${alert.id}:${contact.id}:${phase}:sms`, nextAttemptAt: new Date(), payload: { to: contact.contactPhone, message, standbyFor: fcmKey, encryptedResponseToken } }));
    }
  }
  return repo.save(rows, { chunk: 100 });
}

async function claimBatch(workerId: string): Promise<AlertQueue[]> {
  return AppDataSource.transaction(async (manager) => {
    const ids = await manager.query<Array<{ id: string }>>(`
      SELECT "id" FROM "alert_queue"
      WHERE "status" IN ('pending','retrying') AND "nextAttemptAt" <= NOW()
      ORDER BY "nextAttemptAt", "createdAt"
      FOR UPDATE SKIP LOCKED LIMIT 50
    `);
    if (!ids.length) return [];
    const claimedIds = ids.map((row) => row.id);
    await manager.createQueryBuilder().update(AlertQueue).set({ status: 'processing', lockedAt: new Date(), lockedBy: workerId }).where('id IN (:...ids)', { ids: claimedIds }).execute();
    return manager.getRepository(AlertQueue).findByIds(claimedIds);
  });
}

async function dispatch(row: AlertQueue): Promise<boolean> {
  const payload = row.payload as { token?: string; to?: string; title?: string; message?: string; encryptedResponseToken?: EncryptedEnvelope };
  const responseToken = payload.encryptedResponseToken
    ? decryptBytes(payload.encryptedResponseToken).toString('utf8')
    : null;
  const responseUrl = responseToken ? `${env.FRONTEND_URL}/respond/${responseToken}` : null;
  const message = `${payload.message ?? 'SafeRoam safety alert'}${responseUrl ? ` Respond securely: ${responseUrl}` : ''}`;
  if (row.channel === 'fcm' && payload.token) return sendFcmNotification(payload.token, payload.title ?? 'SafeRoam', message, responseUrl ? { responseUrl } : undefined);
  if (row.channel === 'sms' && payload.to) return sendSms(payload.to, message);
  throw new Error(`Unsupported or incomplete ${row.channel} delivery payload.`);
}

export async function processAlertQueueBatch(workerId = `worker-${randomUUID()}`): Promise<number> {
  const rows = await claimBatch(workerId);
  const repo = AppDataSource.getRepository(AlertQueue);
  await Promise.all(rows.map(async (row) => {
    try {
      const delivered = await dispatch(row);
      if (!delivered) throw new Error('Provider rejected delivery.');
      await repo.update({ id: row.id }, { status: 'delivered', attempts: row.attempts + 1, deliveredAt: new Date(), lockedAt: null, lockedBy: null, lastError: null });
      if (row.channel === 'fcm') {
        await AppDataSource.query(`UPDATE "alert_queue" SET "status"='cancelled', "updatedAt"=NOW() WHERE "status"='cancelled' AND "payload"->>'standbyFor' = $1`, [row.idempotencyKey]);
      }
    } catch (error) {
      const attempts = row.attempts + 1;
      const terminal = attempts >= row.maxAttempts;
      await repo.update({ id: row.id }, { status: terminal ? 'dead_letter' : 'retrying', attempts, nextAttemptAt: new Date(Date.now() + Math.min(30 * 2 ** attempts, 30 * 60) * 1_000), lockedAt: null, lockedBy: null, lastError: error instanceof Error ? error.message : 'Unknown delivery error' });
      if (row.channel === 'fcm') {
        await AppDataSource.query(`UPDATE "alert_queue" SET "status"='pending', "nextAttemptAt"=NOW(), "updatedAt"=NOW() WHERE "status"='cancelled' AND "payload"->>'standbyFor' = $1`, [row.idempotencyKey]);
      }
      logger.warn({ deliveryId: row.id, attempts }, 'Alert delivery attempt failed');
    }
  }));
  return rows.length;
}
