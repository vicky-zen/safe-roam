import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  adminAccessGrants,
  adminAuditLogs,
  adminAutomations,
  adminFeatureFlags,
  adminFraudCases,
  adminIncidents,
  adminsByEmail,
  adminSessions,
  adminSupportTickets,
  adminSuspendedUsers,
  adminWebhooks,
  alerts,
  checkins,
  contacts,
  evidenceEntries,
  hashPassword,
  sessions,
  usersById,
  zones,
} from '../store.ts';
import {
  getAuthenticatedAdmin,
  getLockoutRetryAfter,
  loginFailureTracker,
  parseCookies,
  readJsonBody,
  recordAdminAudit,
  recordFailedLoginAttempt,
  sendJson,
  setAdminSessionCookie,
  timingSafeVerifyPassword,
} from '../http.ts';
import type { StoredAlert, StoredSession, StoredUser, StoredZone } from '../types.ts';

function toAdminUserDto(u: StoredUser) {
  const suspension = adminSuspendedUsers.get(u.id);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    isSuspended: suspension?.isSuspended ?? false,
    suspensionReason: suspension?.suspensionReason ?? null,
    createdAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function toAdminSessionDto(s: StoredSession) {
  const owner = usersById.get(s.userId);
  return {
    id: s.id,
    userId: s.userId,
    status: s.hasAlert ? 'sos' : s.status,
    startedAt: s.startedAt,
    endedAt: s.status === 'completed' ? s.lastPingAt : null,
    durationMinutes: 45,
    escalationLevel: s.hasAlert ? 2 : 0,
    lastLat: s.lastLat,
    lastLng: s.lastLng,
    destAddress: s.destAddress,
    user: owner ? toAdminUserDto(owner) : undefined,
  };
}

function toAdminAlertDto(a: StoredAlert) {
  const owner = usersById.get(a.userId);
  return {
    id: a.id,
    userId: a.userId,
    sessionId: a.sessionId,
    status: a.status,
    alertType: a.alertType,
    severity: a.severity,
    severityScore: a.severity === 'critical' ? 96 : a.severity === 'high' ? 82 : 54,
    resolvedAt: a.status === 'resolved' ? new Date().toISOString() : null,
    resolutionNote: null,
    createdAt: a.createdAt,
    lastLat: a.lastLat,
    lastLng: a.lastLng,
    user: owner ? toAdminUserDto(owner) : undefined,
  };
}

function toAdminZoneDto(z: StoredZone) {
  return {
    ...z,
    reportedById: [...usersById.keys()][0] ?? null,
    isActive: z.verificationStatus !== 'rejected',
  };
}

export async function handleAdminApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string,
  parsedUrl: URL
): Promise<void> {
  if (method === 'POST' && pathname === '/admin/login') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const lockoutKey = `admin:${email}`;
    const retryAfter = getLockoutRetryAfter(lockoutKey);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, {
        success: false,
        status: 429,
        message: 'Too many failed operator login attempts. Account temporarily locked.',
      });
      return;
    }

    const admin = adminsByEmail.get(email);
    if (!admin || !timingSafeVerifyPassword(password, admin.passwordSalt, admin.passwordHash)) {
      if (!admin) hashPassword(password, '0000000000000000');
      recordFailedLoginAttempt(lockoutKey);
      sendJson(res, 401, { success: false, status: 401, message: 'Invalid administrative credentials.' });
      return;
    }

    loginFailureTracker.delete(lockoutKey);
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, admin.id);
    setAdminSessionCookie(req, res, token);
    recordAdminAudit(admin, 'admin.login', 'admin_session', admin.id);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/forgot-password') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      message: 'If that operator email is registered, recovery instructions have been dispatched.',
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/logout') {
    const cookies = parseCookies(req);
    if (cookies['sr_admin_session']) adminSessions.delete(cookies['sr_admin_session']);
    setAdminSessionCookie(req, res, null);
    sendJson(res, 200, { success: true, status: 200, data: { ok: true } });
    return;
  }

  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    sendJson(res, 401, { success: false, status: 401, message: 'Administrator authentication required.' });
    return;
  }

  if (method === 'GET' && pathname === '/admin/session') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/health') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { status: 'healthy', database: 'connected', timestamp: new Date().toISOString() },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard') {
    const allUsers = [...usersById.values()];
    const trendDays = Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(Date.now() - (6 - idx) * 86_400_000);
      return { date: d.toISOString().slice(0, 10), count: 14 + idx * 4 };
    });
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        totalUsers: allUsers.length,
        activeUsers: allUsers.length,
        newUsersToday: 1,
        growthRate: 18.4,
        loginTrends: trendDays,
        deviceCounts: allUsers.length * 2,
        apiUsage: { requestsTotal: 1428, errorRatePct: 0.14 },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/stats') {
    const allSessions = [...sessions.values()];
    const activeSessions = allSessions.filter((s) => s.status === 'active').length;
    const activeSos = alerts.filter((a) => a.status !== 'resolved').length;
    const pendingZones = zones.filter((z) => z.verificationStatus === 'pending').length;
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        activeSessions,
        activeSos,
        pendingZones,
        totalUsers: usersById.size,
        activeAnomalies: activeSos,
        criticalAlerts: alerts.filter((a) => a.severity === 'critical' && a.status !== 'resolved').length,
        openIncidents: adminIncidents.filter((i) => i.status !== 'resolved').length,
        tripsToday: allSessions.length,
        highRiskAreaCount: zones.length,
        activeJobs: 2,
        queueHealth: 'healthy',
        queueCounts: { waiting: 0, active: 2, completed: 148, failed: 0 },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/recent-alerts') {
    sendJson(res, 200, { success: true, status: 200, data: alerts.slice(0, 10).map(toAdminAlertDto) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/pending-moderation') {
    const pending = zones.filter((z) => z.verificationStatus === 'pending').map(toAdminZoneDto);
    sendJson(res, 200, { success: true, status: 200, data: pending.length ? pending : zones.slice(0, 5).map(toAdminZoneDto) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/analytics') {
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10));
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        signups: days.map((date, i) => ({ date, count: 6 + i * 2 })),
        journeys: days.map((date, i) => ({ date, count: 18 + i * 5 })),
        alerts: days.map((date, i) => ({ date, count: i % 3 === 0 ? 3 : 1 })),
        zones: days.map((date, i) => ({ date, count: 2 + (i % 4) })),
        alertBreakdown: [
          { type: 'prolonged_stop', count: 5 },
          { type: 'off_route', count: 3 },
          { type: 'manual_sos', count: Math.max(1, alerts.length) },
        ],
        zoneBreakdown: [
          { category: 'poor_lighting', count: 4 },
          { category: 'isolated_area', count: 3 },
          { category: 'harassment', count: 2 },
        ],
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/ui/metadata') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        fraudCaseStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'resolved', label: 'Resolved' },
        ],
        incidentStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'mitigated', label: 'Mitigated' },
          { value: 'resolved', label: 'Resolved' },
        ],
        supportTicketStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'in_progress', label: 'In Progress' },
          { value: 'closed', label: 'Closed' },
        ],
        accessGrantDurations: [
          { value: 60, label: '1 hour' },
          { value: 240, label: '4 hours' },
          { value: 1440, label: '24 hours' },
        ],
        userStandingFilters: [
          { value: '', label: 'All citizens' },
          { value: 'false', label: 'Active' },
          { value: 'true', label: 'Suspended' },
        ],
        webhookMethods: [
          { value: 'POST', label: 'POST' },
          { value: 'PUT', label: 'PUT' },
        ],
        automation: {
          triggers: [
            { value: 'checkin.missed', label: 'Missed Check-In' },
            { value: 'anomaly.created', label: 'Anomaly Created' },
            { value: 'identity.duress_detected', label: 'Covert Duress Login' },
          ],
          conditionFields: [
            { value: 'severity', label: 'Severity' },
            { value: 'escalationLevel', label: 'Escalation Level' },
          ],
          actions: [
            { value: 'notify_primary_contacts', label: 'Notify Primary Contacts' },
            { value: 'open_p1_incident', label: 'Open P1 Incident' },
          ],
        },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/users') {
    const search = (parsedUrl.searchParams.get('search') ?? '').trim().toLowerCase();
    const suspended = parsedUrl.searchParams.get('suspended');
    let list = [...usersById.values()].map(toAdminUserDto);
    if (search) {
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.phone.toLowerCase().includes(search)
      );
    }
    if (suspended === 'true') list = list.filter((u) => u.isSuspended);
    if (suspended === 'false') list = list.filter((u) => !u.isSuspended);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/users/export') {
    sendJson(res, 200, { success: true, status: 200, data: [...usersById.values()].map(toAdminUserDto) });
    return;
  }

  const userDetailMatch = pathname.match(/^\/admin\/users\/([^/]+)(?:\/([^/]+))?$/);
  if (userDetailMatch) {
    const targetId = decodeURIComponent(userDetailMatch[1]!);
    const sub = userDetailMatch[2];
    const target = usersById.get(targetId);
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Citizen record not found.' });
      return;
    }
    if (!sub && method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: toAdminUserDto(target) });
      return;
    }
    if (sub === 'journeys' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: [...sessions.values()].filter((s) => s.userId === target.id).map(toAdminSessionDto),
      });
      return;
    }
    if (sub === 'alerts' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: alerts.filter((a) => a.userId === target.id).map(toAdminAlertDto),
      });
      return;
    }
    if (sub === 'contacts' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: contacts.filter((c) => c.userId === target.id),
      });
      return;
    }
    if (sub === 'zone-reports' && method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: zones.map(toAdminZoneDto) });
      return;
    }
    if (sub === 'evidence' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: evidenceEntries.filter((e) => e.userId === target.id),
      });
      return;
    }
    if (sub === 'intelligence' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: {
          user: toAdminUserDto(target),
          riskScore: 18,
          riskLevel: 'low',
          journeysCount: [...sessions.values()].filter((s) => s.userId === target.id).length,
          alertsCount: alerts.filter((a) => a.userId === target.id).length,
          timeline: adminAuditLogs.slice(0, 5),
        },
      });
      return;
    }
    if (sub === 'suspend' && method === 'PUT') {
      const body = await readJsonBody(req);
      const suspend = Boolean(body.suspend);
      adminSuspendedUsers.set(target.id, {
        isSuspended: suspend,
        suspensionReason: typeof body.reason === 'string' ? body.reason : null,
      });
      recordAdminAudit(admin, suspend ? 'user.suspended' : 'user.reinstated', 'user', target.id);
      sendJson(res, 200, { success: true, status: 200, data: toAdminUserDto(target) });
      return;
    }
  }

  if (method === 'GET' && pathname === '/admin/journeys') {
    const list = [...sessions.values()].map(toAdminSessionDto);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  const journeyEndMatch = pathname.match(/^\/admin\/journeys\/([^/]+)\/end$/);
  if (method === 'POST' && journeyEndMatch) {
    const target = sessions.get(decodeURIComponent(journeyEndMatch[1]!));
    if (target) {
      target.status = 'completed';
      recordAdminAudit(admin, 'journey.force_ended', 'journey', target.id);
    }
    sendJson(res, 200, { success: true, status: 200, data: target ? toAdminSessionDto(target) : null });
    return;
  }

  if (method === 'GET' && pathname === '/admin/alerts') {
    const list = alerts.map(toAdminAlertDto);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  const adminAlertResolveMatch = pathname.match(/^\/admin\/alerts\/([^/]+)\/resolve$/);
  if (method === 'PUT' && adminAlertResolveMatch) {
    const target = alerts.find((a) => a.id === decodeURIComponent(adminAlertResolveMatch[1]!));
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Alert not found.' });
      return;
    }
    target.status = 'resolved';
    target.isRead = true;
    recordAdminAudit(admin, 'alert.resolved', 'alert', target.id);
    sendJson(res, 200, { success: true, status: 200, data: toAdminAlertDto(target) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/zones') {
    sendJson(res, 200, { success: true, status: 200, data: zones.map(toAdminZoneDto) });
    return;
  }

  const adminZoneVerifyMatch = pathname.match(/^\/admin\/zones\/([^/]+)\/verify$/);
  if (method === 'PUT' && adminZoneVerifyMatch) {
    const body = await readJsonBody(req);
    const target = zones.find((z) => z.id === decodeURIComponent(adminZoneVerifyMatch[1]!));
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Zone not found.' });
      return;
    }
    target.verificationStatus = body.status === 'rejected' ? 'rejected' : 'verified';
    recordAdminAudit(admin, `zone.${target.verificationStatus}`, 'unsafe_zone', target.id);
    sendJson(res, 200, { success: true, status: 200, data: toAdminZoneDto(target) });
    return;
  }

  const adminZoneDeleteMatch = pathname.match(/^\/admin\/zones\/([^/]+)$/);
  if (method === 'DELETE' && adminZoneDeleteMatch) {
    const idx = zones.findIndex((z) => z.id === decodeURIComponent(adminZoneDeleteMatch[1]!));
    if (idx !== -1) {
      const [removed] = zones.splice(idx, 1);
      recordAdminAudit(admin, 'zone.deleted', 'unsafe_zone', removed?.id ?? null);
    }
    sendJson(res, 200, { success: true, status: 200, data: { deleted: true } });
    return;
  }

  if (method === 'GET' && pathname === '/admin/escalations/active') {
    const active = alerts
      .filter((a) => a.status !== 'resolved')
      .map((a) => ({
        id: `esc-${a.id}`,
        sessionId: a.sessionId ?? '',
        alertId: a.id,
        attemptedAt: a.createdAt,
        outcome: 'delivered',
        alert: toAdminAlertDto(a),
        contact: contacts.find((c) => c.userId === a.userId) ?? null,
      }));
    sendJson(res, 200, { success: true, status: 200, data: active });
    return;
  }

  if (method === 'POST' && /^\/admin\/escalations\/[^/]+\/(escalate|resolve)$/.test(pathname)) {
    recordAdminAudit(admin, 'escalation.updated', 'escalation', pathname);
    sendJson(res, 200, { success: true, status: 200, data: { updated: true } });
    return;
  }

  if (method === 'GET' && (pathname === '/admin/audit-logs' || pathname === '/admin/audit')) {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: adminAuditLogs,
      meta: { total: adminAuditLogs.length, page: 1, limit: 50, pages: 1 },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/roles') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: [
        { id: 'role-super-admin', name: 'super_admin', description: 'Full operations, security, and governance access.' },
        { id: 'role-triage', name: 'triage_operator', description: 'Live distress alert triage and trusted contact handoff.' },
        { id: 'role-moderator', name: 'zone_moderator', description: 'Community unsafe zone review and verification.' },
      ],
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/operations/live') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        activeJourneys: [...sessions.values()].filter((s) => s.status === 'active').map(toAdminSessionDto),
        activeAlerts: alerts.filter((a) => a.status !== 'resolved').map(toAdminAlertDto),
        zones: zones.map(toAdminZoneDto),
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/risk/dashboard') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { highRiskUsers: 0, openFraudCases: adminFraudCases.length, impossibleTravelCount: 0, threatIndex: 12 },
    });
    return;
  }

  if (method === 'GET' && (pathname === '/admin/risk/entities' || pathname === '/admin/risk/high-risk-users')) {
    sendJson(res, 200, { success: true, status: 200, data: [] });
    return;
  }

  if (pathname === '/admin/fraud/cases') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminFraudCases, meta: { total: adminFraudCases.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, status: 'open', createdAt: new Date().toISOString() };
      adminFraudCases.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/support/tickets') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminSupportTickets, meta: { total: adminSupportTickets.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, status: 'open', createdAt: new Date().toISOString() };
      adminSupportTickets.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/incidents') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminIncidents, meta: { total: adminIncidents.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: `INC-2026-0${adminIncidents.length + 15}`, ...body, status: 'open', createdAt: new Date().toISOString() };
      adminIncidents.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/feature-flags') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminFeatureFlags, meta: { total: adminFeatureFlags.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const created = {
        id: crypto.randomUUID(),
        key: String(body.key ?? 'custom_flag'),
        name: String(body.name ?? body.key ?? 'Feature Flag'),
        description: String(body.description ?? ''),
        enabled: Boolean(body.enabled),
        rolloutPercentage: Number(body.rolloutPercentage ?? 100),
        updatedAt: new Date().toISOString(),
      };
      adminFeatureFlags.unshift(created);
      recordAdminAudit(admin, 'feature_flag.created', 'feature_flag', created.key);
      sendJson(res, 201, { success: true, status: 201, data: created });
      return;
    }
  }

  const flagPatchMatch = pathname.match(/^\/admin\/feature-flags\/([^/]+)$/);
  if (method === 'PATCH' && flagPatchMatch) {
    const body = await readJsonBody(req);
    const flag = adminFeatureFlags.find((f) => f.id === decodeURIComponent(flagPatchMatch[1]!));
    if (flag) {
      if (typeof body.enabled === 'boolean') flag.enabled = body.enabled;
      if (typeof body.rolloutPercentage === 'number') flag.rolloutPercentage = body.rolloutPercentage;
      flag.updatedAt = new Date().toISOString();
      recordAdminAudit(admin, 'feature_flag.updated', 'feature_flag', flag.key);
    }
    sendJson(res, 200, { success: true, status: 200, data: flag ?? null });
    return;
  }

  if (pathname === '/admin/governance/grants') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminAccessGrants, meta: { total: adminAccessGrants.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const grant = { id: crypto.randomUUID(), ...body, status: 'active', createdAt: new Date().toISOString() };
      adminAccessGrants.unshift(grant);
      sendJson(res, 201, { success: true, status: 201, data: grant });
      return;
    }
  }

  if (pathname === '/admin/automations') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminAutomations, meta: { total: adminAutomations.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, enabled: true, createdAt: new Date().toISOString() };
      adminAutomations.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (method === 'GET' && pathname === '/admin/security/events') {
    sendJson(res, 200, { success: true, status: 200, data: adminAuditLogs });
    return;
  }

  if (method === 'GET' && pathname === '/admin/security/threats') {
    sendJson(res, 200, { success: true, status: 200, data: [] });
    return;
  }

  if (method === 'GET' && pathname === '/admin/reports/metadata') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { tables: ['users', 'travel_sessions', 'alerts', 'unsafe_zones', 'audit_logs'] },
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/reports/query') {
    sendJson(res, 200, { success: true, status: 200, data: { rows: [...usersById.values()].map(toAdminUserDto), rowCount: usersById.size } });
    return;
  }

  if (method === 'GET' && pathname === '/admin/webhooks/events') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: ['alert.escalated', 'anomaly.created', 'checkin.missed', 'identity.duress_detected', 'community.zone_flagged'],
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/webhooks/stats') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { total: adminWebhooks.length, active: adminWebhooks.filter((w) => w.enabled).length, deliverySuccessRate: 99.6 },
    });
    return;
  }

  if (pathname === '/admin/webhooks') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminWebhooks });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const url = String(body.url ?? '');
      if (!url.startsWith('https://')) {
        sendJson(res, 400, { success: false, status: 400, message: 'Webhook URL must use HTTPS.' });
        return;
      }
      const created = {
        id: crypto.randomUUID(),
        name: String(body.name ?? 'Custom Webhook'),
        url,
        events: Array.isArray(body.events) ? body.events.map(String) : ['alert.escalated'],
        method: String(body.method ?? 'POST'),
        enabled: true,
        isActive: true,
        signPayload: body.signPayload !== false,
        timeoutSeconds: Number(body.timeoutSeconds ?? 10),
        maxRetries: Number(body.maxRetries ?? 3),
        secretPreview: `whsec_••••••••${crypto.randomBytes(2).toString('hex')}`,
        createdAt: new Date().toISOString(),
      };
      adminWebhooks.unshift(created);
      recordAdminAudit(admin, 'webhook.created', 'webhook', created.id);
      sendJson(res, 201, { success: true, status: 201, data: created });
      return;
    }
  }

  const webhookActionMatch = pathname.match(/^\/admin\/webhooks\/([^/]+)(?:\/([^/]+))?$/);
  if (webhookActionMatch) {
    const whId = decodeURIComponent(webhookActionMatch[1]!);
    const action = webhookActionMatch[2];
    const wh = adminWebhooks.find((w) => w.id === whId);
    if (!wh) {
      sendJson(res, 404, { success: false, status: 404, message: 'Webhook not found.' });
      return;
    }
    if (!action && method === 'DELETE') {
      adminWebhooks.splice(adminWebhooks.indexOf(wh), 1);
      sendJson(res, 200, { success: true, status: 200, data: { deleted: true } });
      return;
    }
    if (action === 'toggle' || action === 'disable' || action === 'enable') {
      wh.enabled = action === 'enable' ? true : action === 'disable' ? false : !wh.enabled;
      wh.isActive = wh.enabled;
      sendJson(res, 200, { success: true, status: 200, data: wh });
      return;
    }
    if (action === 'test') {
      sendJson(res, 200, { success: true, status: 200, data: { delivered: true, statusCode: 200 } });
      return;
    }
    if (action === 'deliveries') {
      sendJson(res, 200, { success: true, status: 200, data: [], meta: { total: 0, page: 1, limit: 25 } });
      return;
    }
    sendJson(res, 200, { success: true, status: 200, data: wh });
    return;
  }

  sendJson(res, 404, { success: false, status: 404, message: `Admin endpoint not found: ${method} ${pathname}` });
}
