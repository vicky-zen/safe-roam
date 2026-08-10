import { Worker, type Job } from 'bullmq';
import fs from 'fs';
import path from 'path';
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

const EXPORTS_DIR = path.resolve(__dirname, '../../public/exports');
if (!fs.existsSync(EXPORTS_DIR)) {
  fs.mkdirSync(EXPORTS_DIR, { recursive: true });
}

class MockWorker {
  constructor(public name: string) {}
  async close() {}
  on(_event: string, _listener: any) {
    return this;
  }
}

// ── 1. Email Worker ────────────────────────────────────────────
export const emailWorker = isRedisDisabled
  ? (new MockWorker('email-queue') as any)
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
  ? (new MockWorker('notification-queue') as any)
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
  ? (new MockWorker('report-queue') as any)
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

          const filename = `gdpr-export-${userId}-${Date.now()}.json`;
          const filePath = path.join(EXPORTS_DIR, filename);
          await fs.promises.writeFile(filePath, JSON.stringify(exportPayload, null, 2));

          // Notify the user via In-App notification
          const downloadUrl = `/exports/${filename}`;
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

          logger.info(`[worker] GDPR export complete: ${filename}`);
        }
      },
      { connection: redisConfig }
    );

// ── 4. Cleanup/Cron Worker ─────────────────────────────────────
export const cleanupWorker = isRedisDisabled
  ? (new MockWorker('cleanup-queue') as any)
  : new Worker(
      'cleanup-queue',
      async (job: Job) => {
        logger.info(`[worker] Executing cleanup cron task: ${job.name}`);
        const now = new Date();

        if (job.name === 'checkin-expiry') {
          await AppDataSource.transaction(async (manager) => {
            const checkins = await manager.find(ScheduledCheckin, {
              where: { status: 'pending', deadline: LessThan(now) },
              relations: ['user'],
            });

            if (checkins.length === 0) return;

            logger.info(`[worker] Check-in Expiry: Found ${checkins.length} missed check-ins.`);

            for (const checkin of checkins) {
              checkin.status = 'missed';
              checkin.missedAt = now;
              await manager.save(ScheduledCheckin, checkin);

              const settings = await manager.findOne(UserSettings, { where: { userId: checkin.userId } });
              let contacts: TrustedContact[] = [];
              if (checkin.contactIds && checkin.contactIds.length > 0) {
                contacts = await manager.find(TrustedContact, {
                  where: { userId: checkin.userId, id: In(checkin.contactIds) },
                });
              } else {
                contacts = await manager.find(TrustedContact, {
                  where: { userId: checkin.userId },
                });
              }

              const warnMessage = checkin.message || `SafeRoam Alert: ${checkin.user.name} missed a scheduled safety check-in. Please contact them immediately.`;

              for (const contact of contacts) {
                const channels = contact.notifyVia || ['sms'];

                if (channels.includes('sms') && contact.contactPhone && (!settings || settings.notifyViaSms)) {
                  await sendSms(contact.contactPhone, warnMessage);
                }

                if (channels.includes('email') && contact.contactEmail && (!settings || settings.notifyViaEmail)) {
                  await sendEmail({
                    to: contact.contactEmail,
                    subject: 'SafeRoam Alert: Missed Safety Check-in',
                    text: warnMessage,
                    html: getEmailHtmlTemplate('SafeRoam Alert', `<p>${warnMessage}</p>`),
                  });
                }
              }
            }
          });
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
