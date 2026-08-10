-- V7__seed_default_rules.sql
-- Default detection rules — one per AnomalyType.

INSERT INTO rules (name, anomaly_type, conditions, severity, cooldown_seconds, priority) VALUES

('Route Deviation Detector',
 'ROUTE_DEVIATION',
 '[{"field":"metadata.deviationMeters","operator":"gt","value":500}]',
 'HIGH', 120, 10),

('Unusual Speed Detector',
 'UNUSUAL_SPEED',
 '[{"field":"metadata.speedKmh","operator":"gt","value":150}]',
 'HIGH', 60, 10),

('Geofence Breach Detector',
 'GEOFENCE_BREACH',
 '[{"field":"metadata.geofenceBreached","operator":"eq","value":true}]',
 'CRITICAL', 30, 1),

('SOS Triggered Detector',
 'SOS_TRIGGERED',
 '[{"field":"metadata.sosTriggered","operator":"eq","value":true}]',
 'CRITICAL', 0, 1),

('Inactivity Timeout Detector',
 'INACTIVITY_TIMEOUT',
 '[{"field":"metadata.secondsSinceLastPing","operator":"gt","value":600}]',
 'MEDIUM', 300, 20),

('Sensor Spike Detector',
 'SENSOR_SPIKE',
 '[{"field":"metadata.sensorDelta","operator":"gt","value":500}]',
 'MEDIUM', 60, 30),

('Behavioral Outlier Detector',
 'BEHAVIORAL_OUTLIER',
 '[{"field":"metadata.behaviorScore","operator":"gt","value":0.85}]',
 'MEDIUM', 180, 40),

('Repeated Location Loop Detector',
 'REPEATED_LOCATION_LOOP',
 '[{"field":"metadata.loopCount","operator":"gte","value":3}]',
 'LOW', 600, 50),

('High Risk Zone Entry Detector',
 'HIGH_RISK_ZONE_ENTRY',
 '[{"field":"metadata.zoneRiskScore","operator":"gte","value":80}]',
 'HIGH', 120, 5),

('Signal Loss Detector',
 'SIGNAL_LOSS',
 '[{"field":"metadata.signalStrength","operator":"eq","value":0}]',
 'MEDIUM', 300, 25),

('Device Tampering Detector',
 'DEVICE_TAMPERING',
 '[{"field":"metadata.tamperingDetected","operator":"eq","value":true}]',
 'CRITICAL', 30, 2),

('Crowd Surge Detector',
 'CROWD_SURGE',
 '[{"field":"metadata.crowdDensity","operator":"gt","value":0.9}]',
 'HIGH', 300, 15)

ON CONFLICT (name) DO NOTHING;
