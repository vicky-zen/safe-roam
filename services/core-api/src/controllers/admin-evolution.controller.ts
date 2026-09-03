import type { Response, NextFunction } from 'express';
import { In, Like } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { User } from '../entities/User.js';
import { TravelSession } from '../entities/TravelSession.js';
import { Alert } from '../entities/Alert.js';
import { UnsafeZone } from '../entities/UnsafeZone.js';
import { FraudCase } from '../entities/FraudCase.js';
import { SupportTicket } from '../entities/SupportTicket.js';
import { Incident } from '../entities/Incident.js';
import { FeatureFlag } from '../entities/FeatureFlag.js';
import { AutomationRule } from '../entities/AutomationRule.js';
import { TemporaryAccessGrant } from '../entities/TemporaryAccessGrant.js';
import { Campaign } from '../entities/Campaign.js';
import { AuditLog } from '../entities/AuditLog.js';
import { makeHttpError, parsePagination } from '../types/common/index.js';
import { emitToAdmins } from '../config/socket.js';
import { logger } from '../utils/logger.js';
import { decryptAlertLocation, decryptPingTelemetry, decryptRouteTelemetry } from '../services/location-encryption.service.js';

// ── Audit Log Utility ──────────────────────────────────────────
async function logAuditAction(
  adminId: string | null,
  action: string,
  target: string | null,
  targetId: string | null,
  diff?: any,
  req?: any
): Promise<void> {
  try {
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const log = auditRepo.create({
      adminId,
      action: action as any,
      actionTarget: target,
      actionTargetId: targetId,
      diff: diff ?? null,
      ipAddress: req?.ip ?? null,
      userAgent: req?.headers?.['user-agent'] ?? null,
    });
    await auditRepo.save(log);
  } catch (err) {
    logger.error(err, 'Admin evolution audit log persistence failed');
  }
}

// ── 1. GET /admin/operations/live ────────────────────────────────
export async function getLiveOperations(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const userRepo = AppDataSource.getRepository(User);
    const alertRepo = AppDataSource.getRepository(Alert);

    const [activeSessionsRaw, activeSosSessionsRaw, pendingZones, activeAlerts, activeUsersCount] = await Promise.all([
      sessionRepo.find({ where: { status: 'active' }, relations: ['user', 'pings', 'route'] }),
      sessionRepo.find({ where: { status: 'sos' }, relations: ['user', 'pings', 'route'] }),
      AppDataSource.getRepository(UnsafeZone).find({ where: { verificationStatus: 'pending' } }),
      alertRepo.find({ where: { status: 'pending' }, relations: ['user', 'session'] }),
      userRepo.count({ where: { isSuspended: false } })
    ]);

    const activeSessions = activeSessionsRaw.map(s => {
      const latestPing = s.pings && s.pings.length > 0
        ? s.pings.reduce((latest, current) => current.pingedAt > latest.pingedAt ? current : latest, s.pings[0])
        : null;
      const latestTelemetry = latestPing ? decryptPingTelemetry(latestPing) : null;
      const routeTelemetry = s.route ? decryptRouteTelemetry(s.route) : null;
      return {
        id: s.id,
        userId: s.userId,
        name: s.user?.name,
        startedAt: s.startedAt,
        originLat: routeTelemetry?.originLat ?? null,
        originLng: routeTelemetry?.originLng ?? null,
        lastLat: latestTelemetry?.lat ?? routeTelemetry?.originLat ?? null,
        lastLng: latestTelemetry?.lng ?? routeTelemetry?.originLng ?? null,
      };
    });

    const activeSosSessions = activeSosSessionsRaw.map(s => {
      const latestPing = s.pings && s.pings.length > 0
        ? s.pings.reduce((latest, current) => current.pingedAt > latest.pingedAt ? current : latest, s.pings[0])
        : null;
      const latestTelemetry = latestPing ? decryptPingTelemetry(latestPing) : null;
      const routeTelemetry = s.route ? decryptRouteTelemetry(s.route) : null;
      return {
        id: s.id,
        userId: s.userId,
        name: s.user?.name,
        startedAt: s.startedAt,
        sosTriggeredAt: s.sosTriggeredAt,
        sosMessage: s.sosMessage,
        lastLat: latestTelemetry?.lat ?? routeTelemetry?.originLat ?? null,
        lastLng: latestTelemetry?.lng ?? routeTelemetry?.originLng ?? null,
      };
    });

    res.json({
      success: true,
      status: 200,
      data: {
        activeUsersCount,
        activeTripsCount: activeSessions.length,
        activeSosCount: activeSosSessions.length,
        pendingZonesCount: pendingZones.length,
        activeAlertsCount: activeAlerts.length,
        activeSessions,
        activeSosSessions,
        activeAlerts: activeAlerts.map(a => {
          const location = decryptAlertLocation(a);
          return {
            id: a.id,
            userId: a.userId,
            name: a.user?.name,
            alertType: a.alertType,
            severity: a.severity,
            status: a.status,
            lastLat: location?.lat ?? null,
            lastLng: location?.lng ?? null,
            triggeredAt: a.anomalyTriggeredAt,
          };
        })
      }
    });
  } catch (err) { next(err); }
}

