package com.saferoam.anomaly.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.dto.AnomalyRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.time.Instant;

@Service
public class NodeApiClient {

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
            System.out.println("Triggered anomaly: " + request.getAlertType());
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private String calculateHmacSha256(String data, String key) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        SecretKeySpec secretKeySpec = new SecretKeySpec(key.getBytes(), "HmacSHA256");
        mac.init(secretKeySpec);
        byte[] hmacBytes = mac.doFinal(data.getBytes());
        StringBuilder sb = new StringBuilder();
        for (byte b : hmacBytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    public java.util.List<com.saferoam.anomaly.dto.SessionContext> fetchActiveSessions() {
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

            org.springframework.http.ResponseEntity<com.saferoam.anomaly.dto.SessionContext[]> response = 
                restTemplate.exchange(url, org.springframework.http.HttpMethod.GET, entity, com.saferoam.anomaly.dto.SessionContext[].class);

            if (response.getBody() != null) {
                return java.util.Arrays.asList(response.getBody());
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
        return java.util.Collections.emptyList();
    }
}
