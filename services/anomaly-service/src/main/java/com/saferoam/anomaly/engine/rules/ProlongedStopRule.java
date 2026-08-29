package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.AnomalyRule;
import com.saferoam.anomaly.engine.utils.GeoUtils;
import org.springframework.stereotype.Component;

import java.util.Optional;

@Component
public class ProlongedStopRule implements AnomalyRule {

    // Minimum time in seconds to be considered prolonged (10 minutes)
    private static final long PROLONGED_TIME_SECONDS = 600;
    private static final double STATIONARY_THRESHOLD_METERS = 15.0; // Assume stationary if moved less than 15m
    private static final double KNOWN_STOP_RADIUS = 50.0; // Supress if within 50m of known stop

    @Override
    public Optional<AnomalyResult> evaluate(LocationPing ping) {
        SessionContext context = ping.getSessionContext();
        if (context == null || context.isSnoozed() || context.isAtKnownStop() || context.getLastPing() == null) {
            return Optional.empty();
        }

        // Check if near a known stop
        if (context.getKnownStops() != null) {
            for (double[] stop : context.getKnownStops()) {
                if (GeoUtils.haversineDistance(ping.getLat(), ping.getLng(), stop[0], stop[1]) <= KNOWN_STOP_RADIUS) {
                    return Optional.empty(); // Suppress alert
                }
            }
        }

        // Check if speed is 0 or location hasn't changed much
        double distanceMoved = GeoUtils.haversineDistance(
                ping.getLat(), ping.getLng(), 
                context.getLastPing().getLat(), context.getLastPing().getLng());

        long timeElapsed = (ping.getTimestamp() - context.getLastPing().getTimestamp()); // Assume seconds
        
        // If speed provided directly and is ~0, or calculated distance is small
        boolean isStationary = (ping.getSpeed() != null && ping.getSpeed() < 0.5) || (distanceMoved < STATIONARY_THRESHOLD_METERS);

        // Node.js passes the `stationarySince` timestamp (epoch seconds) in context if the user has been stationary.
        // If they are no longer stationary, Node.js will clear it.
        // Here, we check if they are currently stationary AND they have been stationary for >= 10 minutes.
        if (isStationary && context.getStationarySince() != null) {
            long stationaryDuration = ping.getTimestamp() - context.getStationarySince();
            if (stationaryDuration >= PROLONGED_TIME_SECONDS) {
                return Optional.of(AnomalyResult.builder()
                        .alertType("speed_anomaly")
                        .severity("soft")
                        .severityScore(40)
                        .build());
            }
        }

        return Optional.empty();
    }
}
