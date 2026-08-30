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
 * SECURITY: The service will refuse to start if the default placeholder key
 * is still in use outside of dev/local profiles. Rotate the key by setting
 * SERVICE_API_KEY in your CI/CD secrets manager.
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "anomaly.security.legacy-api-key-enabled", havingValue = "true")
public class ApiKeyValidator {

    private static final String DEFAULT_KEY = "dev-api-key-change-in-production";
    private static final List<String> SAFE_PROFILES = List.of("dev", "local", "test");

    /** Map of raw API-key → role. Injected via config or env vars. */
    private final Map<String, ServiceRole> keyRoleMap;
    private final Environment environment;

    public ApiKeyValidator(
            @Value("${anomaly.security.api-key}") String adminKey,
            Environment environment) {
        this.keyRoleMap = Map.of(adminKey, ServiceRole.ADMIN);
        this.environment = environment;
    }

    /**
     * Fail fast on startup if the default key is still in use outside dev/local.
     * This prevents silent production deployments with the publicly-known default key.
     */
    @PostConstruct
    public void validateKeyOnStartup() {
        String activeKey = keyRoleMap.entrySet().stream()
                .filter(e -> e.getValue() == ServiceRole.ADMIN)
                .map(Map.Entry::getKey)
                .findFirst()
                .orElse(DEFAULT_KEY);

        if (DEFAULT_KEY.equals(activeKey)) {
            List<String> activeProfiles = Arrays.asList(environment.getActiveProfiles());
            boolean isSafeProfile = activeProfiles.stream()
                    .anyMatch(p -> SAFE_PROFILES.stream().anyMatch(p::equalsIgnoreCase));

            if (!isSafeProfile) {
                throw new IllegalStateException(
                    "[SECURITY] anomaly.security.api-key is still set to the default placeholder value. " +
                    "Set SERVICE_API_KEY to a strong random secret in your deployment environment. " +
                    "Generate one with: openssl rand -hex 32"
                );
            }
            log.warn("[SECURITY] Using default dev API key. This is only acceptable in dev/local profiles.");
        }
    }

    /**
     * @param rawKey the value of the X-Service-Key header
     * @return the resolved role, or empty if the key is unknown
     */
    public Optional<ServiceRole> validate(String rawKey) {
        return Optional.ofNullable(keyRoleMap.get(rawKey));
    }
}
