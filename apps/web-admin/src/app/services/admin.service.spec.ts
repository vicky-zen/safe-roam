import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AdminService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('hasPermission handles explicit permissions and documents empty-array fallback bug', () => {
    expect(service.hasPermission('incidents:read')).toBe(false);

    // Explicit non-empty permissions array
    service.login({ email: 'a@b.com', password: 'pw' }).subscribe();
    http.expectOne('/api/admin/login').flush({
      success: true,
      data: { admin: { id: 'a1', email: 'a@b.com', name: 'Mod', role: 'moderator', permissions: ['zones:read'] } },
    });
    expect(service.hasPermission('zones:read')).toBe(true);
    expect(service.hasPermission('incidents:write')).toBe(false);

    // Documents HIGH BUG: super_admin/admin with explicit empty permissions: [] still gets ALL permissions!
    service.login({ email: 'sa@b.com', password: 'pw' }).subscribe();
    http.expectOne('/api/admin/login').flush({
      success: true,
      data: { admin: { id: 'sa1', email: 'sa@b.com', name: 'SA', role: 'super_admin', permissions: [] } },
    });
    expect(service.hasPermission('anything:dangerous')).toBe(true);
  });

  it('restoreSession caches result on success and clears session on 401', () => {
    let ok = false;
    service.restoreSession().subscribe((r) => (ok = r));
    http.expectOne('/api/admin/session').flush({
      data: { admin: { id: 'a1', email: 'a@b.com', name: 'Admin', role: 'admin', permissions: ['users:read'] } },
    });
    expect(ok).toBe(true);
    expect(service.isAuthenticated()).toBe(true);
    expect(service.sessionChecked()).toBe(true);

    // Cached second call does not trigger HTTP
    let cachedOk = false;
    service.restoreSession().subscribe((r) => (cachedOk = r));
    expect(cachedOk).toBe(true);

    // Logout clears session even when server errors
    service.logout();
    http.expectOne('/api/admin/logout').flush({}, { status: 500, statusText: 'Err' });
    expect(service.isAuthenticated()).toBe(false);
    expect(service.admin()).toBeNull();
  });

  it('restoreSession clears session when /api/admin/session returns 401', () => {
    let ok = true;
    service.restoreSession().subscribe((r) => (ok = r));
    http.expectOne('/api/admin/session').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(ok).toBe(false);
    expect(service.isAuthenticated()).toBe(false);
    expect(service.sessionChecked()).toBe(true);
  });

  it('maps getJourneys response fields including durationMinutes fallback', () => {
    let mapped: any;
    service.getJourneys({ limit: 10, cursor: 'cur-1' }).subscribe((r) => (mapped = r));
    const req = http.expectOne((r) => r.url === '/api/admin/journeys');
    expect(req.request.params.get('limit')).toBe('10');
    expect(req.request.params.get('cursor')).toBe('cur-1');
    req.flush({
      success: true,
      data: [
        {
          sessionId: 'sess-1',
          userId: 'u1',
          status: 'completed',
          startedAt: '2026-12-25T10:00:00.000Z',
          expectedEndAt: '2026-12-25T10:45:00.000Z',
          lastPingAt: '2026-12-25T10:40:00.000Z',
        },
      ],
    });
    expect(mapped.data[0].id).toBe('sess-1');
    expect(mapped.data[0].durationMinutes).toBe(45);
    expect(mapped.data[0].endedAt).toBe('2026-12-25T10:40:00.000Z');
    expect(mapped.data[0].user.name).toBe('Identity unavailable');
  });

  it('maps getAlerts response fields and preserves legacy triggerType', () => {
    let mapped: any;
    service.getAlerts({ limit: 5 }).subscribe((r) => (mapped = r));
    http.expectOne((r) => r.url === '/api/admin/alerts').flush({
      success: true,
      data: [{ id: 'a1', userId: 'u1', sessionId: 's1', alertType: 'manual_sos', status: 'active', escalationLevel: 2 }],
    });
    expect(mapped.data[0].triggerType).toBe('manual_sos');
    expect(mapped.data[0].resolutionNote).toBeNull();
    expect(mapped.data[0].session).toEqual({
      id: 's1',
      status: 'active',
      durationMinutes: 0,
      escalationLevel: 2,
    });
  });

  it('maps getActiveEscalations deliveryStatus to normalized outcome', () => {
    let mapped: any;
    service.getActiveEscalations().subscribe((r) => (mapped = r));
    http.expectOne('/api/admin/escalations/active').flush({
      success: true,
      data: [
        { alertId: 'a1', deliveryStatus: 'delivered', channel: 'sms', createdAt: '2026-12-25T10:00:00.000Z' },
        { alertId: 'a2', deliveryStatus: 'sent', channel: 'email', createdAt: '2026-12-25T10:00:00.000Z' },
        { alertId: 'a3', deliveryStatus: 'bounced', createdAt: '2026-12-25T10:00:00.000Z' },
        { alertId: 'a4', deliveryStatus: 'queued', createdAt: '2026-12-25T10:00:00.000Z' },
      ],
    });
    expect(mapped.data.map((e: any) => e.outcome)).toEqual(['delivered', 'responded', 'failed', 'pending']);
    expect(mapped.data[0].contact.name).toBe('SMS dispatch');
    expect(mapped.data[3].contact.name).toBe('Trusted contacts');
  });

  it('issues expected requests for incidents, tickets, governance grants, roles, and ui metadata', () => {
    service.getIncidents({ limit: 20, status: 'open', severity: 'P1', responder: 'adm1' }).subscribe();
    const incReq = http.expectOne((r) => r.url === '/api/admin/incidents');
    expect(incReq.request.params.get('severity')).toBe('P1');
    expect(incReq.request.params.get('responder')).toBe('adm1');
    incReq.flush({ success: true, data: [], meta: { total: 0, limit: 20 } });

    service.patchIncident('inc1', { version: 2, status: 'resolved', rootCause: 'Network' }).subscribe();
    const pInc = http.expectOne('/api/admin/incidents/inc1');
    expect(pInc.request.method).toBe('PATCH');
    expect(pInc.request.body.version).toBe(2);
    pInc.flush({ success: true, data: {} });

    service.getSupportTickets({ limit: 15, status: 'open', priority: 'urgent', assignedTo: 'adm2' }).subscribe();
    const tReq = http.expectOne((r) => r.url === '/api/admin/support/tickets');
    expect(tReq.request.params.get('priority')).toBe('urgent');
    tReq.flush({ success: true, data: [], meta: { total: 0, limit: 15 } });

    service.getAccessGrants({ status: 'pending', targetRole: 'safety_operator' }).subscribe();
    const gReq = http.expectOne((r) => r.url === '/api/admin/governance/grants');
    expect(gReq.request.params.get('targetRole')).toBe('safety_operator');
    gReq.flush({ success: true, data: [], meta: { total: 0, limit: 25 } });

    service.createAccessGrant({ targetRole: 'auditor', durationHours: 4, reason: 'Audit review', totpCode: '123456' }).subscribe();
    const cgReq = http.expectOne('/api/admin/governance/grants');
    expect(cgReq.request.method).toBe('POST');
    cgReq.flush({ success: true, data: {} });

    service.patchAccessGrant('g1', { version: 1, status: 'approved', totpCode: '654321' }).subscribe();
    const pgReq = http.expectOne('/api/admin/governance/grants/g1');
    expect(pgReq.request.method).toBe('PATCH');
    pgReq.flush({ success: true, data: {} });

    service.getRoles().subscribe();
    http.expectOne('/api/admin/roles').flush({ success: true, data: [] });

    service.getUiMetadata().subscribe();
    http.expectOne('/api/admin/ui/metadata').flush({ success: true, data: {} });

    service.exportUsers().subscribe();
    const expReq = http.expectOne('/api/admin/users/export');
    expect(expReq.request.responseType).toBe('text');
    expReq.flush('id,name\n');
  });
});
