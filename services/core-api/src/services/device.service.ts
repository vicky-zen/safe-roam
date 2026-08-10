/**
 * src/services/device.service.ts
 *
 * Device fingerprinting and session management.
 *
 * Features:
 *   - Generate unique device fingerprint from User-Agent + IP + accept-language
 *   - Track trusted devices
 *   - Detect new device logins
 *   - Track login history per device
 *   - Enable/disable device access
 *   - Alert on suspicious device activity
 */

import crypto from 'crypto';
import { AppDataSource } from '../config/data-source.js';
import { RefreshToken } from '../entities/RefreshToken.js';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import { auditLog, auditSecurityEvent, extractAuditContext } from './audit.service.js';

export interface DeviceInfo {
  fingerprint: string;
  userAgent: string;
  ipAddress: string;
  acceptLanguage: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  isTrusted: boolean;
  deviceName?: string; // Parsed from User-Agent
}

export interface NewDeviceAlert {
  userId: string;
  deviceId: string;
  deviceInfo: DeviceInfo;
  timestamp: Date;
}

/**
 * Generate a device fingerprint hash from request headers.
 * Combines multiple signals for uniqueness.
 */
export function generateDeviceFingerprint(
  userAgent: string,
  ipAddress: string,
  acceptLanguage?: string
): string {
  const data = [
    userAgent || '',
    ipAddress || '',
    acceptLanguage || '',
    // Add platform-specific identifiers
    extractPlatform(userAgent),
  ].join('|');

  return crypto.createHash('sha256').update(data).digest('hex').substring(0, 32);
}

/**
 * Parse device type from User-Agent
 */
export function parseDeviceType(userAgent: string): string {
  if (!userAgent) return 'unknown';

  const ua = userAgent.toLowerCase();

  if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone')) {
    return 'mobile';
  }
  if (ua.includes('tablet') || ua.includes('ipad')) {
    return 'tablet';
  }
  if (ua.includes('bot') || ua.includes('crawler') || ua.includes('spider')) {
    return 'bot';
  }
  return 'desktop';
}

/**
 * Parse OS from User-Agent
 */
export function parseOS(userAgent: string): string {
  if (!userAgent) return 'unknown';

  const ua = userAgent.toLowerCase();

  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('mac os') || ua.includes('macos')) return 'macOS';
  if (ua.includes('iphone') || ua.includes('ipad')) return 'iOS';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('linux')) return 'Linux';
  if (ua.includes('ubuntu')) return 'Ubuntu';

  return 'unknown';
}

/**
 * Parse browser from User-Agent
 */
export function parseBrowser(userAgent: string): string {
  if (!userAgent) return 'unknown';

  const ua = userAgent.toLowerCase();

  if (ua.includes('edg/') || ua.includes('edge/')) return 'Edge';
  if (ua.includes('chrome/') && !ua.includes('chromium')) return 'Chrome';
  if (ua.includes('firefox/')) return 'Firefox';
  if (ua.includes('safari/') && !ua.includes('chrome')) return 'Safari';
  if (ua.includes('opera/') || ua.includes('opr/')) return 'Opera';

  return 'unknown';
}

function extractPlatform(userAgent: string): string {
  return `${parseOS(userAgent)}-${parseDeviceType(userAgent)}`;
}

/**
 * Get device name for display (e.g., "Chrome on Windows")
 */
export function getDeviceName(fingerprint: string, userAgent: string): string {
  const browser = parseBrowser(userAgent);
  const os = parseOS(userAgent);
  return `${browser} on ${os}`;
}

/**
 * Register a new device for a user (called on successful login).
 * Returns whether this is a new/untrusted device.
 */
