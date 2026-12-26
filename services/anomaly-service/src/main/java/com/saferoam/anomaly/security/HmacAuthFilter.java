package com.saferoam.anomaly.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;

@Component
public class HmacAuthFilter extends OncePerRequestFilter {
    private static final long MAX_SKEW_SECONDS = 30;
    private static final int MAX_BODY_BYTES = 262_144;
    private static final int SHA256_HEX_LENGTH = 64;
    private static final HexFormat HEX = HexFormat.of();

    private final byte[] secret;
    private final StringRedisTemplate redisTemplate;

    public HmacAuthFilter(
            @Value("${saferoam.api.internal-hmac-secret}") String secret,
            StringRedisTemplate redisTemplate) {
        if (secret == null || secret.length() < 32) {
            throw new IllegalStateException("INTERNAL_HMAC_SECRET must be at least 32 characters");
        }
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.redisTemplate = redisTemplate;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health")
                || path.startsWith("/health/")
                || path.equals("/v1/health")
                || path.equals("/info")
                || path.equals("/prometheus")
                || path.equals("/metrics")
                || path.equals("/actuator/health")
                || path.startsWith("/actuator/health/")
                || path.equals("/actuator/info")
                || path.equals("/actuator/prometheus");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws IOException, jakarta.servlet.ServletException {
        String timestamp = request.getHeader("x-internal-timestamp");
        String signature = request.getHeader("x-internal-signature");

        if (timestamp == null || timestamp.isBlank()
                || signature == null || signature.length() != SHA256_HEX_LENGTH) {
            writeUnauthorized(response);
            return;
        }

        final long seconds;
        final byte[] received;
        try {
            seconds = Long.parseLong(timestamp.trim());
            if (Math.abs(Instant.now().getEpochSecond() - seconds) > MAX_SKEW_SECONDS) {
                writeUnauthorized(response);
                return;
            }
            received = HEX.parseHex(signature.trim());
        } catch (IllegalArgumentException e) {
            writeUnauthorized(response);
            return;
        }

        byte[] body;
        try {
            body = readBoundedBody(request.getInputStream());
        } catch (PayloadTooLargeException e) {
            response.setStatus(HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE);
            response.setContentType("application/json");
            response.getWriter().write("{\"success\":false,\"status\":413,\"message\":\"Request body exceeds limit\"}");
            return;
        }

        try {
            String target = request.getRequestURI();
            String queryString = request.getQueryString();
            if (queryString != null && !queryString.isEmpty()) {
                target = target + "?" + queryString;
            }
            String message = timestamp.trim() + "\n" + request.getMethod() + "\n" + target + "\n"
                    + new String(body, StandardCharsets.UTF_8);
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] expected = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
            if (!MessageDigest.isEqual(expected, received)) {
                writeUnauthorized(response);
                return;
            }
            String replayKey = "hmac:replay:" + timestamp.trim() + ":" + signature.trim().toLowerCase();
            Boolean accepted = redisTemplate.opsForValue().setIfAbsent(
                    replayKey,
                    "1",
                    Duration.ofSeconds(MAX_SKEW_SECONDS * 2));
            if (!Boolean.TRUE.equals(accepted)) {
                writeUnauthorized(response);
                return;
            }
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(
                            "saferoam-internal",
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_INTERNAL_SERVICE"))));
        } catch (Exception error) {
            writeUnauthorized(response);
            return;
        }
        chain.doFilter(new CachedRequest(request, body), response);
    }

    private static byte[] readBoundedBody(InputStream input) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > MAX_BODY_BYTES) {
                throw new PayloadTooLargeException();
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    private static void writeUnauthorized(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json");
        response.getWriter().write("{\"success\":false,\"status\":401,\"message\":\"Invalid internal signature\"}");
    }

    private static final class PayloadTooLargeException extends RuntimeException {}

    private static final class CachedRequest extends HttpServletRequestWrapper {
        private final byte[] body;

        private CachedRequest(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream input = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return input.read(); }
                @Override public boolean isFinished() { return input.available() == 0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) { }
            };
        }

        @Override
        public BufferedReader getReader() {
            return new BufferedReader(new InputStreamReader(getInputStream(), StandardCharsets.UTF_8));
        }
    }
}
