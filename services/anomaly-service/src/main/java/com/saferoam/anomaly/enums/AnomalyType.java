package com.saferoam.anomaly.enums;

/**
 * All supported anomaly detection categories.
 * Each enum value maps to exactly one default rule seeded in V7 migration.
 */
public enum AnomalyType {
    ROUTE_DEVIATION,
    UNUSUAL_SPEED,
    GEOFENCE_BREACH,
    SOS_TRIGGERED,
    INACTIVITY_TIMEOUT,
    SENSOR_SPIKE,
    BEHAVIORAL_OUTLIER,
    REPEATED_LOCATION_LOOP,
    HIGH_RISK_ZONE_ENTRY,
    SIGNAL_LOSS,
    DEVICE_TAMPERING,
    CROWD_SURGE
}
