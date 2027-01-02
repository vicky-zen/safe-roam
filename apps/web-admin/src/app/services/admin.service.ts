import { Injectable, signal, computed } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { IS_BACKGROUND_REQUEST } from '../core/http-context';
import { Observable, catchError, map, of, tap } from 'rxjs';

export interface Admin {
  id: string;
  email: string;
  name: string;
  role: string;
  mfaEnabled?: boolean;
  permissions?: string[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  isSuspended: boolean;
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TravelSession {
  id: string;
  sessionId?: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  status: 'active' | 'completed' | 'sos' | 'expired';
  startedAt: string;
  endedAt: string | null;
  expectedEndAt?: string | null;
  durationMinutes: number;
  escalationLevel?: number;
  pingCount?: number;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted?: boolean;
  locationAccessDeniedReason?: string;
  user?: Partial<User>;
}

export interface Alert {
  id: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  sessionId: string | null;
  status:
    | 'active'
    | 'acknowledged'
    | 'pending'
    | 'escalating'
    | 'resolved'
    | 'false_positive'
    | 'manual_handoff_requested'
    | 'manual_handoff_confirmed'
    | 'emergency_services_called';
  alertType: string;
  /** One-release compatibility field for records produced by the legacy API. */
  triggerType?: string;
  severity?: 'soft' | 'medium' | 'high' | 'critical';
  severityScore?: number;
  escalationLevel?: number;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted?: boolean;
  locationAccessDeniedReason?: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  user?: Partial<User>;
  session?: Partial<TravelSession>;
}

export interface UnsafeZone {
  id: string;
  reportedById: string | null;
  lat: string;
  lng: string;
  radiusMeters: number;
  title: string | null;
  description: string | null;
  category: string;
  voteCount: number;
  isActive: boolean;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  createdAt: string;
}

export interface EscalationLog {
  id: string;
  alertId: string;
  sessionId: string | null;
  attemptedAt: string;
  outcome: 'pending' | 'delivered' | 'responded' | 'failed';
  escalationLevel?: number;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted?: boolean;
  session?: Partial<TravelSession>;
  alert?: Partial<Alert>;
  contact?: { name?: string; phone?: string };
}

export interface AdminRole {
  id: string;
  role?: string;
  name: string;
  grantable?: boolean;
  permissions?: string[];
  description?: string | null;
}

export interface ApiResponse<T> {
  success: boolean;
  status: number;
  data: T;
  message?: string;
}

export interface PaginatedApiResponse<T> extends ApiResponse<T[]> {
  meta: {
    total: number;
    page?: number;
    limit: number;
    pages?: number;
    nextCursor?: string | null;
    hasMore?: boolean;
  };
}

export interface DashboardTrendPoint {
  date: string;
  count: number | string;
}

export interface DashboardOverview {
  totalUsers: number;
  activeUsers: number;
  newUsersToday: number;
  growthRate: number;
  loginTrends: DashboardTrendPoint[];
  deviceCounts: number;
  apiUsage: { requestsTotal: number; errorRatePct: number };
}

export interface DashboardStats {
  activeSessions: number;
  activeSos: number;
  pendingZones: number;
  totalUsers: number;
  activeAnomalies: number;
  criticalAlerts: number;
  openIncidents: number;
  tripsToday: number;
  highRiskAreaCount: number;
  activeJobs: number;
  queueHealth: string;
  queueCounts: Record<string, number>;
}

export interface DashboardAnalytics {
  signups: DashboardTrendPoint[];
  journeys: DashboardTrendPoint[];
  alerts: DashboardTrendPoint[];
  zones: DashboardTrendPoint[];
  alertBreakdown: Array<{ type: string; count: number | string }>;
  zoneBreakdown: Array<{ category: string; count: number | string }>;
}

export interface AdminHealth {
  status: string;
  database: string;
  timestamp: string;
}

export interface AdminUiOption<T = string> {
  value: T;
  label: string;
}

export interface AdminGrantableRoleOption {
  value: string;
  label: string;
  requiredApprovals: number;
}

export interface AdminUiMetadata {
  incidentStatuses: AdminUiOption[];
  incidentSeverities: AdminUiOption[];
  supportTicketStatuses: AdminUiOption[];
  supportTicketPriorities: AdminUiOption[];
  userStandingFilters: AdminUiOption[];
  webhookMethods: AdminUiOption[];
  accessGrantStatuses?: AdminUiOption[];
  accessGrantDurations?: AdminUiOption<number>[];
  grantableRoles?: AdminGrantableRoleOption[];
  /** Deferred sections (not yet implemented by operations-service). */
  fraudCaseStatuses?: AdminUiOption[];
  automation?: {
    triggers: AdminUiOption[];
    conditionFields: AdminUiOption[];
    actions: AdminUiOption[];
  };
}

export interface AccessGrantPerson {
  id: string;
  name: string;
  email: string;
}

export interface AccessGrantEvent {
  id: string;
  grantId: string;
  event: string;
  actorId: string;
  actorRole: string;
  actorName?: string;
  recordedAt: string;
}

export interface AccessGrant {
  id: string;
  requesterId: string;
  targetAdminId: string;
  targetRole: string;
  role?: { id: string; name: string };
  durationHours: number;
  reason: string;
  status: 'pending' | 'pending_second_approval' | 'approved' | 'rejected' | 'revoked' | 'expired';
  requestedAt: string;
  expiresAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  secondApprovedBy: string | null;
  secondApprovedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  decisionNote: string | null;
  version: number;
  updatedAt: string;
  requiredApprovals: number;
  requester: AccessGrantPerson | null;
  targetAdmin: AccessGrantPerson | null;
  approver: AccessGrantPerson | null;
  secondApprover: AccessGrantPerson | null;
  rejector: AccessGrantPerson | null;
  revoker: AccessGrantPerson | null;
  events: AccessGrantEvent[];
  notificationStatus?: string;
  sessionsRevoked?: boolean;
}

export interface AdminIncidentEvent {
  id: string;
  incidentId: string;
  event: string;
  actorId: string;
  actorRole: string;
  actorName?: string;
  recordedAt: string;
}

export interface AdminIncident {
  id: string;
  title: string;
  description: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  status: 'open' | 'investigating' | 'mitigated' | 'resolved' | 'closed';
  linkedAlertId: string | null;
  linkedSessionId: string | null;
  userId: string | null;
  responders: string[];
  responderDetails?: Array<{ id: string; name: string }>;
  rootCause: string | null;
  postmortem: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  events: AdminIncidentEvent[];
  linkedAlertStatus: 'none' | 'available' | 'unavailable';
  linkedSessionStatus: 'none' | 'available' | 'unavailable';
  lastLat: string | null;
  lastLng: string | null;
  locationRedacted: boolean;
}

export interface SupportTicket {
  id: string;
  subject: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'waiting_on_user' | 'resolved' | 'closed';
  userId: string | null;
  assignedTo: string | null;
  resolutionNote: string | null;
  slaDeadline: string;
  slaBreached: boolean;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  user: { id: string; name: string; accountStatus: 'active' | 'suspended' } | null;
  userLinkStatus: 'none' | 'available' | 'unavailable';
  assignee: { id: string; name: string } | null;
}

export interface AdminAuditLog {
  id: number;
  action: string;
  actionTarget: string | null;
  actionTargetId: string | null;
  createdAt: string;
  admin?: Pick<Admin, 'id' | 'name' | 'email'> | null;
}

@Injectable({
  providedIn: 'root'
})
export class AdminService {
  private readonly _admin = signal<Admin | null>(null);
  private readonly _sessionChecked = signal(false);

  readonly admin = computed(() => this._admin());
  readonly isAuthenticated = computed(() => !!this._admin());
  readonly sessionChecked = computed(() => this._sessionChecked());
  readonly permissions = computed(() => this._admin()?.permissions ?? []);

  constructor(private http: HttpClient) {}

  hasPermission(permission: string): boolean {
    const admin = this._admin();
    if (!admin) return false;
    if (Array.isArray(admin.permissions) && admin.permissions.length > 0) {
      return admin.permissions.includes(permission);
    }
    return admin.role === 'super_admin' || admin.role === 'admin';
  }

  restoreSession(): Observable<boolean> {
    if (this._sessionChecked()) return of(this.isAuthenticated());
    return this.http.get<{ data: { admin: Admin } }>('/api/admin/session').pipe(
      tap((response) => { this._admin.set(response.data.admin); this._sessionChecked.set(true); }),
      map(() => true),
      catchError(() => { this.clearSession(); return of(false); })
    );
  }

  login(credentials: { email: string; password: string; totpCode?: string; recoveryCode?: string }): Observable<any> {
    return this.http.post<any>('/api/admin/login', credentials).pipe(
      tap(res => {
        if (res.success && res.data?.admin) {
          this._admin.set(res.data.admin);
          this._sessionChecked.set(true);
        }
      })
    );
  }

  logout(): void {
    this.http.post('/api/admin/logout', {}).subscribe({ complete: () => this.clearSession(), error: () => this.clearSession() });
  }

  clearSession(): void {
    this._admin.set(null);
    this._sessionChecked.set(true);
  }

  forgotPassword(email: string): Observable<any> {
    return this.http.post<any>('/api/admin/forgot-password', { email });
  }

  getDashboardStats(): Observable<ApiResponse<DashboardStats>> {
    return this.http.get<ApiResponse<DashboardStats>>('/api/admin/dashboard/stats');
  }

  getDashboardRecentAlerts(): Observable<ApiResponse<Alert[]>> {
    return this.http.get<ApiResponse<Alert[]>>('/api/admin/dashboard/recent-alerts');
  }

  getDashboardPendingModeration(): Observable<ApiResponse<UnsafeZone[]>> {
    return this.http.get<ApiResponse<UnsafeZone[]>>('/api/admin/dashboard/pending-moderation');
  }

  getDashboard(): Observable<ApiResponse<DashboardOverview>> {
    return this.http.get<ApiResponse<DashboardOverview>>('/api/admin/dashboard');
  }

  getHealth(): Observable<ApiResponse<AdminHealth>> {
    return this.http.get<ApiResponse<AdminHealth>>('/api/admin/health');
  }

  getAnalytics(): Observable<ApiResponse<DashboardAnalytics>> {
    return this.http.get<ApiResponse<DashboardAnalytics>>('/api/admin/analytics');
  }

  // User Endpoints
  getUsers(params: { page?: number; limit?: number; search?: string; suspended?: string }): Observable<any> {
    return this.http.get<any>('/api/admin/users', { params: params as any });
  }

  getUserDetails(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}`);
  }

  getUserJourneys(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/journeys`);
  }

