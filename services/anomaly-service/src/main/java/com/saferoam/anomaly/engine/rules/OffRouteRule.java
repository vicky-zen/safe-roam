package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.AnomalyRule;
import com.saferoam.anomaly.engine.utils.GeoUtils;
import org.springframework.stereotype.Component;

import java.util.Optional;

@Component
public class OffRouteRule implements AnomalyRule {

    // Threshold in meters (per project-details: >300m)
    private static final double OFF_ROUTE_THRESHOLD = 300.0;

    @Override
    public Optional<AnomalyResult> evaluate(LocationPing ping) {
        SessionContext context = ping.getSessionContext();
        if (context == null || context.getExpectedRoute() == null || context.getExpectedRoute().isEmpty() || context.isSnoozed()) {
            return Optional.empty();
        }

        double distance = GeoUtils.distanceToRoute(ping.getLat(), ping.getLng(), context.getExpectedRoute());
        
        // Node.js tracks consecutive counts and sends it in the context
        // If distance > 300m, Node.js should increment the count. If it reaches 2, trigger alert.
        // We evaluate if the current ping is off route.
        if (distance > OFF_ROUTE_THRESHOLD && context.getConsecutiveOffRouteCount() >= 1) {
            // Consecutive requirement met (previous was off route, and current is off route)
            return Optional.of(AnomalyResult.builder()
                    .alertType("route_deviation")
                    .severity("soft")
                    .severityScore(30)
                    .build());
        }

        return Optional.empty();
    }
}
