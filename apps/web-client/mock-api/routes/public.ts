import type { IncomingMessage, ServerResponse } from 'node:http';
import { alerts, sessions, usersById } from '../store.ts';
import { readJsonBody, sendJson } from '../http.ts';

export async function handlePublicRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string
): Promise<boolean> {
  // ── Public tracking & trusted-contact response links ────────
  const trackMatch = pathname.match(/^\/sessions\/track\/([^/]+)$/);
  if (method === 'GET' && trackMatch) {
    const token = decodeURIComponent(trackMatch[1]!);
    const session = [...sessions.values()].find((s) => s.shareToken === token && s.status === 'active');
    if (!session) {
      sendJson(res, 404, { success: false, message: 'This journey tracking link has expired or is invalid.' });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        sessionId: session.sessionId,
        userName: session.userName,
        status: session.status,
        lastLat: session.lastLat,
        lastLng: session.lastLng,
        lastPingAt: session.lastPingAt,
        destAddress: session.destAddress,
        hasAlert: session.hasAlert,
      },
    });
    return true;
  }

  const emergencyMatch = pathname.match(/^\/alerts\/emergency\/([^/]+)$/);
  if (method === 'GET' && emergencyMatch) {
    const token = decodeURIComponent(emergencyMatch[1]!);
    const alert = alerts.find((a) => a.responseToken === token);
    if (!alert) {
      sendJson(res, 404, { success: false, message: 'Emergency response link not found.' });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        alertId: alert.id,
        userName: alert.userName,
        alertType: alert.alertType,
        severity: alert.severity,
        triggeredAt: alert.createdAt,
        lastLat: alert.lastLat,
        lastLng: alert.lastLng,
        sessionId: alert.sessionId,
      },
    });
    return true;
  }

  const emergencyAckMatch = pathname.match(/^\/alerts\/emergency\/([^/]+)\/acknowledge$/);
  if (method === 'POST' && emergencyAckMatch) {
    const token = decodeURIComponent(emergencyAckMatch[1]!);
    const body = await readJsonBody(req);
    const outcome = body.outcome;
    if (outcome !== 'acknowledged' && outcome !== 'called_emergency') {
      sendJson(res, 400, { success: false, message: 'outcome is required and must be "acknowledged" or "called_emergency".' });
      return true;
    }
    const alert = alerts.find((a) => a.responseToken === token);
    if (!alert) {
      sendJson(res, 404, { success: false, message: 'Emergency response link not found.' });
      return true;
    }
    if (alert.status === 'resolved') {
      sendJson(res, 409, { success: false, message: 'Alert has already been resolved.' });
      return true;
    }
    alert.status = outcome === 'called_emergency' ? 'manual_handoff_requested' : 'acknowledged';
    sendJson(res, 200, { success: true, data: { acknowledged: true, outcome, status: alert.status } });
    return true;
  }

  return false;
}
