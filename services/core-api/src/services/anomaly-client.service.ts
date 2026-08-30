import { createHmac } from 'crypto';
import { env } from '../config/env.js';
import { redisConnection } from '../config/redis.js';
import { AppDataSource } from '../config/data-source.js';
import { Alert } from '../entities/Alert.js';
import { Incident } from '../entities/Incident.js';
import { logger } from '../utils/logger.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { startAlertEscalation } from './escalation.service.js';
import { queueAlertDeliveryScan } from '../jobs/queues.js';
import { encryptAlertLocation } from './location-encryption.service.js';

export interface JavaPingContext {
  id: string;
  sessionId: string;
  userId: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
  sessionContext: {
    sessionId: string;
    userId: string;
    expectedRoute: number[][];
    knownStops: number[][];
    consecutiveOffRouteCount: number;
    expectedEndAt: number | null;
    lastPingAt: number | null;
    lastPing: Omit<JavaPingContext, 'sessionContext'> | null;
    stationarySince: number | null;
    isSnoozed: boolean;
    atKnownStop: boolean;
    clientPlatform: 'web' | 'ios_pwa' | 'android';
  };
}

const CIRCUIT_KEY = 'anomaly:circuit';
async function recordTransition(state: 'open' | 'closed'): Promise<void> {
  logger[state === 'open' ? 'error' : 'info']({ state }, `Java anomaly circuit ${state}`);
  await redisConnection?.publish('ops:alerts', JSON.stringify({ type: 'anomaly_circuit', state, at: new Date().toISOString() }));
  if (AppDataSource.isInitialized) {
    const repo = AppDataSource.getRepository(Incident);
    await repo.save(repo.create({
      severity: state === 'open' ? 'P2' : 'P4', status: state === 'open' ? 'open' : 'resolved',
      title: `Java anomaly circuit ${state}`,
      description: state === 'open' ? 'Three consecutive 3-second anomaly-service failures opened the circuit for 60 seconds.' : 'The half-open anomaly-service probe succeeded and closed the circuit.',
      rootCause: null, postmortem: null, responders: null,
      timeline: [{ timestamp: new Date().toISOString(), event: state, author: 'system' }],
    }));
  }
}

async function runSilenceFallback(payload: JavaPingContext): Promise<void> {
  const lastPing = payload.sessionContext.lastPingAt;
  const threshold = payload.sessionContext.clientPlatform === 'ios_pwa' ? 180 : 300;
  if (!lastPing || payload.sessionContext.isSnoozed || payload.sessionContext.atKnownStop || payload.timestamp - lastPing < threshold) return;
  const key = `${payload.sessionId}:ping_silence:${Math.floor(payload.timestamp / 60)}`;
  const repo = AppDataSource.getRepository(Alert);
  if (await repo.findOneBy({ idempotencyKey: key })) return;
  const alert = await repo.save(repo.create({
    sessionId: payload.sessionId, userId: payload.userId, alertType: 'ping_silence', severity: 'medium', severityScore: 60,
    status: 'pending', lastLat: null, lastLng: null, encryptedLocation: encryptAlertLocation({ lat: payload.lat, lng: payload.lng }), anomalyTriggeredAt: new Date(), escalationStartedAt: new Date(), idempotencyKey: key,
  }));
  const contacts = await AppDataSource.getRepository(TrustedContact).createQueryBuilder('contact')
    .addSelect('contact.fcmToken')
    .where('contact.userId = :userId', { userId: payload.userId })
    .andWhere('contact.deletedAt IS NULL')
    .orderBy('contact.priorityLevel', 'ASC')
    .getMany();
  await startAlertEscalation(AppDataSource.manager, alert, contacts, 'SafeRoam ping silence alert. Please contact the traveller now.', {
    atKnownStop: payload.sessionContext.atKnownStop,
  });
  await queueAlertDeliveryScan();
}

export async function evaluatePingWithJava(payload: JavaPingContext): Promise<void> {
  const now = Date.now();
  const state = await redisConnection?.hgetall(CIRCUIT_KEY) ?? {};
  const openUntil = Number(state['openUntil'] ?? 0);
  if (openUntil > now) { await runSilenceFallback(payload); return; }
  if (state['state'] === 'open') {
    const probe = await redisConnection?.set(`${CIRCUIT_KEY}:probe`, '1', 'EX', 5, 'NX');
    if (redisConnection && probe !== 'OK') { await runSilenceFallback(payload); return; }
  }
  const path = '/api/pings';
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1_000));
  const signature = createHmac('sha256', env.INTERNAL_HMAC_SECRET).update(`${timestamp}\nPOST\n${path}\n${body}`).digest('hex');
  try {
    const response = await fetch(`${env.ANOMALY_SERVICE_URL}${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-timestamp': timestamp, 'x-internal-signature': signature },
      body, signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error(`Anomaly service returned ${response.status}`);
    if (state['state'] === 'open') await recordTransition('closed');
    await redisConnection?.hset(CIRCUIT_KEY, { state: 'closed', failures: '0', openUntil: '0' });
  } catch (error) {
    const failures = redisConnection ? await redisConnection.hincrby(CIRCUIT_KEY, 'failures', 1) : 1;
    if (failures >= 3) {
      await redisConnection?.hset(CIRCUIT_KEY, { state: 'open', openUntil: String(Date.now() + 60_000) });
      if (state['state'] !== 'open') await recordTransition('open');
    }
    await runSilenceFallback(payload);
    logger.warn({ error: error instanceof Error ? error.message : String(error), failures }, 'Java anomaly evaluation failed');
  }
}
