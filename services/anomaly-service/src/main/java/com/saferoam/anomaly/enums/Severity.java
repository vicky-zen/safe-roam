package com.saferoam.anomaly.enums;

/**
 * Anomaly severity levels ordered by increasing criticality.
 */
public enum Severity {
    LOW(25),
    MEDIUM(50),
    HIGH(75),
    CRITICAL(100);

    private final int numericValue;

    Severity(int numericValue) {
        this.numericValue = numericValue;
    }

    public int getNumericValue() {
        return numericValue;
    }
}
