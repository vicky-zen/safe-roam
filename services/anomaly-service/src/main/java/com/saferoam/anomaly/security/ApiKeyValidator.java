package com.saferoam.anomaly.security;

import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Validates incoming API keys and resolves the associated ServiceRole.
 *
 * Compatibility adapter for explicitly enabled legacy deployments. Production
 * traffic uses HMAC authentication and never enables this component.
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "anomaly.security.legacy-api-key-enabled", havingValue = "true")
public class ApiKeyValidator {

    private static final List<String> SAFE_PROFILES = List.of("dev", "local", "test");

    /** Map of raw API-key → role. Injected via config or env vars. */
    private final Map<String, ServiceRole> keyRoleMap;
    private final Environment environment;

    public ApiKeyValidator(
            @Value("${anomaly.security.api-key:}") String adminKey,
            Environment environment) {
        if (adminKey == null || adminKey.length() < 32) {
            throw new IllegalStateException("Legacy API key must contain at least 32 characters when enabled");
        }
        this.keyRoleMap = Map.of(adminKey, ServiceRole.ADMIN);
        this.environment = environment;
    }

    /**
     * Prevent this compatibility path from being accidentally enabled in a
     * production profile. HMAC remains the only production authentication.
     */
    @PostConstruct
    public void validateKeyOnStartup() {
        String activeKey = keyRoleMap.entrySet().stream()
                .filter(e -> e.getValue() == ServiceRole.ADMIN)
                .map(Map.Entry::getKey)
                .findFirst()
                .orElseThrow();
        List<String> activeProfiles = Arrays.asList(environment.getActiveProfiles());
        boolean isSafeProfile = activeProfiles.stream()
                .anyMatch(p -> SAFE_PROFILES.stream().anyMatch(p::equalsIgnoreCase));
        if (!isSafeProfile) {
            throw new IllegalStateException("Legacy API-key authentication is restricted to dev, local, and test profiles");
        }
        log.warn("[SECURITY] Legacy API-key compatibility is enabled for a non-production profile (key length: {})", activeKey.length());
    }

    /**
     * @param rawKey the value of the X-Service-Key header
     * @return the resolved role, or empty if the key is unknown
     */
    public Optional<ServiceRole> validate(String rawKey) {
        return Optional.ofNullable(keyRoleMap.get(rawKey));
    }
}
