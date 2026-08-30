package com.saferoam.anomaly.webhook;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class HmacSignerTest {

    private static final String SECRET = "super-secret-webhook-key-12345";
    private static final String PAYLOAD = "{\"anomalyId\":\"abc123\",\"type\":\"ROUTE_DEVIATION\"}";

    @Test
    void signProducesDeterministicSignature() {
        String sig1 = HmacSigner.sign(SECRET, PAYLOAD);
        String sig2 = HmacSigner.sign(SECRET, PAYLOAD);
        assertThat(sig1).isEqualTo(sig2);
    }

    @Test
    void signatureStartsWithSha256Prefix() {
        String sig = HmacSigner.sign(SECRET, PAYLOAD);
        assertThat(sig).startsWith("sha256=");
    }

    @Test
    void verifyReturnsTrueForValidSignature() {
        String sig = HmacSigner.sign(SECRET, PAYLOAD);
        assertThat(HmacSigner.verify(SECRET, PAYLOAD, sig)).isTrue();
    }

    @Test
    void verifyReturnsFalseForTamperedPayload() {
        String sig = HmacSigner.sign(SECRET, PAYLOAD);
        String tampered = PAYLOAD.replace("ROUTE_DEVIATION", "SOS_TRIGGERED");
        assertThat(HmacSigner.verify(SECRET, tampered, sig)).isFalse();
    }

    @Test
    void verifyReturnsFalseForWrongSecret() {
        String sig = HmacSigner.sign(SECRET, PAYLOAD);
        assertThat(HmacSigner.verify("wrong-secret", PAYLOAD, sig)).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"'a', 'b'", "'key', ''"})
    void signHandlesEdgeCases(String secret, String payload) {
        assertThat(HmacSigner.sign(secret, payload)).startsWith("sha256=");
    }

    @Test
    void signRejectsBlankSecret() {
        assertThatThrownBy(() -> HmacSigner.sign("", PAYLOAD))
            .isInstanceOf(IllegalArgumentException.class);
    }
}
