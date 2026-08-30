package com.saferoam.anomaly.webhook;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

/**
 * HMAC-SHA256 signer for webhook payloads.
 * Produces a hex-encoded signature placed in the X-Signature header.
 */
public final class HmacSigner {

    private static final String ALGORITHM = "HmacSHA256";

    private HmacSigner() {}

    /**
     * @param secret  the webhook's signing secret
     * @param payload the raw JSON payload string
     * @return hex-encoded HMAC-SHA256 signature, prefixed with "sha256="
     */
    public static String sign(String secret, String payload) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("HMAC secret must not be blank");
        }
        if (payload == null) {
            throw new IllegalArgumentException("HMAC payload must not be null");
        }
        try {
            Mac mac = Mac.getInstance(ALGORITHM);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), ALGORITHM));
            byte[] hash = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            return "sha256=" + HexFormat.of().formatHex(hash);
        } catch (Exception e) {
            throw new IllegalStateException("HMAC-SHA256 signing failed", e);
        }
    }

    /**
     * Constant-time comparison to prevent timing attacks.
     */
    public static boolean verify(String secret, String payload, String signature) {
        String expected = sign(secret, payload);
        if (expected.length() != signature.length()) return false;
        int diff = 0;
        for (int i = 0; i < expected.length(); i++) {
            diff |= expected.charAt(i) ^ signature.charAt(i);
        }
        return diff == 0;
    }
}
