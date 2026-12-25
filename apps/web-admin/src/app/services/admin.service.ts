import { Injectable, signal, computed } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, tap } from 'rxjs';

export interface Admin {
  id: string;
  email: string;
  name: string;
  role: string;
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
  userId: string;
  status: 'active' | 'completed' | 'sos' | 'expired';
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number;
  escalationLevel?: number;
  user?: User;
}

export interface Alert {
  id: string;
  userId: string;
  sessionId: string | null;
  status:
    | 'active'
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
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  user?: User;
  session?: TravelSession;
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
  sessionId: string;
  alertId: string;
  attemptedAt: string;
  outcome: 'pending' | 'delivered' | 'responded' | 'failed';
  session?: TravelSession;
  alert?: Alert;
  contact?: any;
}

export interface AdminRole {
  id: string;
  name: string;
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

export interface AdminUiMetadata {
  fraudCaseStatuses: AdminUiOption[];
  incidentStatuses: AdminUiOption[];
  supportTicketStatuses: AdminUiOption[];
  accessGrantDurations: AdminUiOption<number>[];
  userStandingFilters: AdminUiOption[];
  webhookMethods: AdminUiOption[];
  automation: {
    triggers: AdminUiOption[];
    conditionFields: AdminUiOption[];
    actions: AdminUiOption[];
  };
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

  constructor(private http: HttpClient) {}

  restoreSession(): Observable<boolean> {
    if (this._sessionChecked()) return of(this.isAuthenticated());
    return this.http.get<{ data: { admin: Admin } }>('/api/admin/session').pipe(
      tap((response) => { this._admin.set(response.data.admin); this._sessionChecked.set(true); }),
      map(() => true),
      catchError(() => { this.clearSession(); return of(false); })
    );
  }

  login(credentials: any): Observable<any> {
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

  exportUsers(): Observable<any> {
    return this.http.get<any>('/api/admin/users/export');
  }

  // Journey Endpoints
  getJourneys(params: { page?: number; limit?: number; cursor?: string }): Observable<any> {
    return this.http.get<any>('/api/admin/journeys', { params: params as any });
  }

  endJourney(id: string): Observable<any> {
    return this.http.post<any>(`/api/admin/journeys/${id}/end`, {});
  }

  // Alert Endpoints
  getAlerts(params: { page?: number; limit?: number; cursor?: string }): Observable<any> {
    return this.http.get<any>('/api/admin/alerts', { params: params as any });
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
    return this.http.get<any>('/api/admin/escalations/active');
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

  getLiveOperations(): Observable<any> {
    return this.http.get<any>('/api/admin/operations/live');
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

  getSupportTickets(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/support/tickets', { params: params as any });
  }

  createSupportTicket(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/support/tickets', data);
  }

  patchSupportTicket(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/support/tickets/${id}`, data);
  }

  getIncidents(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/incidents', { params: params as any });
  }

  createIncident(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/incidents', data);
  }

  patchIncident(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/incidents/${id}`, data);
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

  getAccessGrants(params: { page?: number; limit?: number }): Observable<any> {
    return this.http.get<any>('/api/admin/governance/grants', { params: params as any });
  }

  createAccessGrant(data: any): Observable<any> {
    return this.http.post<any>('/api/admin/governance/grants', data);
  }

  patchAccessGrant(id: string, data: any): Observable<any> {
    return this.http.patch<any>(`/api/admin/governance/grants/${id}`, data);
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