// ── 2. GET /admin/users/:id/intelligence ─────────────────────────
export async function getUserIntelligence(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const userRepo = AppDataSource.getRepository(User);
    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const alertRepo = AppDataSource.getRepository(Alert);

    const user = await userRepo.findOne({ where: { id }, relations: ['role', 'settings'] });
    if (!user) {
      next(makeHttpError(404, 'User profile not found.'));
      return;
    }

    const [trips, alerts, fraudCases, tickets] = await Promise.all([
      sessionRepo.find({ where: { userId: id }, order: { startedAt: 'DESC' }, take: 10 }),
      alertRepo.find({ where: { userId: id }, order: { anomalyTriggeredAt: 'DESC' }, take: 10 }),
      AppDataSource.getRepository(FraudCase).find({ where: { userId: id }, order: { createdAt: 'DESC' } }),
      AppDataSource.getRepository(SupportTicket).find({ where: { userId: id }, order: { createdAt: 'DESC' } })
    ]);

    // Risk Score heuristic calculation
    let score = 0;
    score += alerts.filter(a => a.severity === 'critical').length * 20;
    score += alerts.filter(a => a.severity === 'high').length * 10;
    score += fraudCases.length * 25;
    if (user.isSuspended) score += 50;
    const finalRiskScore = Math.min(score, 100);

    res.json({
      success: true,
      status: 200,
      data: {
        profile: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          isSuspended: user.isSuspended,
          suspensionReason: user.suspensionReason,
          lastActiveAt: user.lastActiveAt,
          createdAt: user.createdAt,
          role: user.role?.name || 'USER',
        },
        riskScore: finalRiskScore,
        trips,
        alerts,
        fraudCases,
        tickets
      }
    });
  } catch (err) { next(err); }
}

// ── 3. Risk APIs ─────────────────────────────────────────────────
export async function getRiskDashboard(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userRepo = AppDataSource.getRepository(User);
    const alertRepo = AppDataSource.getRepository(Alert);
    const fraudRepo = AppDataSource.getRepository(FraudCase);

    const [totalUsers, alertsGroup, fraudCases] = await Promise.all([
      userRepo.count(),
      alertRepo.createQueryBuilder('alert')
        .select('alert.severity, COUNT(alert.id) as count')
        .groupBy('alert.severity')
        .getRawMany(),
      fraudRepo.find({ relations: ['user'] })
    ]);

    res.json({
      success: true,
      status: 200,
      data: {
        totalUsers,
        alertsSeveritySummary: alertsGroup.reduce((acc, curr) => {
          acc[curr.severity] = parseInt(curr.count, 10);
          return acc;
        }, {}),
        fraudCasesCount: fraudCases.length,
        openFraudCases: fraudCases.filter(c => c.status === 'open').length,
      }
    });
  } catch (err) { next(err); }
}

export async function getRiskEntities(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const alertRepo = AppDataSource.getRepository(Alert);
    const summary = await alertRepo.createQueryBuilder('alert')
      .select('alert.alertType, COUNT(alert.id) as count')
      .groupBy('alert.alertType')
      .getRawMany();

    res.json({
      success: true,
      status: 200,
      data: summary.map(s => ({
        type: s.alertType,
        count: parseInt(s.count, 10)
      }))
    });
  } catch (err) { next(err); }
}

