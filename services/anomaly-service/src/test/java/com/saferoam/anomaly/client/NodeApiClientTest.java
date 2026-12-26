package com.saferoam.anomaly.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.saferoam.anomaly.dto.AnomalyRequest;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.headerDoesNotExist;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class NodeApiClientTest {

    private static final String TOKEN = "test-only-internal-service-token-at-least-32-bytes";
    private final NodeApiClient client = new NodeApiClient();

    @Test
    void parsesCanonicalNodeResponseEnvelopeAndBothSnoozeAliases() throws Exception {
        var sessions = client.parseActiveSessionsResponse("""
            {
              "success": true,
              "status": 200,
              "data": [
                {
                  "sessionId": "session-1",
                  "userId": "user-1",
                  "expectedRoute": [[12.9716, 77.5946]],
                  "knownStops": [],
                  "consecutiveOffRouteCount": 0,
                  "expectedEndAt": 1788406800,
                  "lastPingAt": 1788403200,
                  "isSnoozed": true,
                  "atKnownStop": false,
                  "clientPlatform": "android"
                },
                {
                  "sessionId": "session-2",
                  "userId": "user-2",
                  "snoozed": true,
                  "atKnownStop": false,
                  "clientPlatform": "ios_pwa"
                }
              ]
            }
            """);

        assertThat(sessions).hasSize(2);
        assertThat(sessions.get(0).getSessionId()).isEqualTo("session-1");
        assertThat(sessions.get(0).isSnoozed()).isTrue();
        assertThat(sessions.get(1).isSnoozed()).isTrue();
    }

    @Test
    void fetchesActiveSessionsFromJourneyInternalV1WithInternalToken() {
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        NodeApiClient configured = new NodeApiClient(
                "http://journey-service:4002/",
                "http://alerting-service:4003/",
                TOKEN,
                restTemplate,
                new ObjectMapper());

        server.expect(requestTo("http://journey-service:4002/internal/v1/sessions/active"))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header(NodeApiClient.INTERNAL_TOKEN_HEADER, TOKEN))
                .andExpect(headerDoesNotExist("x-internal-signature"))
                .andRespond(withSuccess("""
                    {"success":true,"data":[{"sessionId":"s-1","userId":"u-1","isSnoozed":false,"atKnownStop":false,"clientPlatform":"web"}]}
                    """, MediaType.APPLICATION_JSON));

        var sessions = configured.fetchActiveSessions();
        assertThat(sessions).hasSize(1);
        assertThat(sessions.get(0).getSessionId()).isEqualTo("s-1");
        server.verify();
    }

    @Test
    void triggersAlertOnAlertingInternalV1WithInternalToken() {
        RestTemplate restTemplate = new RestTemplate();
        MockRestServiceServer server = MockRestServiceServer.bindTo(restTemplate).build();
        NodeApiClient configured = new NodeApiClient(
                "http://journey-service:4002",
                "http://alerting-service:4003",
                TOKEN,
                restTemplate,
                new ObjectMapper());

        server.expect(requestTo("http://alerting-service:4003/internal/v1/alerts/trigger"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header(NodeApiClient.INTERNAL_TOKEN_HEADER, TOKEN))
                .andExpect(headerDoesNotExist("x-internal-signature"))
                .andExpect(jsonPath("$.userId").value("u-1"))
                .andExpect(jsonPath("$.sessionId").value("s-1"))
                .andExpect(jsonPath("$.alertType").value("ping_silence"))
                .andExpect(jsonPath("$.severity").value("medium"))
                .andExpect(jsonPath("$.idempotencyKey").value("s-1:ping_silence:10"))
                .andRespond(withSuccess("{\"success\":true,\"data\":{\"alertId\":\"a-1\"}}", MediaType.APPLICATION_JSON));

        configured.triggerAnomaly(AnomalyRequest.builder()
                .sessionId("s-1")
                .userId("u-1")
                .alertType("ping_silence")
                .severity("medium")
                .severityScore(60)
                .lastLat(12.9716)
                .lastLng(77.5946)
                .idempotencyKey("s-1:ping_silence:10")
                .build());

        server.verify();
    }

    @Test
    void failsClosedWhenInternalServiceTokenMissingOrTooShort() {
        NodeApiClient shortTokenClient = new NodeApiClient(
                "http://journey-service:4002",
                "http://alerting-service:4003",
                "too-short",
                new RestTemplate(),
                new ObjectMapper());

        assertThatThrownBy(shortTokenClient::fetchActiveSessions)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("INTERNAL_SERVICE_TOKEN");
    }

    @Test
    void rejectsNonCanonicalBareArrayResponse() {
        assertThatThrownBy(() -> client.parseActiveSessionsResponse("[]"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("array data field");
    }
}
