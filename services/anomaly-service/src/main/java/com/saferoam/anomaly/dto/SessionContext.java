package com.saferoam.anomaly.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SessionContext {
    private String sessionId;
    private String userId;
    private List<double[]> expectedRoute; // List of [lat, lng]
    private List<double[]> knownStops;    // List of [lat, lng]
    private int consecutiveOffRouteCount; // Number of consecutive pings this session has been off route
    private Long expectedEndAt;           // Epoch timestamp
    private Long lastPingAt;              // Epoch timestamp of the previous ping
    private LocationPing lastPing;        // Previous ping data
    private Long stationarySince;         // Epoch timestamp when the user first stopped moving
    @JsonProperty("isSnoozed")
    @JsonAlias("snoozed")
    private boolean isSnoozed;            // If the user has snoozed alerts
    private boolean atKnownStop;
    private String clientPlatform;
}