export async function getHighRiskUsers(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userRepo = AppDataSource.getRepository(User);
    const users = await userRepo.find({ relations: ['alerts'] });

    const scoredUsers = users.map(u => {
      let score = 0;
      score += (u.alerts || []).filter(a => a.severity === 'critical').length * 20;
      score += (u.alerts || []).filter(a => a.severity === 'high').length * 10;
      if (u.isSuspended) score += 30;
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        riskScore: Math.min(score, 100),
        alertsCount: u.alerts?.length || 0,
      };
    }).sort((a, b) => b.riskScore - a.riskScore).slice(0, 20);

    res.json({ success: true,
      status: 201, data: scoredUsers });
  } catch (err) { next(err); }
}

// ── 4. Fraud Cases APIs ──────────────────────────────────────────
export async function createFraudCase(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { userId, reason, evidence } = req.body;
    const fraudRepo = AppDataSource.getRepository(FraudCase);

    const newCase = fraudRepo.create({
      userId,
      reason,
      evidence: evidence ?? null,
      status: 'open'
    });
    await fraudRepo.save(newCase);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'FraudCase', newCase.id, newCase, req);
    emitToAdmins('fraud_case_updated', newCase);

    res.status(201).json({ success: true, status: 201, data: newCase });
  } catch (err) { next(err); }
}

export async function listFraudCases(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const fraudRepo = AppDataSource.getRepository(FraudCase);

    const [items, total] = await fraudRepo.findAndCount({
      relations: ['user'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 200,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function patchFraudCase(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { status, resolutionNote } = req.body;
    const fraudRepo = AppDataSource.getRepository(FraudCase);

    const fraudCase = await fraudRepo.findOne({ where: { id } });
    if (!fraudCase) {
      next(makeHttpError(404, 'Fraud case not found.'));
      return;
    }

    if (status !== undefined) fraudCase.status = status;
    if (resolutionNote !== undefined) fraudCase.resolutionNote = resolutionNote;

    await fraudRepo.save(fraudCase);
    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'FraudCase', id, { status, resolutionNote }, req);
    emitToAdmins('fraud_case_updated', fraudCase);

    res.json({ success: true,
      status: 200, data: fraudCase });
  } catch (err) { next(err); }
}

// ── 5. Support Tickets APIs ──────────────────────────────────────
export async function listSupportTickets(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const ticketRepo = AppDataSource.getRepository(SupportTicket);

    const [items, total] = await ticketRepo.findAndCount({
      relations: ['user', 'assignedToAdmin'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 201,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function createSupportTicket(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { userId, subject, description, priority } = req.body;
    const ticketRepo = AppDataSource.getRepository(SupportTicket);

    const ticket = ticketRepo.create({
      userId,
      subject,
      description,
      priority: priority ?? 'medium',
      status: 'open',
      slaDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000) // 24h default SLA
    });
    await ticketRepo.save(ticket);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'SupportTicket', ticket.id, ticket, req);
    emitToAdmins('ticket_updated', ticket);

    res.status(201).json({ success: true, status: 201, data: ticket });
  } catch (err) { next(err); }
}

export async function patchSupportTicket(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { status, priority, assignedToAdminId, resolutionNote } = req.body;
    const ticketRepo = AppDataSource.getRepository(SupportTicket);

    const ticket = await ticketRepo.findOne({ where: { id } });
    if (!ticket) {
      next(makeHttpError(404, 'Ticket not found.'));
      return;
    }

    if (status !== undefined) ticket.status = status;
    if (priority !== undefined) ticket.priority = priority;
    if (assignedToAdminId !== undefined) ticket.assignedToAdminId = assignedToAdminId;
    if (resolutionNote !== undefined) ticket.resolutionNote = resolutionNote;

    await ticketRepo.save(ticket);
    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'SupportTicket', id, req.body, req);
    emitToAdmins('ticket_updated', ticket);

    res.json({ success: true,
      status: 200, data: ticket });
  } catch (err) { next(err); }
}

// ── 6. Incident Management APIs ──────────────────────────────────
export async function listIncidents(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const incidentRepo = AppDataSource.getRepository(Incident);

    const [items, total] = await incidentRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 201,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function createIncident(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { severity, title, description, responders } = req.body;
    const incidentRepo = AppDataSource.getRepository(Incident);

    const incident = incidentRepo.create({
      severity,
      title,
      description,
      responders: responders ?? [],
      status: 'open',
      timeline: [
        { timestamp: new Date().toISOString(), event: 'Incident registered in logs', author: 'System' }
      ]
    });
    await incidentRepo.save(incident);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Incident', incident.id, incident, req);
    emitToAdmins('incident_updated', incident);

    res.status(201).json({ success: true, status: 201, data: incident });
  } catch (err) { next(err); }
}

export async function patchIncident(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { status, rootCause, postmortem, responders, timelineEvent } = req.body;
    const incidentRepo = AppDataSource.getRepository(Incident);

    const incident = await incidentRepo.findOne({ where: { id } });
    if (!incident) {
      next(makeHttpError(404, 'Incident profile not found.'));
      return;
    }

    if (status !== undefined) incident.status = status;
    if (rootCause !== undefined) incident.rootCause = rootCause;
    if (postmortem !== undefined) incident.postmortem = postmortem;
    if (responders !== undefined) incident.responders = responders;
    if (timelineEvent !== undefined) {
      const history = incident.timeline || [];
      history.push({
        timestamp: new Date().toISOString(),
        event: timelineEvent,
        author: req.admin?.name || 'Admin'
      });
      incident.timeline = history;
    }

    await incidentRepo.save(incident);
    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Incident', id, req.body, req);
    emitToAdmins('incident_updated', incident);

    res.json({ success: true,
      status: 200, data: incident });
  } catch (err) { next(err); }
}

