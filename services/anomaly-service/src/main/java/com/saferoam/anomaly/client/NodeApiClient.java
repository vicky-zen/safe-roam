package com.saferoam.anomaly.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.dto.AnomalyRequest;
import com.saferoam.anomaly.dto.SessionContext;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.time.Instant;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.Collections;
import java.util.List;

@Service
public class NodeApiClient {

    private static final Logger log = LoggerFactory.getLogger(NodeApiClient.class);

    @Value("${saferoam.api.url}")
    private String apiUrl;

    @Value("${saferoam.api.internal-hmac-secret}")
    private String hmacSecret;

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper;

    public NodeApiClient() {
        this.restTemplate = new RestTemplate();
        this.objectMapper = new ObjectMapper();
    }

    public void triggerAnomaly(AnomalyRequest request) {
        try {
            String url = apiUrl + "/internal/anomaly";
            String jsonBody = objectMapper.writeValueAsString(request);
            
            long timestamp = Instant.now().getEpochSecond();
            String path = "/internal/anomaly";
            String message = timestamp + "\nPOST\n" + path + "\n" + jsonBody;
            
            String signature = calculateHmacSha256(message, hmacSecret);

            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            headers.set("x-internal-timestamp", String.valueOf(timestamp));
            headers.set("x-internal-signature", signature);

            HttpEntity<String> entity = new HttpEntity<>(jsonBody, headers);
            
            restTemplate.postForEntity(url, entity, String.class);
            log.info("Triggered anomaly callback for type {}", request.getAlertType());
        } catch (Exception e) {
            throw new IllegalStateException("Node anomaly callback failed", e);
        }
    }

    private String calculateHmacSha256(String data, String key) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        SecretKeySpec secretKeySpec = new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        mac.init(secretKeySpec);
        byte[] hmacBytes = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(hmacBytes);
    }

    public List<SessionContext> fetchActiveSessions() {
        try {
            String path = "/internal/sessions/active";
            String url = apiUrl + path;
            long timestamp = Instant.now().getEpochSecond();
            String message = timestamp + "\nGET\n" + path + "\n";
            String signature = calculateHmacSha256(message, hmacSecret);

            HttpHeaders headers = new HttpHeaders();
            headers.set("x-internal-timestamp", String.valueOf(timestamp));
            headers.set("x-internal-signature", signature);

            HttpEntity<Void> entity = new HttpEntity<>(headers);

            org.springframework.http.ResponseEntity<String> response =
                restTemplate.exchange(url, org.springframework.http.HttpMethod.GET, entity, String.class);

            if (response.getBody() != null) {
                return parseActiveSessionsResponse(response.getBody());
            }
            return Collections.emptyList();
        } catch (Exception e) {
            throw new IllegalStateException("Fetching active sessions from Node failed", e);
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
