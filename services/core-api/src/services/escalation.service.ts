import type { EntityManager } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { redisConnection } from '../config/redis.js';
import { Alert } from '../entities/Alert.js';
import { Notification } from '../entities/Notification.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { persistDeliveryAttempts } from './alert-queue.service.js';
import { logger } from '../utils/logger.js';
import { initialEscalationWindowMinutes } from './escalation-policy.js';
export { initialEscalationWindowMinutes } from './escalation-policy.js';

function subsequentWindowMinutes(level: number, severityScore: number): number {
  if (severityScore > 70) return 3;
  return level <= 2 ? 3 : 2;
}

function dueAt(now: Date, minutes: number): Date {
  return new Date(now.getTime() + minutes * 60_000);
}

export async function startAlertEscalation(
  manager: EntityManager,
  alert: Alert,
  contacts: TrustedContact[],
  message: string,
  options: { atKnownStop?: boolean; notifyAllImmediately?: boolean; criticalChannels?: boolean } = {},
): Promise<void> {
  const now = new Date();
  if (contacts.length === 0) {
    alert.status = 'manual_handoff_requested';
    alert.escalationState = 'manual_handoff_requested';
    alert.nextEscalationAt = null;
    await manager.getRepository(Alert).save(alert);
    return;
  }

  if (options.notifyAllImmediately) {
    await persistDeliveryAttempts(manager, alert, contacts, options.criticalChannels ?? true, message, 'immediate');
    alert.status = 'escalating';
    alert.escalationState = 'notifying_all';
    alert.currentPriorityLevel = 4;
    alert.nextEscalationAt = null;
    await manager.getRepository(Alert).save(alert);
    return;
  }

  const firstPriority = contacts.some((contact) => contact.priorityLevel === 1)
    ? 1
    : Math.min(...contacts.map((contact) => contact.priorityLevel));
  const selected = contacts.filter((contact) => contact.priorityLevel === firstPriority);
  await persistDeliveryAttempts(manager, alert, selected, options.criticalChannels ?? false, message, `priority-${firstPriority}`);
  alert.status = 'escalating';
  alert.escalationState = 'notifying_priority_1';
  alert.currentPriorityLevel = firstPriority;
  alert.nextEscalationAt = dueAt(now, initialEscalationWindowMinutes(alert.severityScore, options.atKnownStop ?? false));
  await manager.getRepository(Alert).save(alert);
}

async function requestManualHandoff(manager: EntityManager, alert: Alert, contacts: TrustedContact[], now: Date): Promise<void> {
  alert.status = 'manual_handoff_requested';
  alert.escalationState = 'manual_handoff_requested';
  alert.nextEscalationAt = null;
  await persistDeliveryAttempts(
    manager,
    alert,
    contacts,
    true,
    'SafeRoam escalation was exhausted. Please assess the situation and use the person-initiated 112 dial action if necessary.',
    'manual-handoff',
  );
  await manager.getRepository(Alert).save(alert);
  await manager.getRepository(Notification).save(manager.getRepository(Notification).create({
    userId: alert.userId,
    type: 'IN_APP',
    title: 'Manual emergency handoff requested',
    message: 'Trusted-contact escalation was exhausted. SafeRoam has not called emergency services; a person must decide whether to dial 112.',
    metadata: { alertId: alert.id, state: 'manual_handoff_requested', emergencyNumber: '112', requestedAt: now.toISOString() },
  }));
}

export async function advanceDueEscalations(now = new Date()): Promise<number> {
  const advanced = await AppDataSource.transaction(async (manager) => {
    const ids = await manager.query<Array<{ id: string }>>(`
      SELECT "id" FROM "alerts"
      WHERE "status" = 'escalating' AND "nextEscalationAt" <= $1 AND "deletedAt" IS NULL
      ORDER BY "nextEscalationAt"
      FOR UPDATE SKIP LOCKED LIMIT 50
    `, [now]);
    let count = 0;
    for (const { id } of ids) {
      const alert = await manager.getRepository(Alert).findOneBy({ id });
      if (!alert || alert.status !== 'escalating') continue;
      const contacts = await manager.getRepository(TrustedContact).createQueryBuilder('contact')
        .addSelect('contact.fcmToken')
        .where('contact.userId = :userId', { userId: alert.userId })
        .andWhere('contact.deletedAt IS NULL')
        .orderBy('contact.priorityLevel', 'ASC')
        .getMany();
      const current = alert.currentPriorityLevel ?? 1;
      let nextLevel: number | null = null;
      if (current < 3) {
        nextLevel = [2, 3].find((level) => level > current && contacts.some((contact) => contact.priorityLevel === level)) ?? null;
      }
      if (nextLevel != null) {
        const selected = contacts.filter((contact) => contact.priorityLevel === nextLevel);
        await persistDeliveryAttempts(manager, alert, selected, alert.severity === 'critical', `SafeRoam escalation level ${nextLevel}: please contact the traveller now.`, `priority-${nextLevel}`);
        alert.currentPriorityLevel = nextLevel;
        alert.escalationState = nextLevel === 2 ? 'notifying_priority_2' : 'notifying_priority_3';
        alert.nextEscalationAt = dueAt(now, subsequentWindowMinutes(nextLevel, alert.severityScore));
        await manager.getRepository(Alert).save(alert);
      } else if (current < 4 && contacts.some((contact) => contact.priorityLevel > 3)) {
        const remaining = contacts.filter((contact) => contact.priorityLevel > 3);
        await persistDeliveryAttempts(manager, alert, remaining, alert.severity === 'critical', 'SafeRoam final contact escalation: please contact the traveller now.', 'remaining');
        alert.currentPriorityLevel = 4;
        alert.escalationState = 'notifying_all';
        alert.nextEscalationAt = dueAt(now, subsequentWindowMinutes(4, alert.severityScore));
        await manager.getRepository(Alert).save(alert);
      } else {
        await requestManualHandoff(manager, alert, contacts, now);
      }
      count += 1;
    }
    return count;
  });

  if (advanced) {
    await redisConnection?.publish('ops:alerts', JSON.stringify({ type: 'escalation_advanced', count: advanced, at: now.toISOString() }));
    logger.info({ advanced }, 'Durable alert escalations advanced');
  }
  return advanced;
}
