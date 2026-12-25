import type { AdminPermission, AdminRole } from './security.js';

/**
 * Only these roles can ever be granted temporarily via Governance Grants.
 * super_admin and legacy admin are strictly excluded at Zod, service, and DB CHECK levels.
 */
export const GRANTABLE_ADMIN_ROLES = ['safety_operator', 'moderator', 'auditor'] as const;
export type GrantableAdminRole = (typeof GRANTABLE_ADMIN_ROLES)[number];

/**
 * Permissions that can NEVER be acquired through a temporary Governance Grant.
 * Reserved exclusively for permanent super_admin accounts (or explicit role changes).
 */
export const NON_GRANTABLE_PERMISSIONS: readonly AdminPermission[] = [
  'users:delete',
  'users:export',
  'users:suspend',
  'flags:write',
  'webhooks:write',
  'locations:read_sensitive',
  'governance:approve',
  'governance:revoke',
];

const NON_GRANTABLE_SET: ReadonlySet<AdminPermission> = new Set(NON_GRANTABLE_PERMISSIONS);

export const ACCESS_GRANT_STATUSES = [
  'pending',
  'pending_second_approval',
  'approved',
  'rejected',
  'revoked',
  'expired',
] as const;
export type AccessGrantStatus = (typeof ACCESS_GRANT_STATUSES)[number];

export const ACCESS_GRANT_DECISION_STATUSES = ['approved', 'rejected', 'revoked'] as const;
export type AccessGrantDecisionStatus = (typeof ACCESS_GRANT_DECISION_STATUSES)[number];

export const ACCESS_GRANT_DURATION_HOURS = [1, 4, 8, 24] as const;
export type AccessGrantDurationHours = (typeof ACCESS_GRANT_DURATION_HOURS)[number];

export const PENDING_GRANT_TTL_HOURS = 4;

/**
 * Roles requiring two distinct super_admin approvals (pending -> pending_second_approval -> approved).
 */
export const DUAL_APPROVAL_GRANT_ROLES: readonly GrantableAdminRole[] = ['safety_operator'];

export function requiresDualApproval(targetRole: GrantableAdminRole): boolean {
  return DUAL_APPROVAL_GRANT_ROLES.includes(targetRole);
}

export function requiredApproverCount(targetRole: GrantableAdminRole): number {
  return requiresDualApproval(targetRole) ? 2 : 1;
}

export function isGrantableRole(role: string | null | undefined): role is GrantableAdminRole {
  return Boolean(role && (GRANTABLE_ADMIN_ROLES as readonly string[]).includes(role));
}

export function filterGrantablePermissions(
  rolePermissions: readonly AdminPermission[]
): AdminPermission[] {
  return rolePermissions.filter((perm) => !NON_GRANTABLE_SET.has(perm));
}

export const ACCESS_GRANT_ALLOWED_TRANSITIONS: Readonly<
  Record<AccessGrantStatus, readonly AccessGrantStatus[]>
> = {
  pending: ['pending_second_approval', 'approved', 'rejected', 'revoked'],
  pending_second_approval: ['approved', 'rejected', 'revoked'],
  approved: ['revoked'],
  rejected: [],
  revoked: [],
  expired: [],
};

export function isAccessGrantTransitionAllowed(
  from: AccessGrantStatus,
  to: AccessGrantStatus
): boolean {
  return ACCESS_GRANT_ALLOWED_TRANSITIONS[from].includes(to);
}

export function computePendingGrantExpiry(requestedAtIso: string): string {
  const baseMs = Date.parse(requestedAtIso);
  return new Date(baseMs + PENDING_GRANT_TTL_HOURS * 60 * 60 * 1000).toISOString();
}

export function computeActiveGrantExpiry(
  approvedAtIso: string,
  durationHours: AccessGrantDurationHours
): string {
  const baseMs = Date.parse(approvedAtIso);
  return new Date(baseMs + durationHours * 60 * 60 * 1000).toISOString();
}

export function computeEffectiveGrantStatus(
  status: AccessGrantStatus,
  expiresAtIso: string,
  nowMs = Date.now()
): AccessGrantStatus {
  if (
    (status === 'pending' || status === 'pending_second_approval' || status === 'approved') &&
    Date.parse(expiresAtIso) <= nowMs
  ) {
    return 'expired';
  }
  return status;
}

export function isGrantCurrentlyEffective(
  status: AccessGrantStatus,
  expiresAtIso: string,
  nowMs = Date.now()
): boolean {
  return status === 'approved' && Date.parse(expiresAtIso) > nowMs;
}

/**
 * Computes effective permissions from live base role + currently active approved grants.
 * Always strips NON_GRANTABLE_PERMISSIONS from granted roles so temporary grants never
 * confer destructive actions, sensitive GPS access, or governance approval/revocation rights.
 */
export function computeEffectivePermissions(
  baseRole: AdminRole,
  basePermissions: readonly AdminPermission[],
  activeGrantRolePermissions: ReadonlyArray<readonly AdminPermission[]>
): AdminPermission[] {
  const set = new Set<AdminPermission>(basePermissions);
  for (const grantPerms of activeGrantRolePermissions) {
    for (const perm of filterGrantablePermissions(grantPerms)) {
      set.add(perm);
    }
  }
  // Ensure base super_admin keeps its own base permissions; non-super_admin can never gain denylist via grants.
  if (baseRole !== 'super_admin') {
    for (const forbidden of NON_GRANTABLE_PERMISSIONS) {
      if (!basePermissions.includes(forbidden)) {
        set.delete(forbidden);
      }
    }
  }
  return [...set];
}

export const ADMIN_ROLE_DISPLAY_NAMES: Readonly<Record<AdminRole, string>> = {
  super_admin: 'Super Admin',
  safety_operator: 'Safety Operator',
  moderator: 'Moderator',
  auditor: 'Auditor',
};
