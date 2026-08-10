package com.saferoam.anomaly.engine;

import com.saferoam.anomaly.dto.LocationPing;
import java.util.Optional;

public interface AnomalyRule {
    Optional<AnomalyResult> evaluate(LocationPing ping);
}
