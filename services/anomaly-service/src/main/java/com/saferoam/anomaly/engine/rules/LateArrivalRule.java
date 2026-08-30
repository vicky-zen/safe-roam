package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.SessionRule;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;

@Component
public class LateArrivalRule implements SessionRule {

    // Threshold: 10 minutes past expected arrival
    private static final long LATE_THRESHOLD_SECONDS = 600;
    private final Clock clock;

    public LateArrivalRule() {
        this(Clock.systemUTC());
    }

    LateArrivalRule(Clock clock) {
        this.clock = clock;
    }

    @Override
    public Optional<AnomalyResult> evaluate(SessionContext context, String sessionId, String userId) {
        if (context == null || context.getExpectedEndAt() == null || context.isSnoozed()) {
            return Optional.empty();
        }

        long now = Instant.now(clock).getEpochSecond();
        long expectedEnd = context.getExpectedEndAt();

        if ((now - expectedEnd) >= LATE_THRESHOLD_SECONDS) {
            return Optional.of(AnomalyResult.builder()
                    .alertType("late_arrival")
                    .severity("soft")
                    .severityScore(45)
                    .build());
        }

        return Optional.empty();
    }
}
