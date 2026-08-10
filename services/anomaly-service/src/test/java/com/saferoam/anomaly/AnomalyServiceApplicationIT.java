package com.saferoam.anomaly;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;

/**
 * Integration test — verifies the Spring application context loads correctly.
 * Uses Testcontainers (PostgreSQL + Redis) via the 'test' profile.
 */
@SpringBootTest
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "anomaly.ml.scoring.enabled=false",
        "spring.kafka.bootstrap-servers=localhost:19092", // embedded test broker
        "anomaly.security.api-key=test-api-key"
})
class AnomalyServiceApplicationIT {

    @Test
    void contextLoads() {
        // If the context loads without exceptions, this test passes.
    }
}
