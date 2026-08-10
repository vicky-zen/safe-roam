package com.saferoam.anomaly.security;

import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

/**
 * Spring Security configuration for the Anomaly Engine.
 *
 * Auth strategy: API key via X-Service-Key header, validated by ApiKeyAuthFilter.
 * The filter populates the Spring SecurityContext with ROLE_ADMIN (or other roles)
 * when a valid key is present.
 *
 * Protected routes:
 *  - POST  /api/pings      → ROLE_NODE_SERVICE or ROLE_ADMIN  (T03)
 *  - POST  /v1/detect      → ROLE_ADMIN                       (T04)
 *  - POST  /v1/batch-detect→ ROLE_ADMIN                       (T04)
 *  - GET   /v1/models      → ROLE_ADMIN                       (T04)
 *  - POST  /v1/models/train→ ROLE_ADMIN (model-poisoning risk)(T04)
 *  - GET   /v1/models/**   → ROLE_ADMIN                       (T04)
 *  - GET   /v1/alerts      → ROLE_ADMIN                       (T04)
 *  - POST  /v1/feedback    → ROLE_ADMIN                       (T04)
 *
 * Public routes (no key required):
 *  - /v1/health, /actuator/**, /swagger-ui/**, /api-docs/**
 *  - /api/v1/anomalies/**, /api/v1/rules/**, /api/v1/webhooks/**,
 *    /api/v1/entities/** (these rely on @PreAuthorize in their controllers)
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity(prePostEnabled = true)
public class SecurityConfig {

    private final ApiKeyAuthFilter apiKeyAuthFilter;

    public SecurityConfig(ApiKeyAuthFilter apiKeyAuthFilter) {
        this.apiKeyAuthFilter = apiKeyAuthFilter;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            // Stateless REST API — no session, no CSRF
            .csrf(csrf -> csrf.disable())
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))

            // Install API key filter before the standard auth filter
            .addFilterBefore(apiKeyAuthFilter, UsernamePasswordAuthenticationFilter.class)

            .authorizeHttpRequests(auth -> auth
                // ── Public / infrastructure endpoints ──────────────────────
                .requestMatchers(
                    "/v1/health",
                    "/actuator/**",
                    "/swagger-ui/**",
                    "/swagger-ui.html",
                    "/api-docs/**"
                ).permitAll()

                // ── Ping ingestion: requires a service API key (T03) ───────
                // The ApiKeyAuthFilter grants ROLE_ADMIN for the configured key.
                // Add a dedicated ROLE_NODE_SERVICE key in ApiKeyValidator if
                // you want finer-grained separation between services.
                .requestMatchers("/api/pings").hasRole("ADMIN")

                // ── Platform / ML endpoints: admin API key required (T04) ──
                .requestMatchers("/v1/**").hasRole("ADMIN")

                // ── Named API routes: access controlled by @PreAuthorize ───
                // Allow through here; controllers enforce their own roles.
                .requestMatchers("/api/v1/**").authenticated()

                // ── Deny all other unauthenticated requests ─────────────────
                .anyRequest().authenticated()
            )

            // Return 401 JSON instead of a redirect for unauthenticated requests
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setContentType("application/json");
                    response.setStatus(401);
                    response.getWriter().write(
                        "{\"success\":false,\"status\":401,\"message\":\"API key required. Provide a valid X-Service-Key header.\"}"
                    );
                })
                .accessDeniedHandler((request, response, accessDeniedException) -> {
                    response.setContentType("application/json");
                    response.setStatus(403);
                    response.getWriter().write(
                        "{\"success\":false,\"status\":403,\"message\":\"Insufficient permissions for this operation.\"}"
                    );
                })
            );

        return http.build();
    }
}