export async function registerDevice(
  userId: string,
  userAgent: string,
  ipAddress: string,
  acceptLanguage?: string
): Promise<{ isNewDevice: boolean; isTrusted: boolean; deviceId: string }> {
  const fingerprint = generateDeviceFingerprint(userAgent, ipAddress, acceptLanguage);
  const deviceName = getDeviceName(fingerprint, userAgent);

  // Check if this device is already registered
  const existingToken = await AppDataSource.getRepository(RefreshToken).findOne({
    where: {
      userId,
      deviceInfo: userAgent,
    },
    order: { createdAt: 'DESC' },
  });

  if (existingToken) {
    // Known device - update last seen
    const isTrusted = true;
    return { isNewDevice: false, isTrusted, deviceId: existingToken.id };
  }

  // New device - notify if user has trusted devices already
  const existingDevices = await AppDataSource.getRepository(RefreshToken)
    .count({ where: { userId, isRevoked: false } });

  const isNewDevice = existingDevices > 0; // If they have existing devices
  const isTrusted = false; // New devices must be verified

  // Log new device registration
  if (isNewDevice) {
    logger.info(`[device] New device registered for user ${userId}: ${deviceName}`);

    // Cache fingerprint for quick lookup
    if (!isRedisDisabled && redisConnection) {
      await redisConnection.setex(
        `device:untrusted:${userId}:${fingerprint}`,
        86400, // 24 hour window
        JSON.stringify({ userAgent, ipAddress, registeredAt: Date.now() })
      );
    }
  }

  return { isNewDevice, isTrusted, deviceId: fingerprint };
}

/**
 * Verify/trust a device (called after user confirms device ownership)
 */
export async function trustDevice(
  userId: string,
  deviceFingerprint: string
): Promise<void> {
  if (isRedisDisabled || !redisConnection) {
    logger.warn('[device] Redis unavailable, cannot trust device');
    return;
  }

  try {
    // Add to trusted devices set (30 day TTL)
    const key = `device:trusted:${userId}`;
    await redisConnection.sadd(key, deviceFingerprint);
    await redisConnection.expire(key, 30 * 24 * 60 * 60);

    // Remove from untrusted list
    await redisConnection.del(`device:untrusted:${userId}:${deviceFingerprint}`);

    // Notify user
    logger.info(`[device] Device ${deviceFingerprint} trusted for user ${userId}`);
  } catch (err) {
    logger.error('[device] Failed to trust device:', err);
  }
}

/**
 * Check if a device is trusted
 */
export async function isDeviceTrusted(
  userId: string,
  deviceFingerprint: string
): Promise<boolean> {
  if (isRedisDisabled || !redisConnection) {
    return true; // Fail open if Redis unavailable
  }

  try {
    const key = `device:trusted:${userId}`;
    const isMember = await redisConnection.sismember(key, deviceFingerprint);
    return isMember === 1;
  } catch (err) {
    logger.error('[device] Failed to check device trust:', err);
    return true; // Fail open
  }
}

/**
 * Remove a trusted device
 */
export async function removeDevice(
  userId: string,
  deviceFingerprint: string
): Promise<void> {
  if (isRedisDisabled || !redisConnection) {
    return;
  }

  try {
    const key = `device:trusted:${userId}`;
    await redisConnection.srem(key, deviceFingerprint);
    logger.info(`[device] Device ${deviceFingerprint} removed for user ${userId}`);
  } catch (err) {
    logger.error('[device] Failed to remove device:', err);
  }
}

/**
 * Get list of user's trusted devices
 */
export async function getTrustedDevices(userId: string): Promise<string[]> {
  if (isRedisDisabled || !redisConnection) {
    return [];
  }

  try {
    const key = `device:trusted:${userId}`;
    return await redisConnection.smembers(key);
  } catch (err) {
    logger.error('[device] Failed to get trusted devices:', err);
    return [];
  }
}

/**
 * Check for suspicious login (different device/IP pattern)
 */
