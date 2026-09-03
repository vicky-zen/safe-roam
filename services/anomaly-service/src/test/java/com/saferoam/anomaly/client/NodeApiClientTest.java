package com.saferoam.anomaly.client;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class NodeApiClientTest {

    private final NodeApiClient client = new NodeApiClient();

    @Test
    void parsesCanonicalNodeResponseEnvelope() throws Exception {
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
                  "isSnoozed": false,
                  "atKnownStop": false,
                  "clientPlatform": "android"
                }
              ]
            }
            """);

        assertThat(sessions).hasSize(1);
        assertThat(sessions.get(0).getSessionId()).isEqualTo("session-1");
        assertThat(sessions.get(0).getClientPlatform()).isEqualTo("android");
    }

    @Test
    void rejectsNonCanonicalBareArrayResponse() {
        assertThatThrownBy(() -> client.parseActiveSessionsResponse("[]"))
            .isInstanceOf(IllegalStateException.class)
            .hasMessageContaining("array data field");
    }
}
