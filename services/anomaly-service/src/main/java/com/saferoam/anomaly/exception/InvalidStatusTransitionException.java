package com.saferoam.anomaly.exception;

import com.saferoam.anomaly.enums.Status;

public class InvalidStatusTransitionException extends RuntimeException {
    public InvalidStatusTransitionException(Status from, Status to) {
        super("Invalid status transition: %s → %s".formatted(from, to));
    }
}
