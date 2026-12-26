// AUTO-GENERATED FROM docs/openapi/v1.yaml — DO NOT EDIT MANUALLY.
// Run `npm run generate:api-types` after updating the OpenAPI spec.

export const OPENAPI_VERSION = "3.1.0";
export const API_SPEC_VERSION = "2.0.0";
export const API_BASE_PATH = '/api/v1' as const;

export type AlertStatus = "active" | "acknowledged" | "manual_handoff_requested" | "resolved";

export type AlertSeverity = "soft" | "medium" | "high" | "critical";

export type DeliveryChannel = "sms" | "email" | "push";

export type DeliveryStatus = "queued" | "retrying" | "sent" | "delivered" | "failed" | "bounced";

export type OverallDeliveryStatus = "not_dispatched" | "retrying" | "sent" | "delivered" | "partially_delivered" | "failed";

export type PqcCipherMode = "ML-KEM-768+AES-256-GCM" | "ML-KEM-1024+AES-256-GCM";

export type EvidenceType = "text" | "photo" | "audio";

export type EmergencyOutcome = "acknowledged" | "called_emergency";

export type ZoneVerificationStatus = "pending" | "verified" | "rejected";

export interface PageMeta {
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ErrorResponse {
  success: boolean;
  code: "VALIDATION_ERROR" | "UNAUTHORIZED" | "FORBIDDEN" | "MFA_REQUIRED" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMITED" | "PAYLOAD_TOO_LARGE" | "CIRCUIT_OPEN" | "UPSTREAM_TIMEOUT" | "SERVICE_UNAVAILABLE" | "INTERNAL_ERROR";
  message: string;
  requestId: string;
  details?: Record<string, unknown>;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  hasDuressPassword: boolean;
  mfaEnabled?: boolean;
  mfaRecoveryCodesRemaining?: number;
  isAdmin?: boolean;
}

export interface TrustedContact {
  id: string;
  userId?: string;
  contactName: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
  priorityLevel: number;
}

export interface RegisterRequest {
  name: string;
  email: string;
  phone: string;
  password: string;
  duressPassword?: string | null;
  termsAccepted?: boolean;
  privacyAccepted?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
  totpCode?: string;
  recoveryCode?: string;
}

export interface LoginResponse {
  expiresIn: number;
  user: UserProfile;
}

export interface MfaEnrollResponse {
  otpauthUri: string;
  secret: string;
  recoveryCodes: string[];
}

export interface MfaConfirmRequest {
  totpCode: string;
}

export interface MfaDisableRequest {
  currentPassword: string;
  totpCode?: string;
  recoveryCode?: string;
}

export interface CreateContactRequest {
  contactName: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
  priorityLevel?: number;
}

export interface ReorderContactsRequest {
  orderedContactIds: string[];
}

export interface StartSessionRequest {
  originLat?: number;
  originLng?: number;
  destAddress?: string;
  expectedDurationS?: number;
  metadata?: {
    clientPlatform?: "android" | "ios_pwa" | "web";
  };
}

export interface PingRequest {
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number;
  heading?: number;
  recordedAt?: string;
}

export interface BatchPingsRequest {
  pings: PingRequest[];
}

export interface CreateCheckinRequest {
  deadline: string;
  message?: string | null;
  contactIds?: string[];
  reminderLeadSeconds?: number;
}

export interface AlertDeliveryRecord {
  id: string;
  alertId: string;
  contactId?: string | null;
  contactName: string;
  channel: DeliveryChannel;
  destination: string;
  provider: string;
  status: DeliveryStatus;
  escalationLevel: number;
  attempts: number;
  maxAttempts: number;
  providerMessageId?: string | null;
  failureReason?: string | null;
  nextAttemptAt: string;
  lastAttemptAt?: string | null;
  sentAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AlertRecord {
  id: string;
  userId: string;
  sessionId?: string | null;
  alertType: string;
  severity: AlertSeverity;
  status: AlertStatus;
  escalationLevel?: number;
  lastLat?: string | null;
  lastLng?: string | null;
  isRead: boolean;
  isCovert?: boolean;
  createdAt: string;
  resolvedAt?: string | null;
}

export interface EscalationPolicy {
  intervalsSeconds?: number[];
  contactOrder?: string[];
  stagedEscalation?: boolean;
  reminderLeadSeconds?: number;
}

export interface EmergencyAcknowledgeRequest {
  outcome: EmergencyOutcome;
}

export interface UnsafeZone {
  id: string;
  lat: string;
  lng: string;
  radiusMeters: number;
  title?: string | null;
  description?: string | null;
  category: string;
  voteCount: number;
  verificationStatus: ZoneVerificationStatus;
  createdAt: string;
}

export interface ReportZoneRequest {
  lat: number;
  lng: number;
  radiusMeters?: number;
  title?: string | null;
  description?: string | null;
  category: string;
}

export interface PqcHandshakeRequest {
  keyId: string;
  mode: PqcCipherMode;
  cipherTextBase64: string;
  confirmationMac: string;
}

export interface PqcEnvelope {
  v: number;
  alg: PqcCipherMode;
  keyId: string;
  iv: string;
  ct: string;
}

export interface PqcRotateRequest {
  reason?: string;
  revokeActiveSessions?: boolean;
}

export interface StoreEvidenceRequest {
  type: EvidenceType;
  title?: string | null;
  content?: string | null;
  pqcEnvelope?: PqcEnvelope;
  sessionId?: string | null;
  uploadToken?: string;
}

export interface EvidenceRecord {
  id: string;
  userId: string;
  sessionId?: string | null;
  type: EvidenceType;
  title?: string | null;
  content?: string | null;
  cipherMode?: string | null;
  pqcKeyId?: string | null;
  pqcVerified?: boolean;
  sha256Checksum?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  createdAt: string;
}

export interface FeatureFlag {
  key: string;
  enabled: boolean;
  description?: string | null;
}

export interface CreateWebhookRequest {
  name: string;
  targetUrl: string;
  events?: string[];
}

export interface WebhookRecord {
  id: string;
  name: string;
  targetUrl: string;
  events?: string[];
  enabled: boolean;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: string;
  recordedAt: string;
}

export type AdminRole = "super_admin" | "safety_operator" | "moderator" | "auditor";

export type AdminPermission = "dashboard:read" | "users:read" | "users:update" | "users:suspend" | "users:delete" | "users:export" | "users:contacts:read" | "users:evidence:read" | "journeys:read" | "journeys:end" | "alerts:read" | "alerts:resolve" | "zones:read" | "zones:verify" | "zones:delete" | "escalations:read" | "escalations:escalate" | "escalations:resolve" | "locations:read_sensitive" | "audit:read" | "flags:read" | "flags:write" | "webhooks:read" | "webhooks:write" | "incidents:read" | "incidents:write" | "support_tickets:read" | "support_tickets:write" | "governance:read" | "governance:request" | "governance:approve" | "governance:revoke";

export type GrantableAdminRole = "safety_operator" | "moderator" | "auditor";

export type AccessGrantStatus = "pending" | "pending_second_approval" | "approved" | "rejected" | "revoked" | "expired";

export type AccessGrantDecisionStatus = "approved" | "rejected" | "revoked";

export type AccessGrantDurationHours = 1 | 4 | 8 | 24;

export interface AdminGrantableRoleOption {
  value: GrantableAdminRole;
  label: string;
  requiredApprovals: number;
}

export interface AdminAccessGrantEvent {
  id: string;
  grantId: string;
  event: string;
  actorId: string;
  actorRole: string;
  actorName?: string;
  recordedAt: string;
}

export interface CreateAccessGrantRequest {
  targetAdminId?: string;
  targetRole: GrantableAdminRole;
  durationHours: AccessGrantDurationHours;
  reason: string;
  totpCode?: string;
  recoveryCode?: string;
}

export interface PatchAccessGrantRequest {
  version: number;
  status: AccessGrantDecisionStatus;
  decisionNote?: string;
  totpCode?: string;
  recoveryCode?: string;
}

export type IncidentSeverity = "P1" | "P2" | "P3" | "P4";

export type IncidentStatus = "open" | "investigating" | "mitigated" | "resolved" | "closed";

export type SupportTicketPriority = "low" | "medium" | "high" | "urgent";

export type SupportTicketStatus = "open" | "in_progress" | "waiting_on_user" | "resolved" | "closed";

export interface AdminUiOption {
  value: string;
  label: string;
}

export interface AdminUiMetadata {
  incidentStatuses: AdminUiOption[];
  incidentSeverities: AdminUiOption[];
  supportTicketStatuses: AdminUiOption[];
  supportTicketPriorities: AdminUiOption[];
  userStandingFilters: AdminUiOption[];
  webhookMethods: AdminUiOption[];
  accessGrantStatuses?: AdminUiOption[];
  accessGrantDurations?: {
    value: AccessGrantDurationHours;
    label: string;
  }[];
  grantableRoles?: AdminGrantableRoleOption[];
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
  severity: IncidentSeverity;
  status: IncidentStatus;
  linkedAlertId?: string | null;
  linkedSessionId?: string | null;
  userId?: string | null;
  responders: string[];
  responderDetails?: {
    id: string;
    name: string;
  }[];
  rootCause?: string | null;
  postmortem?: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  events: AdminIncidentEvent[];
  linkedAlertStatus: "none" | "available" | "unavailable";
  linkedSessionStatus: "none" | "available" | "unavailable";
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted: boolean;
}

export interface CreateIncidentRequest {
  title: string;
  description?: string;
  severity: IncidentSeverity;
  linkedAlertId?: string;
  linkedSessionId?: string;
  userId?: string;
  responders?: string[];
  rootCause?: string | null;
  postmortem?: string | null;
  timelineEvent?: string;
}

export interface PatchIncidentRequest {
  version: number;
  title?: string;
  description?: string;
  severity?: IncidentSeverity;
  status?: IncidentStatus;
  responders?: string[];
  rootCause?: string | null;
  postmortem?: string | null;
  timelineEvent?: string;
}

export interface SupportTicket {
  id: string;
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  userId?: string | null;
  assignedTo?: string | null;
  resolutionNote?: string | null;
  slaDeadline: string;
  slaBreached: boolean;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
  user?: {
    id: string;
    name: string;
    accountStatus: string;
  } | null;
  userLinkStatus: string;
  assignee?: {
    id: string;
    name: string;
  } | null;
}

export interface CreateSupportTicketRequest {
  subject: string;
  description?: string;
  priority: SupportTicketPriority;
  userId?: string;
  assignedTo?: string;
}

export interface PatchSupportTicketRequest {
  version: number;
  subject?: string;
  description?: string;
  priority?: SupportTicketPriority;
  status?: SupportTicketStatus;
  assignedTo?: string | null;
  resolutionNote?: string | null;
}

export interface AdminProfile {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  mfaEnabled: boolean;
  permissions: AdminPermission[];
}

export interface AdminLoginRequest {
  email: string;
  password: string;
  totpCode?: string;
  recoveryCode?: string;
}

export interface AdminSessionResponse {
  admin: AdminProfile;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  mfaEnabled?: boolean;
  isSuspended: boolean;
  suspensionReason?: string | null;
  createdAt?: string;
}

export interface AdminUpdateUserRequest {
  name?: string;
  phone?: string;
}

export interface AdminSuspendUserRequest {
  suspend: boolean;
  reason?: string | null;
}

export interface AdminJourney {
  id: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  status: string;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted: boolean;
  locationAccessDeniedReason?: string | null;
}

export interface AdminAlert {
  id: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  alertType: string;
  severity: AlertSeverity;
  status: AlertStatus;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted: boolean;
}

export interface AdminResolveAlertRequest {
  note?: string | null;
}

export interface AdminVerifyZoneRequest {
  status: ZoneVerificationStatus;
}

export interface AdminEscalation {
  id: string;
  userId: string;
  userName?: string | null;
  userEmail?: string | null;
  alertType: string;
  severity: AlertSeverity;
  status: AlertStatus;
  escalationLevel: number;
  lastLat?: string | null;
  lastLng?: string | null;
  locationRedacted: boolean;
}

export interface GeocodeSearchResult {
  name: string;
  lat: number;
  lon: number;
  displayName?: string | null;
}

export type EmergencyServiceType = "police" | "hospital" | "pharmacy" | "help_center";

export interface EmergencyServiceDto {
  id: string;
  name: string;
  type: EmergencyServiceType;
  lat: number;
  lng: number;
  phone?: string | null;
  address?: string | null;
}

export interface RouteGeometry {
  routePolyline: string;
  distanceMeters: number;
  expectedDurationS: number;
}

export interface PingResult {
  accepted?: boolean;
  deduplicated?: boolean;
}

export interface EndSessionResult {
  ok: boolean;
}

export interface ManualSosResult {
  alertId: string;
  idempotencyKey: string;
  deduplicated: boolean;
  deliveryStatus: string;
  deliveryError?: string | null;
}

export interface EmergencyAcknowledgeResponse {
  status: string;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta?: Record<string, unknown>;
  message?: string;
}

export interface CursorPageEnvelope<T> {
  success: boolean;
  data: T[];
  meta: PageMeta;
}

export type ApiPathMethodMap = {
  '/config/client': 'GET';
  '/crypto/pqc-status': 'GET';
  '/crypto/pqc-key': 'GET';
  '/crypto/pqc-handshake': 'POST';
  '/crypto/pqc-keys/rotate': 'POST';
  '/auth/csrf': 'GET';
  '/auth/register': 'POST';
  '/auth/login': 'POST';
  '/auth/refresh': 'POST';
  '/auth/logout': 'POST';
  '/auth/password/change': 'POST';
  '/auth/password/forgot': 'POST';
  '/auth/password/reset': 'POST';
  '/auth/mfa/enroll': 'POST';
  '/auth/mfa/confirm': 'POST';
  '/auth/mfa/disable': 'POST';
  '/users/me': 'GET';
  '/users/fcm-token': 'PUT';
  '/users/duress-password': 'PUT';
  '/users/verification/request': 'POST';
  '/users/verification/confirm': 'POST';
  '/users/sessions': 'GET';
  '/users/sessions/revoke-others': 'POST';
  '/users/sessions/{jti}': 'DELETE';
  '/users/preferences': 'GET' | 'PUT';
  '/users/export': 'GET';
  '/users/delete': 'POST';
  '/contacts': 'GET' | 'POST';
  '/contacts/{contactId}': 'PATCH' | 'DELETE';
  '/contacts/reorder': 'PUT';
  '/geocode/search': 'GET';
  '/geocode/reverse': 'GET';
  '/geocode/nearby': 'GET';
  '/routing/route': 'GET';
  '/sessions/start': 'POST';
  '/sessions/active': 'GET';
  '/sessions/history': 'GET';
  '/sessions/{sessionId}/ping': 'POST';
  '/sessions/{sessionId}/pings/batch': 'POST';
  '/sessions/{sessionId}/snooze': 'POST';
  '/sessions/{sessionId}/sos': 'POST';
  '/sessions/{sessionId}/tracking-token': 'POST';
  '/sessions/{sessionId}/end': 'POST';
  '/sessions/track/{shareToken}': 'GET';
  '/checkins': 'GET' | 'POST';
  '/checkins/{checkinId}/confirm': 'POST';
  '/checkins/{checkinId}/cancel': 'POST';
  '/alerts': 'GET';
  '/alerts/escalation-policy': 'GET' | 'PUT';
  '/alerts/{alertId}': 'GET' | 'DELETE';
  '/alerts/{alertId}/deliveries': 'GET';
  '/alerts/{alertId}/read': 'PATCH';
  '/alerts/{alertId}/resolve': 'POST';
  '/alerts/emergency/{responseToken}': 'GET';
  '/alerts/emergency/{responseToken}/acknowledge': 'POST';
  '/notifications/webhooks/twilio': 'POST';
  '/notifications/webhooks/sendgrid': 'POST';
  '/zones': 'GET' | 'POST';
  '/zones/{zoneId}/vote': 'POST';
  '/zones/{zoneId}/flag': 'POST';
  '/evidence': 'GET' | 'POST';
  '/evidence/upload': 'POST';
  '/evidence/{evidenceId}/download-grant': 'POST';
  '/evidence/{evidenceId}/download': 'GET';
  '/evidence/{evidenceId}': 'DELETE';
  '/admin/login': 'POST';
  '/admin/logout': 'POST';
  '/admin/forgot-password': 'POST';
  '/admin/session': 'GET';
  '/admin/roles': 'GET';
  '/admin/dashboard': 'GET';
  '/admin/users/export': 'GET';
  '/admin/users': 'GET';
  '/admin/users/{userId}': 'GET' | 'PUT' | 'DELETE';
  '/admin/users/{userId}/journeys': 'GET';
  '/admin/users/{userId}/alerts': 'GET';
  '/admin/users/{userId}/contacts': 'GET';
  '/admin/users/{userId}/zone-reports': 'GET';
  '/admin/users/{userId}/evidence': 'GET';
  '/admin/users/{userId}/suspend': 'PUT';
  '/admin/journeys': 'GET';
  '/admin/journeys/{sessionId}/end': 'POST';
  '/admin/alerts': 'GET';
  '/admin/alerts/{alertId}/resolve': 'PUT';
  '/admin/zones': 'GET';
  '/admin/zones/{zoneId}/verify': 'PUT';
  '/admin/zones/{zoneId}': 'DELETE';
  '/admin/escalations/active': 'GET';
  '/admin/escalations/{alertId}/escalate': 'POST';
  '/admin/escalations/{alertId}/resolve': 'POST';
  '/admin/audit-logs': 'GET';
  '/admin/audit-logs/verify': 'GET';
  '/admin/feature-flags': 'GET';
  '/admin/feature-flags/{flagKey}': 'PATCH';
  '/admin/webhooks': 'GET' | 'POST';
  '/admin/webhooks/{webhookId}': 'PATCH' | 'DELETE';
  '/admin/ui/metadata': 'GET';
  '/admin/incidents': 'GET' | 'POST';
  '/admin/incidents/{incidentId}': 'PATCH';
  '/admin/support/tickets': 'GET' | 'POST';
  '/admin/support/tickets/{ticketId}': 'PATCH';
  '/admin/governance/grants': 'GET' | 'POST';
  '/admin/governance/grants/{grantId}': 'PATCH';
};

export type ApiPath = keyof ApiPathMethodMap;