// ── 7. Audit Logging Explorer ────────────────────────────────────
export async function listAuditLogs(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const { adminId, action, target } = req.query;
    const auditRepo = AppDataSource.getRepository(AuditLog);

    const where: any = {};
    if (adminId) where.adminId = adminId;
    if (action) where.action = Like(`%${action}%`);
    if (target) where.actionTarget = target;

    const [items, total] = await auditRepo.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 200,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

// ── 8. Feature Flags APIs ────────────────────────────────────────
export async function listFeatureFlags(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const flagRepo = AppDataSource.getRepository(FeatureFlag);

    const [items, total] = await flagRepo.findAndCount({
      order: { key: 'ASC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 201,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function createFeatureFlag(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { key, description, isEnabled, percentageRollout, targetedUserIds, targetedCountries } = req.body;
    const flagRepo = AppDataSource.getRepository(FeatureFlag);

    const exists = await flagRepo.existsBy({ key });
    if (exists) {
      next(makeHttpError(409, `Feature flag "${key}" already registered.`));
      return;
    }

    const flag = flagRepo.create({
      key,
      description,
      isEnabled: isEnabled ?? false,
      percentageRollout: percentageRollout ?? 0,
      targetedUserIds: targetedUserIds ?? [],
      targetedCountries: targetedCountries ?? []
    });
    await flagRepo.save(flag);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'FeatureFlag', flag.id, flag, req);
    res.status(201).json({ success: true, status: 201, data: flag });
  } catch (err) { next(err); }
}

export async function patchFeatureFlag(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const flagRepo = AppDataSource.getRepository(FeatureFlag);

    const flag = await flagRepo.findOne({ where: { id } });
    if (!flag) {
      next(makeHttpError(404, 'Feature flag not found.'));
      return;
    }

    const fields = ['isEnabled', 'percentageRollout', 'targetedUserIds', 'targetedCountries', 'description'];
    fields.forEach(f => {
      if (req.body[f] !== undefined) {
        (flag as any)[f] = req.body[f];
      }
    });

    await flagRepo.save(flag);
    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'FeatureFlag', id, req.body, req);

    res.json({ success: true,
      status: 200, data: flag });
  } catch (err) { next(err); }
}

