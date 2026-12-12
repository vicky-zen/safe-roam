# `services/core-api` — Deprecated Legacy Monolith Reference

> **Status**: Deprecated (Strangler Fig Cutover Active)  
> **Replacement**: Independent domain microservices under `services/` routed through `services/api-gateway`.

`services/core-api` is retained strictly as a read-only reference during production traffic cutover to the decomposed Kubernetes microservices architecture. Do not add new endpoints or business capabilities here.

## Route Cutover Matrix

| Legacy Monolith Route Group | Target Microservice | Namespace | Database Ownership |
| :--- | :--- | :--- | :--- |
| `/api/v1/auth/*`, `/users/*`, `/contacts/*` | `services/identity-service` | `saferoam-core` | `identity_db` |
| `/api/v1/sessions/*`, `/checkins/*`, `/geocode/*` | `services/journey-service` | `saferoam-safety` | `journey_db` |
| `/api/v1/alerts/*`, `/notifications/*` | `services/alerting-service` | `saferoam-safety` | `alerting_db` |
| `/api/v1/zones/*` | `services/community-service` | `saferoam-core` | `community_db` |
| `/api/v1/evidence/*` | `services/evidence-service` | `saferoam-core` | `evidence_db` |
| `/api/v1/admin/*` | `services/operations-service` | `saferoam-ops` | `operations_db` |
| Edge routing, CSRF, rate limiting, circuit breakers | `services/api-gateway` | `saferoam-edge` | Redis (stateless) |
| Real-time passive anomaly evaluation | `services/anomaly-service` | `saferoam-safety` | Kafka / Redis |

## Decommissioning Checklist
1. Verify 100% Gateway API `HTTPRoute` traffic shifted to `api-gateway` in staging and production.
2. Confirm zero active consumers reading from legacy monolith tables.
3. Archive `services/core-api` after 30 days of zero production traffic.
