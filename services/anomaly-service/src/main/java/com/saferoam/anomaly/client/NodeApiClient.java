package com.saferoam.anomaly.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.dto.AnomalyRequest;
import com.saferoam.anomaly.dto.SessionContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Internal HTTP client for SafeRoam Node.js microservices.
 *
 * Routes:
 *   - GET  {journeyServiceUrl}/internal/v1/sessions/active
 *   - POST {alertingServiceUrl}/internal/v1/alerts/trigger
 *
 * Auth:
 *   - Sends {@code x-saferoam-internal-token} matching the Node services'
 *     {@code INTERNAL_SERVICE_TOKEN} verification in @saferoam/contracts.
 *   - Never routes through the public api-gateway (which blocks /internal/*).
 */
@Service
public class NodeApiClient {

    public static final String INTERNAL_TOKEN_HEADER = "x-saferoam-internal-token";
    public static final String ACTIVE_SESSIONS_PATH = "/internal/v1/sessions/active";
    public static final String TRIGGER_ALERT_PATH = "/internal/v1/alerts/trigger";
    private static final int MIN_SECRET_LENGTH = 32;
    private static final int CONNECT_TIMEOUT_MS = 3_000;
    private static final int READ_TIMEOUT_MS = 5_000;

    private static final Logger log = LoggerFactory.getLogger(NodeApiClient.class);

    private final String journeyServiceUrl;
    private final String alertingServiceUrl;
    private final String internalServiceToken;
    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    public NodeApiClient() {
        this("", "", "", defaultRestTemplate(), new ObjectMapper());
    }

    @Autowired
    public NodeApiClient(
            @Value("${saferoam.services.journey-url:http://localhost:4002}") String journeyServiceUrl,
            @Value("${saferoam.services.alerting-url:http://localhost:4003}") String alertingServiceUrl,
            @Value("${saferoam.api.internal-service-token:}") String internalServiceToken) {
        this(journeyServiceUrl, alertingServiceUrl, internalServiceToken, defaultRestTemplate(), new ObjectMapper());
    }

    NodeApiClient(
            String journeyServiceUrl,
            String alertingServiceUrl,
            String internalServiceToken,
            RestTemplate restTemplate,
            ObjectMapper objectMapper) {
        this.journeyServiceUrl = normalizeBaseUrl(journeyServiceUrl);
        this.alertingServiceUrl = normalizeBaseUrl(alertingServiceUrl);
        this.internalServiceToken = internalServiceToken == null ? "" : internalServiceToken.trim();
        this.restTemplate = restTemplate;
        this.objectMapper = objectMapper;
    }

    private static RestTemplate defaultRestTemplate() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(CONNECT_TIMEOUT_MS);
        factory.setReadTimeout(READ_TIMEOUT_MS);
        return new RestTemplate(factory);
    }

    private static String normalizeBaseUrl(String raw) {
        if (raw == null) {
            return "";
        }
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    private void requireConfigured(String baseUrl, String targetName) {
        if (baseUrl.isEmpty()) {
            throw new IllegalStateException(targetName + " URL is not configured");
        }
        if (internalServiceToken.length() < MIN_SECRET_LENGTH) {
            throw new IllegalStateException("INTERNAL_SERVICE_TOKEN must be at least 32 characters");
        }
    }

    public void triggerAnomaly(AnomalyRequest request) {
        requireConfigured(alertingServiceUrl, "alerting-service");
        if (request == null || request.getUserId() == null || request.getUserId().isBlank()
                || request.getAlertType() == null || request.getAlertType().isBlank()) {
            throw new IllegalArgumentException("AnomalyRequest must include non-empty userId and alertType");
        }
        try {
            String url = alertingServiceUrl + TRIGGER_ALERT_PATH;
            Map<String, Object> payload = new LinkedHashMap<>();
            if (request.getIdempotencyKey() != null && !request.getIdempotencyKey().isBlank()) {
                payload.put("idempotencyKey", request.getIdempotencyKey());
            }
            payload.put("userId", request.getUserId());
            payload.put("sessionId", request.getSessionId());
            payload.put("alertType", request.getAlertType());
            if (request.getSeverity() != null && !request.getSeverity().isBlank()) {
                payload.put("severity", request.getSeverity());
            }
            payload.put("lastLat", request.getLastLat());
            payload.put("lastLng", request.getLastLng());

            String jsonBody = objectMapper.writeValueAsString(payload);

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set(INTERNAL_TOKEN_HEADER, internalServiceToken);

            HttpEntity<String> entity = new HttpEntity<>(jsonBody, headers);
            ResponseEntity<String> response = restTemplate.postForEntity(url, entity, String.class);
            if (!response.getStatusCode().is2xxSuccessful()) {
                throw new IllegalStateException("alerting-service returned HTTP " + response.getStatusCode().value());
            }
            log.info("Triggered internal alert callback via {} for type {}", TRIGGER_ALERT_PATH, request.getAlertType());
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("alerting-service trigger callback failed", e);
        }
    }

    public List<SessionContext> fetchActiveSessions() {
        requireConfigured(journeyServiceUrl, "journey-service");
        try {
            String url = journeyServiceUrl + ACTIVE_SESSIONS_PATH;
            HttpHeaders headers = new HttpHeaders();
            headers.set(INTERNAL_TOKEN_HEADER, internalServiceToken);

            HttpEntity<Void> entity = new HttpEntity<>(headers);
            ResponseEntity<String> response =
                    restTemplate.exchange(url, HttpMethod.GET, entity, String.class);

            if (!response.getStatusCode().is2xxSuccessful()) {
                throw new IllegalStateException("journey-service returned HTTP " + response.getStatusCode().value());
            }
            if (response.getBody() != null) {
                return parseActiveSessionsResponse(response.getBody());
            }
            return Collections.emptyList();
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalStateException("Fetching active sessions from journey-service failed", e);
        }
    }

    List<SessionContext> parseActiveSessionsResponse(String jsonBody) throws Exception {
        JsonNode envelope = objectMapper.readTree(jsonBody);
        JsonNode data = envelope == null ? null : envelope.get("data");
        if (data == null || !data.isArray()) {
            throw new IllegalStateException("Node active-session response did not contain an array data field");
        }
        return objectMapper.readerForListOf(SessionContext.class).readValue(data);
    }
}