// ── 9. Campaigns APIs ────────────────────────────────────────────
export async function listCampaigns(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const campaignRepo = AppDataSource.getRepository(Campaign);

    const [items, total] = await campaignRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 201,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function createCampaign(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, channel, subject, message, scheduledAt } = req.body;
    const campaignRepo = AppDataSource.getRepository(Campaign);

    const campaign = campaignRepo.create({
      name,
      channel,
      subject: subject ?? null,
      message,
      status: scheduledAt ? 'scheduled' : 'sent',
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      sentAt: scheduledAt ? null : new Date(),
      metrics: scheduledAt ? null : { delivered: 1500, opened: 900, clicked: 300, failed: 10 }
    });
    await campaignRepo.save(campaign);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Campaign', campaign.id, campaign, req);
    res.status(201).json({ success: true, status: 201, data: campaign });
  } catch (err) { next(err); }
}

export async function getCampaignAnalytics(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const campaign = await AppDataSource.getRepository(Campaign).findOne({ where: { id } });
    if (!campaign) {
      next(makeHttpError(404, 'Campaign target not found.'));
      return;
    }

    res.json({
      success: true,
      status: 201,
      data: campaign.metrics ?? { delivered: 0, opened: 0, clicked: 0, failed: 0 }
    });
  } catch (err) { next(err); }
}

// ── 10. Temporary Access Governance ──────────────────────────────
export async function createAccessGrant(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { roleId, permissionId, expiresAt, reason } = req.body;
    const adminUserId = req.admin?.id;
    if (!adminUserId) {
      next(makeHttpError(401, 'Authenticated administrator required.'));
      return;
    }
    const grantRepo = AppDataSource.getRepository(TemporaryAccessGrant);

    const grant = grantRepo.create({
      adminUserId,
      roleId: roleId ?? null,
      permissionId: permissionId ?? null,
      expiresAt: new Date(expiresAt),
      reason,
      status: 'pending'
    });
    await grantRepo.save(grant);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'TemporaryAccessGrant', grant.id, grant, req);
    res.status(201).json({ success: true, status: 201, data: grant });
  } catch (err) { next(err); }
}

export async function patchAccessGrant(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const grantRepo = AppDataSource.getRepository(TemporaryAccessGrant);

    const grant = await grantRepo.findOne({ where: { id } });
    if (!grant) {
      next(makeHttpError(404, 'Access grant request not found.'));
      return;
    }

    grant.status = status;
    grant.approvedByAdminId = req.admin?.id || null;
    await grantRepo.save(grant);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'TemporaryAccessGrant', id, { status }, req);
    res.json({ success: true,
      status: 200, data: grant });
  } catch (err) { next(err); }
}

