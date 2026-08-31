package com.saferoam.anomaly.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

@Component
public class HmacAuthFilter extends OncePerRequestFilter {
    private static final long MAX_SKEW_SECONDS = 30;
    private final byte[] secret;
    private final StringRedisTemplate redisTemplate;

    public HmacAuthFilter(
            @Value("${saferoam.api.internal-hmac-secret}") String secret,
            StringRedisTemplate redisTemplate) {
        if (secret == null || secret.length() < 32) throw new IllegalStateException("INTERNAL_HMAC_SECRET must be at least 32 characters");
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        this.redisTemplate = redisTemplate;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return path.equals("/health") || path.startsWith("/health/") || path.equals("/info") || path.startsWith("/actuator/") || path.equals("/metrics");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, jakarta.servlet.ServletException {
        byte[] body = request.getInputStream().readAllBytes();
        String timestamp = request.getHeader("x-internal-timestamp");
        String signature = request.getHeader("x-internal-signature");
        try {
            long seconds = Long.parseLong(timestamp);
            if (Math.abs(Instant.now().getEpochSecond() - seconds) > MAX_SKEW_SECONDS) throw new SecurityException("timestamp skew");
            String message = timestamp + "\n" + request.getMethod() + "\n" + request.getRequestURI() + "\n" + new String(body, StandardCharsets.UTF_8);
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            byte[] expected = mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
            byte[] received = java.util.HexFormat.of().parseHex(signature);
            if (!MessageDigest.isEqual(expected, received)) throw new SecurityException("signature");
            String replayKey = "hmac:replay:" + timestamp + ":" + signature;
            Boolean accepted = redisTemplate.opsForValue().setIfAbsent(
                    replayKey,
                    "1",
                    Duration.ofSeconds(MAX_SKEW_SECONDS * 2));
            if (!Boolean.TRUE.equals(accepted)) throw new SecurityException("replay");
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("node-api", null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
        } catch (Exception error) {
            response.setStatus(401);
            response.setContentType("application/json");
            response.getWriter().write("{\"success\":false,\"status\":401,\"message\":\"Invalid internal signature\"}");
            return;
        }
        chain.doFilter(new CachedRequest(request, body), response);
    }

    private static final class CachedRequest extends HttpServletRequestWrapper {
        private final byte[] body;
        private CachedRequest(HttpServletRequest request, byte[] body) { super(request); this.body = body; }
        @Override public ServletInputStream getInputStream() {
            ByteArrayInputStream input = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return input.read(); }
                @Override public boolean isFinished() { return input.available() == 0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) { }
            };
        }
    }
}