export async function checkSuspiciousLogin(
  userId: string,
  userAgent: string,
  ipAddress: string,
  context: any
): Promise<{ suspicious: boolean; reason?: string }> {
  const fingerprint = generateDeviceFingerprint(userAgent, ipAddress);

  try {
    // Get recent tokens for this user
    const recentTokens = await AppDataSource.getRepository(RefreshToken)
      .createQueryBuilder('token')
      .where('token.userId = :userId', { userId })
      .andWhere('token.createdAt > DATE_SUB(NOW(), INTERVAL 30 DAY)')
      .orderBy('token.createdAt', 'DESC')
      .limit(10)
      .getMany();

    if (recentTokens.length === 0) {
      return { suspicious: false }; // First login ever
    }

    // Check 1: New device + new IP (potential theft)
    const knownUserAgents = new Set(recentTokens.map(t => t.deviceInfo));
    if (!knownUserAgents.has(userAgent)) {
      // Different device
      const knownIps = new Set(recentTokens.map(t => t.ipAddress));
      if (!knownIps.has(ipAddress)) {
        await auditSecurityEvent('new_device_new_ip', {
          fingerprint,
          previousIps: Array.from(knownIps),
          currentIp: ipAddress,
        }, context);

        return {
          suspicious: true,
          reason: 'Login from new device and new IP address',
        };
      }
    }

    // Check 2: Rapid token creation from different locations
    if (recentTokens.length >= 3) {
      const recentIps = recentTokens.slice(0, 3).map(t => t.ipAddress);
      const uniqueIps = new Set(recentIps).size;
      if (uniqueIps >= 3) {
        await auditSecurityEvent('impossible_travel', {
          fingerprint,
          ips: recentIps,
        }, context);

        return {
          suspicious: true,
          reason: 'Multiple logins from different locations detected',
        };
      }
    }

    // Check 3: Unusual time pattern (logged in at unusual hours)
    const hour = new Date().getHours();
    if ((hour >= 2 && hour <= 5)) {
      const dayTokens = recentTokens.filter(t => {
        const tokenHour = new Date(t.createdAt).getHours();
        return tokenHour >= 2 && tokenHour <= 5;
      });
      if (dayTokens.length === 0) {
        logger.warn(`[device] User ${userId} logged in at unusual hour: ${hour}`);
      }
    }

    return { suspicious: false };
  } catch (err) {
    logger.error('[device] Suspicious login check failed:', err);
    return { suspicious: false }; // Don't block on error
  }
}

/**
 * Revoke all sessions for a specific device
 */
export async function revokeDeviceSessions(
  userId: string,
  deviceFingerprint: string
): Promise<number> {
  const tokenRepo = AppDataSource.getRepository(RefreshToken);

  const tokens = await tokenRepo.find({
    where: { userId },
  });

  // Find tokens with matching device fingerprint
  const toRevoke = tokens.filter(t => {
    const fp = generateDeviceFingerprint(
      t.deviceInfo || '',
      t.ipAddress || ''
    );
    return fp === deviceFingerprint;
  });

  const now = new Date();
  await tokenRepo
    .createQueryBuilder()
    .update(RefreshToken)
    .set({ isRevoked: true, revokedAt: now, revokedReason: 'device_revoked' })
    .whereInIds(toRevoke.map(t => t.id))
    .execute();

  // Remove from trusted devices
  await removeDevice(userId, deviceFingerprint);

  logger.info(`[device] Revoked ${toRevoke.length} sessions for device ${deviceFingerprint}`);

  return toRevoke.length;
}

/**
 * Revoke all sessions EXCEPT current device
 */
export async function revokeOtherDevices(
  userId: string,
  currentDeviceInfo: string
): Promise<number> {
  const now = new Date();

  const result = await AppDataSource.getRepository(RefreshToken)
    .createQueryBuilder()
    .update(RefreshToken)
    .set({ isRevoked: true, revokedAt: now, revokedReason: 'logout_other_devices' })
    .where('userId = :userId AND deviceInfo != :current AND isRevoked = false', {
      userId,
      current: currentDeviceInfo,
    })
    .execute();

  logger.info(`[device] Revoked ${result.affected} other sessions for user ${userId}`);

  return result.affected ?? 0;
}