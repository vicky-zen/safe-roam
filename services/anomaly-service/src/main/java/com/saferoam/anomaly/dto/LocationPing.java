package com.saferoam.anomaly.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LocationPing {
    private String id;
    private String sessionId;
    private String userId;
    private Double lat;
    private Double lng;
    private Double accuracy;
    private Double heading;
    private Double speed;
    private Long timestamp;
    private SessionContext sessionContext;
}
