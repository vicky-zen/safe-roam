package com.saferoam.anomaly.enums;

/**
 * Anomaly lifecycle status.
 *
 * Valid transitions:
 *   OPEN → ACKNOWLEDGED
 *   OPEN → RESOLVED
 *   OPEN → FALSE_POSITIVE
 *   ACKNOWLEDGED → RESOLVED
 *   ACKNOWLEDGED → FALSE_POSITIVE
 *
 * RESOLVED and FALSE_POSITIVE are terminal states.
 */
public enum Status {
    OPEN,
    ACKNOWLEDGED,
    RESOLVED,
    FALSE_POSITIVE;

    public boolean canTransitionTo(Status next) {
        return switch (this) {
            case OPEN         -> next == ACKNOWLEDGED || next == RESOLVED || next == FALSE_POSITIVE;
            case ACKNOWLEDGED -> next == RESOLVED || next == FALSE_POSITIVE;
            case RESOLVED, FALSE_POSITIVE -> false;
        };
    }
}
