package com.saferoam.anomaly.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

/**
 * Spring Security configuration for the private Anomaly Intelligence Service.
 *
 * This service is strictly internal (never routed publicly via api-gateway).
 * All non-probe endpoints require valid internal HMAC-SHA256 authentication
 * ({@code ROLE_INTERNAL_SERVICE}) verified by {@link HmacAuthFilter}.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity(prePostEnabled = true)
public class SecurityConfig {

    private final HmacAuthFilter hmacAuthFilter;

    public SecurityConfig(HmacAuthFilter hmacAuthFilter) {
        this.hmacAuthFilter = hmacAuthFilter;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .addFilterBefore(hmacAuthFilter, UsernamePasswordAuthenticationFilter.class)
            .authorizeHttpRequests(auth -> auth
                // ── Cluster-internal health & metrics probes ─────────────────
                .requestMatchers(
                    "/health",
                    "/health/**",
                    "/v1/health",
                    "/info",
                    "/prometheus",
                    "/metrics",
                    "/actuator/health",
                    "/actuator/health/**",
                    "/actuator/info",
                    "/actuator/prometheus"
                ).permitAll()

                // ── Internal ingestion & ML endpoints ────────────────────────
                .requestMatchers("/api/pings").hasAnyRole("INTERNAL_SERVICE", "ADMIN")
                .requestMatchers("/v1/**").hasAnyRole("INTERNAL_SERVICE", "ADMIN")

                // ── Internal API & OpenAPI docs (authenticated only) ─────────
                .requestMatchers("/api/v1/**", "/swagger-ui/**", "/swagger-ui.html", "/api-docs/**")
                    .hasAnyRole("INTERNAL_SERVICE", "ADMIN", "RESPONDER")

                // ── Deny everything else unless authenticated ────────────────
                .anyRequest().authenticated()
            )
            .exceptionHandling(ex -> ex
                .authenticationEntryPoint((request, response, authException) -> {
                    response.setContentType("application/json");
                    response.setStatus(401);
                    response.getWriter().write(
                        "{\"success\":false,\"status\":401,\"message\":\"Valid internal HMAC authentication required.\"}"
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
