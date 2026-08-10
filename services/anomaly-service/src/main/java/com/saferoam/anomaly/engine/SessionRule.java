package com.saferoam.anomaly.engine;

import com.saferoam.anomaly.dto.SessionContext;
import java.util.Optional;

public interface SessionRule {
    Optional<AnomalyResult> evaluate(SessionContext context, String sessionId, String userId);
}
