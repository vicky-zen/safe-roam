package com.saferoam.anomaly.enums;

/**
 * The type of entity that the anomaly is associated with.
 * Maps to the entity_type column in anomaly_events.
 */
public enum EntityType {
    USER,
    DEVICE,
    VEHICLE,
    ZONE
}
