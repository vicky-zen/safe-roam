package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.utils.GeoUtils;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Collections;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

public class AnomalyRulesTest {

    @Test
    public void testGeoUtilsHaversine() {
        // Test distance between two points (e.g., NY and London is approx 5570 km)
        double distance = GeoUtils.haversineDistance(40.7128, -74.0060, 51.5074, -0.1278);
        assertTrue(distance > 5000000 && distance < 6000000);
    }

    @Test
    public void testOffRouteRule() {
        OffRouteRule rule = new OffRouteRule();

        SessionContext context = SessionContext.builder()
                .expectedRoute(Collections.singletonList(new double[]{0.0, 0.0}))
                .consecutiveOffRouteCount(1) // Assuming previous ping was also off route
                .build();

        LocationPing ping = LocationPing.builder()
                .lat(0.01) // Approx 1.1km away
                .lng(0.0)
                .sessionContext(context)
                .build();

        Optional<AnomalyResult> result = rule.evaluate(ping);
        assertTrue(result.isPresent());
        assertEquals("route_deviation", result.get().getAlertType());
    }

    @Test
    public void testLateArrivalRule() {
        LateArrivalRule rule = new LateArrivalRule();

        // Expected end was 15 minutes ago
        SessionContext context = SessionContext.builder()
                .expectedEndAt(Instant.now().getEpochSecond() - 900)
                .build();

        Optional<AnomalyResult> result = rule.evaluate(context, "session1", "user1");
        assertTrue(result.isPresent());
        assertEquals("late_arrival", result.get().getAlertType());
    }
}
