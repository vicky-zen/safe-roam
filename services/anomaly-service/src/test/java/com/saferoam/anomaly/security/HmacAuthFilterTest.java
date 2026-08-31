package com.saferoam.anomaly.security;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class HmacAuthFilterTest {
    private static final String SECRET = "test-hmac-secret-that-is-at-least-32-bytes";

    private StringRedisTemplate redisTemplate;
    private ValueOperations<String, String> values;
    private HmacAuthFilter filter;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUp() {
        redisTemplate = mock(StringRedisTemplate.class);
        values = mock(ValueOperations.class);
        when(redisTemplate.opsForValue()).thenReturn(values);
        filter = new HmacAuthFilter(SECRET, redisTemplate);
    }

    @Test
    void acceptsValidSignedRawBodyAndStoresReplayMarker() throws Exception {
        String body = "{\"sessionId\":\"session-1\"}";
        long timestamp = Instant.now().getEpochSecond();
        MockHttpServletRequest request = signedRequest(timestamp, body);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);
        when(values.setIfAbsent(anyString(), eq("1"), eq(Duration.ofSeconds(60)))).thenReturn(true);

        filter.doFilter(request, response, chain);

        verify(chain).doFilter(org.mockito.ArgumentMatchers.any(), eq(response));
        verify(values).setIfAbsent(anyString(), eq("1"), eq(Duration.ofSeconds(60)));
        assertThat(response.getStatus()).isEqualTo(200);
    }

    @Test
    void rejectsAReplayAcrossInstancesThroughRedis() throws Exception {
        String body = "{}";
        long timestamp = Instant.now().getEpochSecond();
        MockHttpServletRequest request = signedRequest(timestamp, body);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);
        when(values.setIfAbsent(anyString(), eq("1"), eq(Duration.ofSeconds(60)))).thenReturn(false);

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        verify(chain, never()).doFilter(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void rejectsTimestampOutsideThirtySecondWindowBeforeRedis() throws Exception {
        String body = "{}";
        long timestamp = Instant.now().minusSeconds(31).getEpochSecond();
        MockHttpServletRequest request = signedRequest(timestamp, body);
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain chain = mock(FilterChain.class);

        filter.doFilter(request, response, chain);

        assertThat(response.getStatus()).isEqualTo(401);
        verify(redisTemplate, never()).opsForValue();
        verify(chain, never()).doFilter(org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any());
    }

    private MockHttpServletRequest signedRequest(long timestamp, String body) throws Exception {
        String path = "/api/v1/anomalies/evaluate";
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setContentType("application/json");
        request.setContent(body.getBytes(StandardCharsets.UTF_8));
        request.addHeader("x-internal-timestamp", String.valueOf(timestamp));
        request.addHeader("x-internal-signature", sign(timestamp, "POST", path, body));
        return request;
    }

    private String sign(long timestamp, String method, String path, String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] digest = mac.doFinal((timestamp + "\n" + method + "\n" + path + "\n" + body)
                .getBytes(StandardCharsets.UTF_8));
        return HexFormat.of().formatHex(digest);
    }
}