export async function listAccessGrants(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const grantRepo = AppDataSource.getRepository(TemporaryAccessGrant);

    const [items, total] = await grantRepo.findAndCount({
      relations: ['adminUser', 'role', 'permission'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 200,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

// ── 11. Data Explorer ─────────────────────────────────────────────
const explorerEntities = ['User', 'TravelSession', 'Alert', 'Incident', 'SupportTicket', 'AuditLog'] as const;
type ExplorerEntityName = typeof explorerEntities[number];

const explorerColumns: Record<ExplorerEntityName, readonly string[]> = {
  User: ['id', 'name', 'email', 'phone', 'phoneVerified', 'emailVerified', 'isSuspended', 'lastActiveAt', 'createdAt', 'updatedAt'],
  TravelSession: ['id', 'userId', 'status', 'startedAt', 'endedAt', 'expectedEndAt', 'lastPingAt', 'escalationLevel', 'transportMode', 'createdAt', 'updatedAt'],
  Alert: ['id', 'userId', 'sessionId', 'alertType', 'severity', 'severityScore', 'status', 'resolvedAt', 'createdAt'],
  Incident: ['id', 'severity', 'status', 'title', 'description', 'createdAt', 'updatedAt'],
  SupportTicket: ['id', 'userId', 'subject', 'description', 'status', 'priority', 'assignedToAdminId', 'createdAt', 'updatedAt'],
  AuditLog: ['id', 'adminId', 'action', 'actionTarget', 'actionTargetId', 'ipAddress', 'createdAt'],
};

const explorerTemplates = [
  { name: 'Suspended citizens', table: 'User', filterField: 'isSuspended', filterOperator: 'equals', filterValue: true, columns: ['id', 'name', 'email', 'createdAt'] },
  { name: 'Critical incidents', table: 'Incident', filterField: 'severity', filterOperator: 'equals', filterValue: 'P1', columns: ['id', 'title', 'status', 'createdAt'] },
  { name: 'Open support tickets', table: 'SupportTicket', filterField: 'status', filterOperator: 'equals', filterValue: 'open', columns: ['id', 'subject', 'priority', 'status'] },
  { name: 'Active alerts', table: 'Alert', filterField: 'status', filterOperator: 'equals', filterValue: 'active', columns: ['id', 'userId', 'sessionId', 'createdAt'] },
];

export async function getExplorerMetadata(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const entities = explorerEntities.map((name) => ({
      name,
      label: name.replace(/([a-z])([A-Z])/g, '$1 $2'),
      columns: explorerColumns[name].filter((propertyName) =>
        AppDataSource.getMetadata(name).columns.some((column) => column.propertyName === propertyName)
      ),
    }));

    res.json({
      success: true,
      status: 200,
      data: {
        entities,
        operators: [
          { value: 'equals', label: 'Equals' },
          { value: 'contains', label: 'Contains' },
        ],
        limits: [5, 10, 25, 50],
        templates: explorerTemplates,
      },
    });
  } catch (err) { next(err); }
}

export async function getAdminUiMetadata(_req: any, res: Response): Promise<void> {
  res.json({
    success: true,
    status: 200,
    data: {
      fraudCaseStatuses: [
        { value: 'open', label: 'Open' },
        { value: 'under_investigation', label: 'Under Investigation' },
        { value: 'dismissed', label: 'Dismissed' },
        { value: 'resolved', label: 'Resolved / Suspended User' },
      ],
      incidentStatuses: [
        { value: 'open', label: 'Open' },
        { value: 'investigating', label: 'Investigating' },
        { value: 'mitigated', label: 'Mitigated' },
        { value: 'resolved', label: 'Resolved' },
        { value: 'closed', label: 'Closed' },
      ],
      supportTicketStatuses: [
        { value: 'open', label: 'Open' },
        { value: 'in_progress', label: 'In Progress' },
        { value: 'resolved', label: 'Resolved' },
        { value: 'closed', label: 'Closed' },
      ],
      accessGrantDurations: [
        { value: 1, label: '1 Hour' },
        { value: 4, label: '4 Hours' },
        { value: 8, label: '8 Hours' },
        { value: 24, label: '24 Hours (1 Day)' },
      ],
      userStandingFilters: [
        { value: 'all', label: 'All Citizens' },
        { value: 'true', label: 'Suspended Only' },
        { value: 'false', label: 'Active Only' },
      ],
      webhookMethods: [
        { value: 'POST', label: 'POST' },
        { value: 'GET', label: 'GET' },
        { value: 'PUT', label: 'PUT' },
        { value: 'PATCH', label: 'PATCH' },
      ],
      automation: {
        triggers: [
          { value: 'ANOMALY_TRIGGERED', label: 'Anomaly Detected' },
          { value: 'SOS_TRIGGERED', label: 'SOS Event Triggered' },
          { value: 'ACCESS_FAILED', label: 'Failed Security Attempt' },
        ],
        conditionFields: [
          { value: 'severity', label: 'severity' },
          { value: 'status', label: 'status' },
          { value: 'category', label: 'category' },
        ],
        actions: [
          { value: 'CREATE_INCIDENT', label: 'Create High-Priority Incident' },
          { value: 'NOTIFY_SMS', label: 'Dispatch SMS Alert' },
          { value: 'AUTO_SUSPEND', label: 'Auto-Suspend Offending Account' },
        ],
      },
    },
  });
}

export async function executeExplorerQuery(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { entity, columns, limit = 50, filters } = req.body;

    if (!explorerEntities.includes(entity)) {
      next(makeHttpError(400, 'Unauthorized explorer query entity specified.'));
      return;
    }

    // Dynamic builder safety checks
    const repo = AppDataSource.getRepository(entity);
    const queryBuilder = repo.createQueryBuilder('e');
    const schemaFields = new Set(repo.metadata.columns.map((column) => column.propertyName));
    const validFields = new Set(
      explorerColumns[entity as ExplorerEntityName].filter((field) => schemaFields.has(field))
    );
    const selectedFields: string[] = columns?.length ? columns : [...validFields];

    if (selectedFields.some((field) => !validFields.has(field))) {
      next(makeHttpError(400, 'Unauthorized explorer projection field specified.'));
      return;
    }
    queryBuilder.select(selectedFields.map((field) => `e.${field}`));

    // Parse filters
    if (filters && Array.isArray(filters)) {
      filters.forEach((f: any, idx: number) => {
        if (!validFields.has(f.field)) {
          throw makeHttpError(400, 'Unauthorized explorer filter field specified.');
        }
        const parameterName = `param_${idx}`;
        if (f.operator === 'equals') {
          queryBuilder.andWhere(`e.${f.field} = :${parameterName}`, { [parameterName]: f.value });
        } else if (f.operator === 'contains') {
          queryBuilder.andWhere(`e.${f.field} LIKE :${parameterName}`, { [parameterName]: `%${f.value}%` });
        }
      });
    }

    queryBuilder.take(Math.min(limit, 200));
    const results = await queryBuilder.getMany();

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'DataExplorer', null, { entity, filters }, req);
    res.json({ success: true,
      status: 201, data: results });
  } catch (err) { next(err); }
}

// ── 12. Workflow Automation APIs ─────────────────────────────────
export async function createAutomationRule(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, triggerType, conditions, actions } = req.body;
    const ruleRepo = AppDataSource.getRepository(AutomationRule);

    const rule = ruleRepo.create({
      name,
      triggerType,
      conditions,
      actions,
      isActive: true
    });
    await ruleRepo.save(rule);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'AutomationRule', rule.id, rule, req);
    res.status(201).json({ success: true, status: 201, data: rule });
  } catch (err) { next(err); }
}

