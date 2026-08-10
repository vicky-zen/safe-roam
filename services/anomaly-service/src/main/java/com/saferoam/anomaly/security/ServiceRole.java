package com.saferoam.anomaly.security;

/**
 * Service role hierarchy for authorization.
 * Permissions cascade downward (ADMIN > RESPONDER > VIEWER, SERVICE is lateral).
 */
public enum ServiceRole {
    /** Full access — create/update/delete rules, webhooks, anomalies. */
    ADMIN,
    /** Can update anomaly status; cannot modify rules or webhooks. */
    RESPONDER,
    /** Read-only access to all resources. */
    VIEWER,
    /** Internal service-to-service signal ingestion only. */
    SERVICE
}
