/**
 * src/services/audit.service.ts
 *
 * Comprehensive audit logging for security and compliance.
 *
 * Captures:
 *   - Authentication events (login, logout, failure)
 *   - Authorization changes (role/permission modifications)
 *   - Data access (export, bulk operations)
 *   - Security events (suspicious activity, policy changes)
 *   - Admin actions (user management, system changes)
 *
 * Storage: Async queue to avoid blocking requests
 */

import { AppDataSource } from '../config/data-source.js';
import { AuditLog } from '../entities/AuditLog.js';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';

// Event types for audit logging
export type AuditEventType =
  // Auth events
  | 'auth.login.success'
  | 'auth.login.failure'
  | 'auth.logout'
  | 'auth.token_refresh'
  | 'auth.mfa.enabled'
  | 'auth.mfa.disabled'
  | 'auth.mfa.verify'
  | 'auth.password_changed'
  | 'auth.password_reset_request'
  | 'auth.otp_requested'
  | 'auth.otp_verified'
  | 'auth.duress_detected'
  // User events
  | 'user.created'
  | 'user.updated'
  | 'user.deleted'
  | 'user.suspended'
  | 'user.reactivated'
  // Admin events
  | 'admin.login.success'
  | 'admin.login.failure'
  | 'admin.user_suspended'
  | 'admin.user_deleted'
  | 'admin.user_export'
  | 'admin.role_created'
  | 'admin.role_updated'
  | 'admin.permission_granted'
  // Session events
  | 'session.started'
  | 'session.ended'
  | 'session.sos_triggered'
  | 'session.checkin'
  // Data events
  | 'data.export'
  | 'data.purge'
  | 'data.bulk_operation'
  // Security events
  | 'security.suspicious_activity'
  | 'security.rate_limit_exceeded'
  | 'security.token_revoked'
  | 'security.policy_changed';

export interface AuditContext {
  userId?: string;
  adminId?: string;
  sessionId?: string;
  ipAddress?: string;
  userAgent?: string;
  resourceType?: string;
  resourceId?: string;
}

export interface AuditEvent {
  type: AuditEventType;
  context: AuditContext;
  metadata?: Record<string, unknown>;
  severity?: 'info' | 'warning' | 'critical';
}

/**
 * Queue for async audit logging
 */
let auditQueue: AuditEvent[] = [];
const FLUSH_INTERVAL_MS = 1000;
const MAX_BATCH_SIZE = 50;

// Periodic flush to database
if (typeof setInterval !== 'undefined') {
  setInterval(flushAuditQueue, FLUSH_INTERVAL_MS);
}

/**
 * Log an audit event (non-blocking)
 */
export async function auditLog(event: AuditEvent): Promise<void> {
  // Add to queue for batch processing
  auditQueue.push({
    ...event,
    severity: event.severity ?? inferSeverity(event.type),
  });

  // Also emit to Redis for real-time monitoring
  if (!isRedisDisabled && redisConnection) {
    try {
      await redisConnection.publish('audit:events', JSON.stringify(event));
    } catch {
      // Non-blocking, ignore Redis errors
    }
  }

  // Flush immediately if batch is large
  if (auditQueue.length >= MAX_BATCH_SIZE) {
    await flushAuditQueue();
  }
}

/**
 * Flush audit queue to database
 */
export async function flushAuditQueue(): Promise<void> {
  if (auditQueue.length === 0) return;

  const toFlush = auditQueue.splice(0, MAX_BATCH_SIZE);

  try {
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const entries = toFlush.map(event => auditRepo.create({
      action: event.type,
      adminId: event.context.adminId ?? null,
      ipAddress: event.context.ipAddress ?? null,
      userAgent: event.context.userAgent ?? null,
      actionTarget: event.context.resourceType ?? null,
      actionTargetId: event.context.resourceId ?? null,
      diff: {
        ...(event.metadata ?? {}),
        userId: event.context.userId ?? null,
        sessionId: event.context.sessionId ?? null,
        severity: event.severity ?? 'info',
      },
    }));

    await auditRepo.save(entries);
    logger.debug(`[audit] Flushed ${entries.length} audit events`);
  } catch (err) {
    logger.error(err, '[audit] Failed to flush audit queue');
    // Re-add to queue for retry
    auditQueue.unshift(...toFlush);
  }
}

/**
 * Infer severity from event type
 */
function inferSeverity(type: string): 'info' | 'warning' | 'critical' {
  if (type.includes('failure') || type.includes('suspicious')) {
    return 'warning';
  }
  if (type.includes('deleted') || type.includes('security') || type.includes('duress')) {
    return 'critical';
  }
  return 'info';
}

/**
 * Helper to extract audit context from Express request
 */
export function extractAuditContext(req: any): AuditContext {
  return {
    userId: req.user?.id,
    adminId: req.admin?.id,
    sessionId: req.sessionId,
    ipAddress: req.ip ?? req.headers['x-forwarded-for'],
    userAgent: req.headers['user-agent'],
  };
}

// ── Specialized Audit Functions ─────────────────────────────────

/**
 * Log successful admin login
 */
export async function auditAdminLogin(
  adminId: string,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'admin.login.success',
    context,
    metadata: { adminId },
  });
}

/**
 * Log failed admin login attempt
 */
export async function auditAdminLoginFailure(
  email: string,
  reason: string,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'admin.login.failure',
    context,
    metadata: { attemptedEmail: email, reason },
    severity: 'warning',
  });
}

/**
 * Log user authentication
 */
export async function auditAuthSuccess(
  userId: string,
  method: 'password' | 'otp' | 'oauth' | 'social',
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'auth.login.success',
    context: { ...context, userId },
    metadata: { method },
  });
}

/**
 * Log failed authentication
 */
export async function auditAuthFailure(
  identifier: string,
  reason: string,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'auth.login.failure',
    context,
    metadata: { identifier, reason },
    severity: 'warning',
  });
}

/**
 * Log duress password detection
 */
export async function auditDuressDetected(
  userId: string,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'auth.duress_detected',
    context: { ...context, userId },
    metadata: { alert: true },
    severity: 'critical',
  });
}

/**
 * Log user data export (GDPR)
 */
export async function auditDataExport(
  userId: string,
  dataTypes: string[],
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'data.export',
    context: { ...context, userId },
    metadata: { dataTypes, gdrpCompliant: true },
  });
}

/**
 * Log security event
 */
export async function auditSecurityEvent(
  eventType: 'suspicious_login' | 'rate_limit' | 'token_theft' | 'unauthorized_access' | 'new_device_new_ip' | 'impossible_travel',
  details: Record<string, unknown>,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'security.suspicious_activity',
    context,
    metadata: { eventType, ...details },
    severity: 'warning',
  });
}

/**
 * Log permission/role change (admin action)
 */
export async function auditPermissionChange(
  adminId: string,
  targetUserId: string,
  action: 'grant' | 'revoke',
  permission: string,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'admin.permission_granted', // Using existing type
    context: { ...context, adminId },
    metadata: { targetUserId, action, permission },
  });
}

/**
 * Log bulk operation
 */
export async function auditBulkOperation(
  operation: 'delete' | 'update' | 'export',
  resourceType: string,
  count: number,
  context: AuditContext
): Promise<void> {
  await auditLog({
    type: 'data.bulk_operation',
    context,
    metadata: { operation, resourceType, count },
  });
}