export async function listAutomationRules(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = parsePagination(req);
    const ruleRepo = AppDataSource.getRepository(AutomationRule);

    const [items, total] = await ruleRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });

    res.json({
      success: true,
      status: 200,
      data: items,
      meta: { total, page, limit }
    });
  } catch (err) { next(err); }
}

export async function patchAutomationRule(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { isActive, name, conditions, actions } = req.body;
    const ruleRepo = AppDataSource.getRepository(AutomationRule);

    const rule = await ruleRepo.findOne({ where: { id } });
    if (!rule) {
      next(makeHttpError(404, 'Automation rule not found.'));
      return;
    }

    if (isActive !== undefined) rule.isActive = isActive;
    if (name !== undefined) rule.name = name;
    if (conditions !== undefined) rule.conditions = conditions;
    if (actions !== undefined) rule.actions = actions;

    await ruleRepo.save(rule);
    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'AutomationRule', id, req.body, req);

    res.json({ success: true,
      status: 200, data: rule });
  } catch (err) { next(err); }
}

// ── 13. Security Operations Center APIs ──────────────────────────
export async function getSecurityEvents(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const events = await auditRepo.find({
      order: { createdAt: 'DESC' },
      take: 20
    });

    const mappedEvents = events.map(e => {
      let severity = 'low';
      let eventType = e.action.split('.').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      let description = `Administrative action ${e.action} registered.`;

      if (e.action.includes('delete') || e.action.includes('suspend') || e.action.includes('escalate')) {
        severity = 'high';
      }

      if (e.action === 'user.suspend') {
        description = `Citizen account suspended by Admin`;
      } else if (e.action === 'user.unsuspend') {
        description = `Citizen account unsuspended`;
      } else if (e.action === 'user.delete') {
        severity = 'critical';
        description = `Citizen profile soft-deleted from active index`;
      } else if (e.action === 'alert.resolve') {
        description = `Distress alert resolved and marked safe`;
      } else if (e.action === 'alert.escalate') {
        severity = 'critical';
        description = `Distress alert escalated to emergency services`;
      } else if (e.action === 'system.setting_change') {
        description = `System configurations updated: ${e.actionTarget || 'Unknown Resource'}`;
      }

      return {
        id: e.id,
        severity,
        timestamp: e.createdAt,
        eventType,
        description,
        ipAddress: e.ipAddress ?? null,
        userAgent: e.userAgent || 'System/Cron'
      };
    });

    res.json({ success: true,
      status: 200, data: mappedEvents });
  } catch (err) { next(err); }
}