  getUserAlerts(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/alerts`);
  }

  getUserContacts(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/contacts`);
  }

  getUserZoneReports(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/zone-reports`);
  }

  getUserEvidence(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/evidence`);
  }

  updateUser(id: string, data: any): Observable<any> {
    return this.http.put<any>(`/api/admin/users/${id}`, data);
  }

  suspendUser(id: string, suspend: boolean, reason?: string): Observable<any> {
    return this.http.put<any>(`/api/admin/users/${id}/suspend`, { suspend, reason });
  }

  deleteUser(id: string): Observable<any> {
    return this.http.delete<any>(`/api/admin/users/${id}`);
  }

  exportUsers(): Observable<string> {
    return this.http.get('/api/admin/users/export', { responseType: 'text' });
  }

  // Journey Endpoints
  getJourneys(params: { page?: number; limit?: number; cursor?: string }): Observable<any> {
    const query: Record<string, string | number> = {};
    if (params.limit != null) query['limit'] = params.limit;
    if (params.cursor) query['cursor'] = params.cursor;
    return this.http.get<any>('/api/admin/journeys', { params: query }).pipe(
      map((res) => ({
        ...res,
        data: (res.data ?? []).map((j: any) => {
          const startedMs = j.startedAt ? Date.parse(j.startedAt) : 0;
          const endMs = j.expectedEndAt ? Date.parse(j.expectedEndAt) : 0;
          const durationMinutes =
            j.durationMinutes ?? (startedMs && endMs && endMs > startedMs ? Math.round((endMs - startedMs) / 60000) : 0);
          return {
            ...j,
            id: j.id ?? j.sessionId,
            endedAt: j.endedAt ?? (j.status === 'completed' ? j.lastPingAt ?? null : null),
            durationMinutes,
            user: j.user ?? {
              id: j.userId,
              name: j.userName ?? 'Identity unavailable',
              email: j.userEmail ?? '',
            },
          };
        }),
      }))
    );
  }

  endJourney(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/journeys/${id}/end`, {});
  }

  // Alert Endpoints
  getAlerts(params: { page?: number; limit?: number; cursor?: string }): Observable<any> {
    const query: Record<string, string | number> = {};
    if (params.limit != null) query['limit'] = params.limit;
    if (params.cursor) query['cursor'] = params.cursor;
    return this.http.get<any>('/api/admin/alerts', { params: query }).pipe(
      map((res) => ({
        ...res,
        data: (res.data ?? []).map((a: any) => ({
          ...a,
          triggerType: a.triggerType ?? a.alertType,
          resolutionNote: a.resolutionNote ?? null,
          user: a.user ?? {
            id: a.userId,
            name: a.userName ?? 'Identity unavailable',
            email: a.userEmail ?? '',
          },
          session: a.session ?? (a.sessionId ? {
            id: a.sessionId,
            status: a.status === 'resolved' ? 'completed' : 'active',
            durationMinutes: 0,
            escalationLevel: a.escalationLevel,
          } : undefined),
        })),
      }))
    );
  }

  resolveAlert(id: string, note?: string): Observable<any> {
    return this.http.put<any>(`/api/admin/alerts/${id}/resolve`, { note });
  }

  // Zone Endpoints
  getZones(params?: { limit?: number; cursor?: string }): Observable<any> {
    return this.http.get<any>('/api/admin/zones', params ? { params: params as any } : undefined);
  }

  verifyZone(id: string, status: 'verified' | 'rejected'): Observable<any> {
    return this.http.put<any>(`/api/admin/zones/${id}/verify`, { status });
  }

  deleteZone(id: string): Observable<any> {
    return this.http.delete<any>(`/api/admin/zones/${id}`);
  }

  // Escalation Endpoints
  getActiveEscalations(): Observable<any> {
    return this.http.get<any>('/api/admin/escalations/active').pipe(
      map((res) => ({
        ...res,
        data: (res.data ?? []).map((e: any) => {
          const deliveryStatus = String(e.deliveryStatus ?? '').toLowerCase();
          const outcome: EscalationLog['outcome'] =
            deliveryStatus === 'delivered'
              ? 'delivered'
              : deliveryStatus === 'sent'
                ? 'responded'
                : deliveryStatus === 'failed' || deliveryStatus === 'bounced'
                  ? 'failed'
                  : 'pending';
          return {
            ...e,
            id: e.id ?? e.alertId,
            alertId: e.alertId ?? e.id,
            attemptedAt: e.lastEscalatedAt ?? e.createdAt,
            outcome,
            alert: e.alert ?? {
              id: e.alertId ?? e.id,
              triggerType: e.alertType ?? 'manual_sos',
            },
            session: e.session ?? {
              id: e.sessionId,
              escalationLevel: e.escalationLevel ?? e.level ?? 1,
              user: {
                id: e.userId,
                name: e.userName ?? 'Identity unavailable',
                email: e.userEmail ?? '',
              },
            },
            contact: e.contact ?? {
              name: e.channel ? `${String(e.channel).toUpperCase()} dispatch` : 'Trusted contacts',
              phone: e.deliveryStatus ?? 'pending',
            },
          };
        }),
      }))
    );
  }

  forceEscalate(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/escalations/${id}/escalate`, {});
  }

  resolveEscalation(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/escalations/${id}/resolve`, {});
  }

  // Audit Logs Endpoints
  getAuditLogs(params: { page?: number; limit?: number; cursor?: string }): Observable<PaginatedApiResponse<AdminAuditLog>> {
    return this.http.get<PaginatedApiResponse<AdminAuditLog>>('/api/admin/audit-logs', { params: params as any });
  }

  getRoles(): Observable<ApiResponse<AdminRole[]>> {
    return this.http.get<ApiResponse<AdminRole[]>>('/api/admin/roles');
  }

  // ── Admin Evolution Endpoints ─────────────────────────────────

  getLiveOperations(options?: { background?: boolean }): Observable<any> {
    const context = options?.background ? new HttpContext().set(IS_BACKGROUND_REQUEST, true) : undefined;
    return this.http.get<any>('/api/admin/operations/live', context ? { context } : undefined);
  }

  getUserIntelligence(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/users/${id}/intelligence`);
  }

  getRiskDashboard(): Observable<any> {
    return this.http.get<any>('/api/admin/risk/dashboard');
  }

  getRiskEntities(): Observable<any> {
    return this.http.get<any>('/api/admin/risk/entities');
  }

  getHighRiskUsers(): Observable<any> {
    return this.http.get<any>('/api/admin/risk/high-risk-users');
  }

  createFraudCase(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/fraud/cases', data);
  }

  getFraudCases(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/fraud/cases', { params: params as any });
  }

  patchFraudCase(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/fraud/cases/${id}`, data);
  }

  getSupportTickets(params: {
    limit?: number;
    cursor?: string;
    status?: string;
    priority?: string;
    assignedTo?: string;
  }): Observable<PaginatedApiResponse<SupportTicket>> {
    const query: Record<string, string | number> = {};
    if (params.limit != null) query['limit'] = params.limit;
    if (params.cursor) query['cursor'] = params.cursor;
    if (params.status) query['status'] = params.status;
    if (params.priority) query['priority'] = params.priority;
    if (params.assignedTo) query['assignedTo'] = params.assignedTo;
    return this.http.get<PaginatedApiResponse<SupportTicket>>('/api/admin/support/tickets', { params: query });
  }

  createSupportTicket(data: {
    subject: string;
    description?: string;
    priority: string;
    userId?: string;
    assignedTo?: string;
  }): Observable<ApiResponse<SupportTicket>> {
    return this.http.post<ApiResponse<SupportTicket>>('/api/admin/support/tickets', data);
  }

  patchSupportTicket(
    id: string,
    data: {
      version: number;
      subject?: string;
      description?: string;
      priority?: string;
      status?: string;
      assignedTo?: string | null;
      resolutionNote?: string | null;
    }
  ): Observable<ApiResponse<SupportTicket>> {
    return this.http.patch<ApiResponse<SupportTicket>>(`/api/admin/support/tickets/${id}`, data);
  }

  getIncidents(params: {
    limit?: number;
    cursor?: string;
    status?: string;
    severity?: string;
    responder?: string;
  }): Observable<PaginatedApiResponse<AdminIncident>> {
    const query: Record<string, string | number> = {};
    if (params.limit != null) query['limit'] = params.limit;
    if (params.cursor) query['cursor'] = params.cursor;
    if (params.status) query['status'] = params.status;
    if (params.severity) query['severity'] = params.severity;
    if (params.responder) query['responder'] = params.responder;
    return this.http.get<PaginatedApiResponse<AdminIncident>>('/api/admin/incidents', { params: query });
  }

  createIncident(data: {
    title: string;
    description?: string;
    severity: string;
    linkedAlertId?: string;
    linkedSessionId?: string;
    userId?: string;
    responders?: string[];
    timelineEvent?: string;
  }): Observable<ApiResponse<AdminIncident>> {
    return this.http.post<ApiResponse<AdminIncident>>('/api/admin/incidents', data);
  }

  patchIncident(
    id: string,
    data: {
      version: number;
      title?: string;
      description?: string;
      severity?: string;
      status?: string;
      responders?: string[];
      rootCause?: string | null;
      postmortem?: string | null;
      timelineEvent?: string;
    }
  ): Observable<ApiResponse<AdminIncident>> {
    return this.http.patch<ApiResponse<AdminIncident>>(`/api/admin/incidents/${id}`, data);
  }

  getAuditLogsExpanded(params: { page?: number; limit?: number; adminId?: string; action?: string; target?: string }): Observable<any> {
    return this.http.get<any>('/api/admin/audit', { params: params as any });
  }

  getFeatureFlags(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/feature-flags', { params: params as any });
  }

  createFeatureFlag(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/feature-flags', data);
  }

  patchFeatureFlag(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/feature-flags/${id}`, data);
  }

  getCampaigns(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/campaigns', { params: params as any });
  }

  createCampaign(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/campaigns', data);
  }

  getCampaignAnalytics(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/campaigns/${id}/analytics`);
  }

  getAccessGrants(params: {
    limit?: number;
    cursor?: string;
    status?: string;
    targetRole?: string;
    requesterId?: string;
    targetAdminId?: string;
  }): Observable<PaginatedApiResponse<AccessGrant>> {
    const query: Record<string, string | number> = {};
    if (params.limit != null) query['limit'] = params.limit;
    if (params.cursor) query['cursor'] = params.cursor;
    if (params.status) query['status'] = params.status;
    if (params.targetRole) query['targetRole'] = params.targetRole;
    if (params.requesterId) query['requesterId'] = params.requesterId;
    if (params.targetAdminId) query['targetAdminId'] = params.targetAdminId;
    return this.http.get<PaginatedApiResponse<AccessGrant>>('/api/admin/governance/grants', { params: query });
  }

  createAccessGrant(data: {
    targetAdminId?: string;
    targetRole: string;
    durationHours: number;
    reason: string;
    totpCode?: string;
    recoveryCode?: string;
  }): Observable<ApiResponse<AccessGrant>> {
    return this.http.post<ApiResponse<AccessGrant>>('/api/admin/governance/grants', data);
  }

  patchAccessGrant(
    id: string,
    data: {
      version: number;
      status: 'approved' | 'rejected' | 'revoked';
      decisionNote?: string;
      totpCode?: string;
      recoveryCode?: string;
    }
  ): Observable<ApiResponse<AccessGrant>> {
    return this.http.patch<ApiResponse<AccessGrant>>(`/api/admin/governance/grants/${id}`, data);
  }

  executeExplorerQuery(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/reports/query', data);
  }

  getExplorerMetadata(): Observable<any> {
    return this.http.get<any>('/api/admin/reports/metadata');
  }

  getUiMetadata(): Observable<ApiResponse<AdminUiMetadata>> {
    return this.http.get<ApiResponse<AdminUiMetadata>>('/api/admin/ui/metadata');
  }

  getAutomations(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/automations', { params: params as any });
  }

  createAutomation(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/automations', data);
  }

  patchAutomation(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/automations/${id}`, data);
  }

  getSecurityEvents(): Observable<any> {
    return this.http.get<any>('/api/admin/security/events');
  }

  getSecurityThreats(): Observable<any> {
    return this.http.get<any>('/api/admin/security/threats');
  }

  queryAiCopilot(query: string): Observable<any> {
    return this.http.post<any>('/api/admin/copilot/query', { query });
  }

  // ── Webhook Management ──────────────────────────────────────────

  getWebhookEvents(): Observable<any> {
    return this.http.get<any>('/api/admin/webhooks/events');
  }

  getWebhookStats(): Observable<any> {
    return this.http.get<any>('/api/admin/webhooks/stats');
  }

  getWebhooks(): Observable<any> {
    return this.http.get<any>('/api/admin/webhooks');
  }

  getWebhook(id: string): Observable<any> {
    return this.http.get<any>(`/api/admin/webhooks/${id}`);
  }

  createWebhook(data: {
    name: string;
    url: string;
    events: string[];
    method?: string;
    timeoutSeconds?: number;
    maxRetries?: number;
    headers?: Record<string, string>;
    signPayload?: boolean;
  }): Observable<any> {
    return this.http.post<any>('/api/admin/webhooks', data);
  }

  updateWebhook(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/webhooks/${id}`, data);
  }

  deleteWebhook(id: string): Observable<any> {
    return this.http.delete<any>(`/api/admin/webhooks/${id}`);
  }

  testWebhook(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/webhooks/${id}/test`, {});
  }

  regenerateWebhookSecret(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/webhooks/${id}/regenerate-secret`, {});
  }

  toggleWebhook(id: string): Observable<any> {
    return this.http.patch<any>(`/api/admin/webhooks/${id}/toggle`, {});
  }

  disableWebhook(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/webhooks/${id}/disable`, {});
  }

  enableWebhook(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/webhooks/${id}/enable`, {});
  }

  getWebhookDeliveries(id: string, params?: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>(`/api/admin/webhooks/${id}/deliveries`, { params: params as any });
  }
}
