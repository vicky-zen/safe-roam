package com.saferoam.anomaly.engine.rules;

import com.saferoam.anomaly.dto.LocationPing;
import com.saferoam.anomaly.dto.SessionContext;
import com.saferoam.anomaly.engine.AnomalyResult;
import com.saferoam.anomaly.engine.utils.GeoUtils;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;

public class AnomalyRulesTest {

    private static final long NOW = 2_000_000_000L;
    private static final Clock FIXED_CLOCK = Clock.fixed(Instant.ofEpochSecond(NOW), ZoneOffset.UTC);

    @Test
    public void testGeoUtilsHaversine() {
        // Test distance between two points (e.g., NY and London is approx 5570 km)
        double distance = GeoUtils.haversineDistance(40.7128, -74.0060, 51.5074, -0.1278);
        assertTrue(distance > 5000000 && distance < 6000000);
    }

    @Test
    public void deviationRequiresTwoConsecutivePingsOverThreeHundredMetres() {
        OffRouteRule rule = new OffRouteRule();

        SessionContext context = SessionContext.builder()
                .expectedRoute(List.of(new double[]{0.0, 0.0}))
                .consecutiveOffRouteCount(0)
                .build();

        LocationPing ping = LocationPing.builder()
                .lat(0.01) // Approx 1.1km away
                .lng(0.0)
                .sessionContext(context)
                .build();

        assertTrue(rule.evaluate(ping).isEmpty(), "A first off-route ping must not alert");
        context.setConsecutiveOffRouteCount(1);
        Optional<AnomalyResult> result = rule.evaluate(ping);
        assertTrue(result.isPresent(), "The second consecutive off-route ping must alert");
        assertEquals("route_deviation", result.get().getAlertType());
    }

    @Test
    public void silenceUsesFiveMinutesNormallyAndThreeMinutesForIosPwa() {
        LossOfSignalScanner rule = new LossOfSignalScanner(null, FIXED_CLOCK);
        SessionContext context = SessionContext.builder().lastPingAt(NOW - 299).clientPlatform("android").build();

        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());
        context.setLastPingAt(NOW - 300);
        assertEquals("ping_silence", rule.evaluate(context, "session1", "user1").orElseThrow().getAlertType());

        context.setClientPlatform("ios_pwa");
        context.setLastPingAt(NOW - 179);
        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());
        context.setLastPingAt(NOW - 180);
        assertTrue(rule.evaluate(context, "session1", "user1").isPresent());
    }

    @Test
    public void silenceIsSuppressedDuringSnoozeAndKnownStops() {
        LossOfSignalScanner rule = new LossOfSignalScanner(null, FIXED_CLOCK);
        SessionContext context = SessionContext.builder().lastPingAt(NOW - 900).isSnoozed(true).build();
        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());

        context.setSnoozed(false);
        context.setAtKnownStop(true);
        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());
    }

    @Test
    public void prolongedStopTriggersAtTenMinutesAndSkipsKnownStops() {
        ProlongedStopRule rule = new ProlongedStopRule();
        LocationPing previous = LocationPing.builder().lat(12.0).lng(77.0).timestamp(NOW - 600).build();
        SessionContext context = SessionContext.builder()
                .lastPing(previous)
                .stationarySince(NOW - 599)
                .knownStops(List.of())
                .build();
        LocationPing current = LocationPing.builder()
                .lat(12.0).lng(77.0).speed(0.0).timestamp(NOW).sessionContext(context).build();

        assertTrue(rule.evaluate(current).isEmpty());
        context.setStationarySince(NOW - 600);
        assertEquals("speed_anomaly", rule.evaluate(current).orElseThrow().getAlertType());

        context.setKnownStops(List.of(new double[]{12.0, 77.0}));
        assertTrue(rule.evaluate(current).isEmpty());
    }

    @Test
    public void lateArrivalTriggersAtTenMinutesAndSkipsSnooze() {
        LateArrivalRule rule = new LateArrivalRule(FIXED_CLOCK);

        SessionContext context = SessionContext.builder()
                .expectedEndAt(NOW - 599)
                .build();

        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());
        context.setExpectedEndAt(NOW - 600);
        Optional<AnomalyResult> result = rule.evaluate(context, "session1", "user1");
        assertTrue(result.isPresent());
        assertEquals("late_arrival", result.get().getAlertType());

        context.setSnoozed(true);
        assertTrue(rule.evaluate(context, "session1", "user1").isEmpty());
    }
}