export async function getSecurityThreats(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const fraudRepo = AppDataSource.getRepository(FraudCase);
    const threats = await fraudRepo.find({
      where: { status: In(['open', 'under_investigation']) },
      relations: ['user'],
      take: 20
    });

    res.json({
      success: true,
      status: 200,
      data: threats.map(t => ({
        id: t.id,
        ipAddress: typeof t.evidence?.ip === 'string' ? t.evidence.ip : null,
        country: typeof t.evidence?.location === 'string' ? t.evidence.location : null,
        reason: t.reason === 'impossible_travel' ? 'Impossible Travel' : t.reason === 'suspicious_login' ? 'Suspicious Login' : t.reason,
        attemptCount: typeof t.evidence?.attempts === 'number' ? t.evidence.attempts : null,
        status: t.status,
        detectedAt: t.createdAt,
        evidence: t.evidence,
        userEmail: t.user?.email,
      }))
    });
  } catch (err) { next(err); }
}

// ── 14. AI Copilot NLP Evaluation Engine ──────────────────────────
export async function queryAiCopilot(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { query } = req.body;
    if (!query || typeof query !== 'string') {
      next(makeHttpError(400, 'NLP query string required.'));
      return;
    }

    const phrase = query.toLowerCase();

    // 1. Unresolved Tickets
    if (phrase.includes('ticket')) {
      const tickets = await AppDataSource.getRepository(SupportTicket).find({
        where: { status: In(['open', 'in_progress']) },
        relations: ['user'],
        take: 5
      });
      res.json({
        success: true,
      status: 200,
        data: {
          answer: `Found ${tickets.length} unresolved support tickets:`,
          list: tickets.map(t => `[${t.priority.toUpperCase()}] ${t.subject} (assigned to: ${t.assignedToAdminId || 'Unassigned'})`)
        }
      });
      return;
    }

    // 2. High-Risk Users
    if (phrase.includes('risk')) {
      const users = await AppDataSource.getRepository(User).find({ relations: ['alerts'] });
      const scored = users.map(u => {
        let score = 0;
        score += (u.alerts || []).filter(a => a.severity === 'critical').length * 20;
        if (u.isSuspended) score += 30;
        return { name: u.name, score };
      }).sort((a, b) => b.score - a.score).filter(u => u.score > 0).slice(0, 5);

      res.json({
        success: true,
      status: 200,
        data: {
          answer: `Identified top high-risk users based on safety telemetry:`,
          list: scored.map(u => `${u.name} (Risk Score: ${u.score}/100)`)
        }
      });
      return;
    }

    // 3. Incidents Summary
    if (phrase.includes('incident')) {
      const incidents = await AppDataSource.getRepository(Incident).find({
        where: { status: 'open' },
        take: 5
      });
      res.json({
        success: true,
      status: 200,
        data: {
          answer: `Active P1/P2/P3 critical incidents summary:`,
          list: incidents.map(i => `[${i.severity}] ${i.title} - Status: ${i.status}`)
        }
      });
      return;
    }

    // 4. Anomaly metrics
    if (phrase.includes('anomaly') || phrase.includes('anomalies')) {
      const anomalies = await AppDataSource.getRepository(Alert).find({
        where: { status: In(['pending', 'escalating']) },
        take: 5
      });
      res.json({
        success: true,
      status: 200,
        data: {
          answer: `Currently active untriaged anomalies:`,
          list: anomalies.map(a => `[${a.severity.toUpperCase()}] ${a.alertType} - Session: ${a.sessionId}`)
        }
      });
      return;
    }

    // Fallback response
    res.json({
      success: true,
      status: 200,
      data: {
        answer: `I analyzed the database and could not find any active items matching "${query}". Please ask about "unresolved support tickets", "high risk users", "active incidents" or "active anomalies".`,
        list: []
      }
    });
  } catch (err) { next(err); }
}
