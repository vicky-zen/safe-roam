/**
 * src/jobs/scheduler.ts
 *
 * Background worker executing SafeRoam's periodic maintenance and safety audits.
 * Enforces graceful start/stop timers.
 */

import { LessThan, In } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { ScheduledCheckin } from '../entities/ScheduledCheckin.js';
import { TravelSession } from '../entities/TravelSession.js';
import { UnsafeZone } from '../entities/UnsafeZone.js';
import { LocationPing } from '../entities/LocationPing.js';
import { SystemSetting } from '../entities/SystemSetting.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { UserSettings } from '../entities/UserSettings.js';
import { sendSms, sendEmail, getEmailHtmlTemplate } from '../services/notification.service.js';

let checkinInterval: NodeJS.Timeout | null = null;
let sessionInterval: NodeJS.Timeout | null = null;
let zoneInterval: NodeJS.Timeout | null = null;
let purgeInterval: NodeJS.Timeout | null = null;

/**
 * 1. Check-in Expiry Job
 * Scans for pending check-ins where deadline < NOW() and marks them missed,
 * then dispatches safety warnings to trusted contacts.
 */
export async function checkinExpiryJob(): Promise<void> {
  try {
    const now = new Date();
    await AppDataSource.transaction(async (manager) => {
      const checkins = await manager.find(ScheduledCheckin, {
        where: { status: 'pending', deadline: LessThan(now) },
        relations: ['user'],
      });

      if (checkins.length === 0) return;

      console.log(`[jobs] Check-in Expiry: Found ${checkins.length} missed check-ins.`);

      for (const checkin of checkins) {
        checkin.status = 'missed';
        checkin.missedAt = now;
        await manager.save(ScheduledCheckin, checkin);

        // Fetch User settings for notifications
        const settings = await manager.findOne(UserSettings, { where: { userId: checkin.userId } });

        // Resolve trusted contacts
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

        const warnMessage = checkin.message || `SafeRoam Alert: ${checkin.user.name} missed a scheduled safety check-in. Please contact them.`;

        // Send notifications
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
  } catch (err) {
    console.error('[jobs] Error running check-in expiry job:', err);
  }
}

/**
 * 2. Session Expiry Job
 * Timeout active sessions that passed expectedEndAt.
 */
export async function sessionExpiryJob(): Promise<void> {
  try {
    const now = new Date();
    await AppDataSource.transaction(async (manager) => {
      const activeOverdue = await manager.find(TravelSession, {
        where: { status: 'active', expectedEndAt: LessThan(now) },
      });

      if (activeOverdue.length === 0) return;

      console.log(`[jobs] Session Expiry: Marking ${activeOverdue.length} active sessions as expired.`);

      for (const session of activeOverdue) {
        session.status = 'expired';
        session.endedAt = now;
        await manager.save(TravelSession, session);
      }
    });
  } catch (err) {
    console.error('[jobs] Error running session expiry job:', err);
  }
}

/**
 * 3. Zone Expiry Job
 * Mark unsafe zones with passed expiresAt as inactive.
 */
export async function zoneExpiryJob(): Promise<void> {
  try {
    const now = new Date();
    await AppDataSource.transaction(async (manager) => {
      const expiredZones = await manager.find(UnsafeZone, {
        where: { isActive: true, expiresAt: LessThan(now) },
      });

      if (expiredZones.length === 0) return;

      console.log(`[jobs] Zone Expiry: Deactivating ${expiredZones.length} expired unsafe zones.`);

      for (const zone of expiredZones) {
        zone.isActive = false;
        await manager.save(UnsafeZone, zone);
      }
    });
  } catch (err) {
    console.error('[jobs] Error running zone expiry job:', err);
  }
}

/**
 * 4. Location GDPR Purge Job
 * Deletes location pings older than retention threshold (default 90 days).
 */
export async function gdprPurgeJob(): Promise<void> {
  try {
    const now = new Date();
    await AppDataSource.transaction(async (manager) => {
      const retentionDaysSetting = await manager.findOne(SystemSetting, {
        where: { key: 'location_retention_days' },
      });

      const retentionDays = retentionDaysSetting ? parseInt(retentionDaysSetting.value, 10) : 90;
      const threshold = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);

      const deleteResult = await manager.createQueryBuilder()
        .delete()
        .from(LocationPing)
        .where('pingedAt < :threshold', { threshold })
        .execute();

      console.log(`[jobs] GDPR Purge: Deleted ${deleteResult.affected ?? 0} location pings older than ${retentionDays} days.`);
    });
  } catch (err) {
    console.error('[jobs] Error running GDPR purge job:', err);
  }
}

/**
 * Boots background scheduled workers.
 */
export function startBackgroundJobs(): void {
  console.log('[jobs] Booting periodic scheduler workers...');

  // Scan check-ins every 60 seconds
  checkinInterval = setInterval(() => { void checkinExpiryJob(); }, 60 * 1000);

  // Scan overdue sessions every 5 minutes
  sessionInterval = setInterval(() => { void sessionExpiryJob(); }, 5 * 60 * 1000);

  // Scan expired zones every hour
  zoneInterval = setInterval(() => { void zoneExpiryJob(); }, 60 * 60 * 1000);

  // Run GDPR purge every 24 hours
  purgeInterval = setInterval(() => { void gdprPurgeJob(); }, 24 * 60 * 60 * 1000);

  // Queue initial checks shortly after startup
  setTimeout(() => { void checkinExpiryJob(); }, 5 * 1000);
  setTimeout(() => { void sessionExpiryJob(); }, 10 * 1000);
  setTimeout(() => { void zoneExpiryJob(); }, 15 * 1000);
  setTimeout(() => { void gdprPurgeJob(); }, 20 * 1000);
}

/**
 * Gracefully shuts down scheduler workers.
 */
export function stopBackgroundJobs(): void {
  console.log('[jobs] Stopping periodic scheduler workers...');
  if (checkinInterval) clearInterval(checkinInterval);
  if (sessionInterval) clearInterval(sessionInterval);
  if (zoneInterval) clearInterval(zoneInterval);
  if (purgeInterval) clearInterval(purgeInterval);
}
