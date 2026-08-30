import { Worker, type Job } from 'bullmq';
import { LessThan, In } from 'typeorm';
import { redisConfig, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import { sendEmail, sendSms, getEmailHtmlTemplate } from '../services/notification.service.js';
import { sendFcmNotification } from '../services/firebase.service.js';
import { AppDataSource } from '../config/data-source.js';
import { Notification } from '../entities/Notification.js';
import { User } from '../entities/User.js';
import { UserSettings } from '../entities/UserSettings.js';
import { ScheduledCheckin } from '../entities/ScheduledCheckin.js';
import { TravelSession } from '../entities/TravelSession.js';
import { UnsafeZone } from '../entities/UnsafeZone.js';
import { LocationPing } from '../entities/LocationPing.js';
import { SystemSetting } from '../entities/SystemSetting.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { Alert } from '../entities/Alert.js';
import { EvidenceEntry } from '../entities/EvidenceEntry.js';
import { persistDeliveryAttempts } from '../services/alert-queue.service.js';
import { advanceDueEscalations } from '../services/escalation.service.js';

type CheckinReminderDispatch = {
  checkinId: string;
  userId: string;
  fcmToken: string | null;
  deadline: Date;
};

/**
 * Claims reminder and expiry work by changing durable state while the rows are
 * locked. This makes the 60-second scanner safe when multiple API workers are
 * running or a BullMQ job is retried.
 */
export async function scanScheduledCheckins(now = new Date()): Promise<{
  reminded: number;
  missed: number;
}> {
  const reminders = await AppDataSource.transaction(async (manager) => {
    const horizon = new Date(now.getTime() + 15 * 60_000);
    const ids = await manager.query<Array<{ id: string }>>(`
      SELECT "id" FROM "scheduled_checkins"
      WHERE "status" = 'pending'
        AND "deadline" > $1
        AND "deadline" <= $2
        AND "deletedAt" IS NULL
      ORDER BY "deadline"
      FOR UPDATE SKIP LOCKED
      LIMIT 100
    `, [now, horizon]);

    const dispatches: CheckinReminderDispatch[] = [];
    for (const { id } of ids) {
      const checkin = await manager.findOne(ScheduledCheckin, {
        where: { id },
        relations: ['user'],
      });
      if (!checkin || checkin.status !== 'pending') continue;

      checkin.status = 'reminded';
      checkin.remindedAt = now;
      await manager.save(ScheduledCheckin, checkin);
      await manager.getRepository(Notification).save(manager.getRepository(Notification).create({
        userId: checkin.userId,
        type: 'IN_APP',
        title: 'Safety check-in due soon',
        message: `Your SafeRoam check-in is due at ${checkin.deadline.toISOString()}.`,
        metadata: { checkinId: checkin.id, deadline: checkin.deadline.toISOString() },
      }));
      dispatches.push({
        checkinId: checkin.id,
        userId: checkin.userId,
        fcmToken: checkin.user.fcmToken,
        deadline: checkin.deadline,
      });
    }
    return dispatches;
  });

  for (const reminder of reminders) {
    if (!reminder.fcmToken) continue;
    try {
      await sendFcmNotification(
        reminder.fcmToken,
        'Safety check-in due soon',
        'Please confirm you are safe within the next 15 minutes.',
        { checkinId: reminder.checkinId, deadline: reminder.deadline.toISOString() },
      );
    } catch (error) {
      logger.warn({ error, checkinId: reminder.checkinId, userId: reminder.userId }, 'Check-in reminder push failed; in-app reminder remains available');
    }
  }

  const missed = await AppDataSource.transaction(async (manager) => {
    const ids = await manager.query<Array<{ id: string }>>(`
      SELECT "id" FROM "scheduled_checkins"
      WHERE "status" IN ('pending', 'reminded')
        AND "deadline" <= $1
        AND "deletedAt" IS NULL
      ORDER BY "deadline"
      FOR UPDATE SKIP LOCKED
      LIMIT 100
    `, [now]);

    let created = 0;
    for (const { id } of ids) {
      const checkin = await manager.findOne(ScheduledCheckin, {
        where: { id },
        relations: ['user'],
      });
      if (!checkin || !['pending', 'reminded'].includes(checkin.status)) continue;

      checkin.status = 'missed';
      checkin.missedAt = now;
      await manager.save(ScheduledCheckin, checkin);

      const idempotencyKey = `checkin:${checkin.id}:missed`;
      const alertRepo = manager.getRepository(Alert);
      let alert = await alertRepo.findOne({ where: { idempotencyKey } });
      if (!alert) {
        alert = await alertRepo.save(alertRepo.create({
          userId: checkin.userId,
          sessionId: null,
          alertType: 'checkin_missed',
          severity: 'critical',
          severityScore: 90,
          status: 'escalating',
          anomalyTriggeredAt: now,
          escalationStartedAt: now,
          idempotencyKey,
          sosMessage: checkin.message,
          lastLat: null,
          lastLng: null,
        }));

        const contacts = checkin.contactIds?.length
          ? await manager.find(TrustedContact, { where: { userId: checkin.userId, id: In(checkin.contactIds) } })
          : await manager.find(TrustedContact, { where: { userId: checkin.userId } });
        const message = checkin.message
          ?? `SafeRoam Alert: ${checkin.user.name} missed a scheduled safety check-in. Please contact them immediately.`;
        await persistDeliveryAttempts(manager, alert, contacts, true, message);
        created += 1;
      }

      await manager.getRepository(Notification).save(manager.getRepository(Notification).create({
        userId: checkin.userId,
        type: 'IN_APP',
        title: 'Safety check-in missed',
        message: 'Your trusted contacts have been alerted.',
        metadata: { checkinId: checkin.id, alertId: alert.id },
      }));
    }
    return created;
  });

  return { reminded: reminders.length, missed };
}

class DisabledDevelopmentWorker {
  constructor(public name: string) {}
  async close() {}
  on(_event: string, _listener: any) {
    return this;
  }
}

// ── 1. Email Worker ────────────────────────────────────────────
export const emailWorker = isRedisDisabled
  ? (new DisabledDevelopmentWorker('email-queue') as any)
  : new Worker(
      'email-queue',
      async (job: Job) => {
        const { to, subject, text, html } = job.data;
        logger.info(`[worker] Processing email to ${to}`);
        await sendEmail({ to, subject, text, html });
      },
      { connection: redisConfig }
    );

// ── 2. Notification Worker ─────────────────────────────────────
export const notificationWorker = isRedisDisabled
  ? (new DisabledDevelopmentWorker('notification-queue') as any)
  : new Worker(
      'notification-queue',
      async (job: Job) => {
        const { userId, type, title, message, metadata } = job.data;
        logger.info(`[worker] Processing notification of type ${type} for user ${userId}`);

        const userRepo = AppDataSource.getRepository(User);
        const user = await userRepo.findOne({ where: { id: userId }, select: { id: true, email: true, phone: true, fcmToken: true } });
        if (!user) {
          logger.warn(`[worker] User ${userId} not found, dropping notification`);
          return;
        }

        if (type === 'IN_APP') {
          const notifRepo = AppDataSource.getRepository(Notification);
          await notifRepo.save(
            notifRepo.create({
              userId,
              type,
              title,
              message,
              metadata: metadata || null,
            })
          );
          
          // If FCM is configured, also push notification
          if (user.fcmToken) {
            await sendFcmNotification(user.fcmToken, title, message, metadata);
          }
        } else if (type === 'SMS') {
          if (user.phone) {
            await sendSms(user.phone, message);
          }
        } else if (type === 'EMAIL') {
          await sendEmail({
            to: user.email,
            subject: title,
            text: message,
            html: getEmailHtmlTemplate(title, `<p>${message}</p>`),
          });
        } else if (type === 'PUSH') {
          if (user.fcmToken) {
            await sendFcmNotification(user.fcmToken, title, message, metadata);
          }
        }
      },
      { connection: redisConfig }
    );

// ── 3. Report/Export Worker ────────────────────────────────────
export const reportWorker = isRedisDisabled
  ? (new DisabledDevelopmentWorker('report-queue') as any)
  : new Worker(
      'report-queue',
      async (job: Job) => {
        const { userId, reportType } = job.data;
        logger.info(`[worker] Generating ${reportType} report for user ${userId}`);

        if (reportType === 'gdpr_export') {
          const userRepo = AppDataSource.getRepository(User);
          const settingsRepo = AppDataSource.getRepository(UserSettings);
          const contactRepo = AppDataSource.getRepository(TrustedContact);
          const sessionRepo = AppDataSource.getRepository(TravelSession);
          const pingRepo = AppDataSource.getRepository(LocationPing);
          const alertRepo = AppDataSource.getRepository(Alert);
          const evidenceRepo = AppDataSource.getRepository(EvidenceEntry);

          const user = await userRepo.findOneBy({ id: userId });
          if (!user) return;

          const settings = await settingsRepo.findOne({ where: { userId } });
          const contacts = await contactRepo.find({ where: { userId } });
          const sessions = await sessionRepo.find({ where: { userId } });
          
          const sessionIds = sessions.map(s => s.id);
          let pings: LocationPing[] = [];
          if (sessionIds.length > 0) {
            pings = await pingRepo.find({ where: { sessionId: In(sessionIds) } });
          }

          const alerts = await alertRepo.find({ where: { userId } });
          const evidence = await evidenceRepo.find({ where: { userId } });

          const exportPayload = {
            exportedAt: new Date().toISOString(),
            profile: {
              id: user.id,
              name: user.name,
              email: user.email,
              phone: user.phone,
              createdAt: user.createdAt,
            },
            settings,
            contacts,
            sessions,
            pings,
            alerts,
            evidence,
          };

          // The authenticated export endpoint decrypts on demand. Personal
          // data is never written to a public or plaintext filesystem path.
          void exportPayload;
          const downloadUrl = '/api/v1/users/export-data';
          const notifRepo = AppDataSource.getRepository(Notification);
          await notifRepo.save(
            notifRepo.create({
              userId,
              type: 'IN_APP',
              title: 'GDPR Data Export Complete',
              message: 'Your personal data archive is compiled and ready for download.',
              metadata: { downloadUrl },
            })
          );

          logger.info({ userId }, '[worker] GDPR export is ready through the authenticated endpoint');
        }
      },
      { connection: redisConfig }
    );

// ── 4. Cleanup/Cron Worker ─────────────────────────────────────
export const cleanupWorker = isRedisDisabled
  ? (new DisabledDevelopmentWorker('cleanup-queue') as any)
  : new Worker(
      'cleanup-queue',
      async (job: Job) => {
        logger.info(`[worker] Executing cleanup cron task: ${job.name}`);
        const now = new Date();

        if (job.name === 'checkin-expiry') {
          const result = await scanScheduledCheckins(now);
          if (result.reminded || result.missed) {
            logger.info({ ...result }, '[worker] Scheduled check-in scan completed');
          }
        } else if (job.name === 'escalation-scan') {
          await advanceDueEscalations(now);
        } else if (job.name === 'session-expiry') {
          await AppDataSource.transaction(async (manager) => {
            const activeOverdue = await manager.find(TravelSession, {
              where: { status: 'active', expectedEndAt: LessThan(now) },
            });

            if (activeOverdue.length === 0) return;

            logger.info(`[worker] Session Expiry: Marking ${activeOverdue.length} active sessions as expired.`);

            for (const session of activeOverdue) {
              session.status = 'expired';
              session.endedAt = now;
              await manager.save(TravelSession, session);
            }
          });
        } else if (job.name === 'zone-expiry') {
          await AppDataSource.transaction(async (manager) => {
            const expiredZones = await manager.find(UnsafeZone, {
              where: { isActive: true, expiresAt: LessThan(now) },
            });

            if (expiredZones.length === 0) return;

            logger.info(`[worker] Zone Expiry: Deactivating ${expiredZones.length} expired unsafe zones.`);

            for (const zone of expiredZones) {
              zone.isActive = false;
              await manager.save(UnsafeZone, zone);
            }
          });
        } else if (job.name === 'gdpr-purge') {
          await AppDataSource.transaction(async (manager) => {
            const retentionSetting = await manager.findOne(SystemSetting, {
              where: { key: 'location_retention_days' },
            });

            const retentionDays = retentionSetting ? parseInt(retentionSetting.value, 10) : 90;
            const threshold = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

            const deleteResult = await manager.createQueryBuilder()
              .delete()
              .from(LocationPing)
              .where('pingedAt < :threshold', { threshold })
              .execute();

            logger.info(`[worker] GDPR Purge: Deleted ${deleteResult.affected ?? 0} location pings older than ${retentionDays} days.`);
          });
        }
      },
      { connection: redisConfig }
    );

// Worker registration logger
const workers = [emailWorker, notificationWorker, reportWorker, cleanupWorker];
for (const w of workers) {
  w.on('failed', (job: any, err: any) => {
    logger.error(`[worker] Job ${job?.id} in queue ${w.name} failed: ${err.message}`);
  });
}
