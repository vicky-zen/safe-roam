# 🛡️ SafeRoam — Project Audit & Improvement Analysis

| | |
|---|---|
| **Document type** | Comprehensive technical audit |
| **Scope** | Full monorepo |
| **Methodology** | Read-only architecture, functional, security, database, performance, QA and DevOps assessment |
| **Overall score** | **55 / 100** |
| **Classification** | Prototype-strong / pre-production |
| **Deployment decision** | ⛔ **NOT APPROVED** |

> [!CAUTION]
> **Do not deploy SafeRoam to production.** The core life-safety workflow (SOS → alert → contact notification) does not work end-to-end against the real backend.

**Severity legend:** 🔴 Critical · 🟠 High · 🟡 Medium

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Architecture Overview](#2-architecture-overview)
3. [Completion Status](#3-completion-status)
4. [Implemented Features](#4-implemented-features)
5. [Partially Implemented Features](#5-partially-implemented-features)
6. [Missing Features](#6-missing-features)
7. [Broken Components](#7-broken-components)
8. [Business Logic Issues](#8-business-logic-issues)
9. [Frontend & UI/UX Findings](#9-frontend--uiux-findings)
10. [Backend & API Findings](#10-backend--api-findings)
11. [Database Findings](#11-database-findings)
12. [Security Findings](#12-security-findings)
13. [Performance Issues](#13-performance-issues)
14. [Testing & QA Gaps](#14-testing--qa-gaps)
15. [Missing Data Fields](#15-missing-data-fields)
16. [Technical Debt](#16-technical-debt)
17. [Feature Recommendations](#17-feature-recommendations)
18. [Production Readiness](#18-production-readiness)
19. [Scorecard](#19-scorecard)
20. [Critical Issues Register](#20-critical-issues-register)
21. [Implementation Roadmap](#21-implementation-roadmap)
22. [Conclusion](#22-conclusion)

---

## 1. Executive Summary

SafeRoam is an ambitious, well-structured polyglot platform:

- React 19 PWA
- Angular 21 Admin Console
- Kotlin / Jetpack Compose Android app
- 7 Node.js / TypeScript services (API gateway plus 6 domain services)
- Java 21 / Spring Boot anomaly detection engine
- PostgreSQL, Redis, Kafka / Redpanda
- Kubernetes, Helm, Istio, OPA and Prometheus

### Genuine strengths

- Database-per-service isolation
- AES-256-GCM encryption for coordinates and evidence text
- Scrypt password hashing and SHA-256 token hashing
- Webhook private-network filtering
- Circuit-breaker and retry utilities
- OpenAPI 3.1 documentation
- Prometheus metrics and structured logging
- Kubernetes security hardening
- Polished PWA and Admin login interfaces

### Most important finding: the split-brain gap

The interactive preview (`apps/web-client/mock-api.ts`) is **significantly more complete than the real microservices** (`services/*`). Features that appear to work in preview mode are not necessarily operational in production.

| Measure | Estimate |
|---|---|
| Preview prototype completeness | ~85% |
| Production backend completeness | ~48% |
| Overall project completion | ~52% |
| Production-readiness score | **55 / 100** |

### Top blockers

| Severity | Blocker | Impact |
|---|---|---|
| 🔴 | PostgreSQL `pg` dependency missing | All 6 database-backed Node services can crash at startup |
| 🔴 | Identity database schema drift | MFA, role and duress persistence fail |
| 🔴 | Outbox relay never started | SOS and check-in events are not delivered |
| 🔴 | No real notification integrations | No SMS, email or FCM emergency dispatch |
| 🔴 | Evidence upload discards binary data | Photo and audio evidence silently lost |
| 🔴 | Admin backend contract mismatch | Admin Console cannot run against the real backend |
| 🔴 | Ephemeral cryptographic key fallbacks | Possible permanent loss of encrypted data |
| 🟠 | PQC missing from backend | Quantum encryption works only in preview |
| 🟠 | Java anomaly service integration broken | Cannot reliably communicate with Node services |
| 🟠 | CI/CD references deleted scripts | Build and deploy pipelines broken |
| 🟠 | Android API contract mismatch | More than 25 endpoints do not match the backend |
| 🟠 | In-memory rate limiting | Security controls bypassable across replicas |

---

## 2. Architecture Overview

### 2.1 Frontend applications

| Application | Technology | Responsibility |
|---|---|---|
| `apps/web-client` | React 19, Vite 6, Tailwind CSS v4, Leaflet | Personal safety PWA |
| `apps/web-admin` | Angular 21, PrimeNG 21, Chart.js, Leaflet | Operations and governance console |
| `apps/mobile-android` | Kotlin, Jetpack Compose, Retrofit, Room, Hilt | Android safety app |

### 2.2 Backend services

| Service | Port | Responsibility |
|---|---|---|
| `api-gateway` | 4000 | Routing, JWT verification, CORS, rate limiting, circuit breakers |
| `identity-service` | 4001 | Authentication, MFA, JWT, passwords, trusted contacts |
| `journey-service` | 4002 | Travel sessions, GPS pings, check-ins, SOS, tracking |
| `alerting-service` | 4003 | Alerts, acknowledgements, escalation |
| `community-service` | 4004 | Unsafe zones, reports, verification |
| `evidence-service` | 4005 | Encrypted evidence vault, media uploads |
| `operations-service` | 4006 | Audit logs, feature flags, webhooks, admin operations |
| `anomaly-service` | 8080 | Java anomaly detection and risk analysis |

### 2.3 Shared core and infrastructure

`packages/contracts` provides the HTTP microservice framework, PostgreSQL executor, migration runner, transactional outbox, JWT/HMAC/TOTP helpers, circuit breaker, metrics, shared contracts and error handling.

Infrastructure: Docker Compose, seven PostgreSQL databases, Redis, Kafka / Redpanda, Kubernetes, Helm, Istio, OPA, Prometheus and SLO manifests.

### 2.4 Where the SOS flow breaks

```mermaid
flowchart LR
    A[User triggers SOS] --> B[journey-service]
    B --> C[(Outbox table)]
    C -. "❌ relay never started" .-> D[alerting-service]
    D -. "❌ no providers" .-> E[SMS / Email / FCM]
    E -.-> F[Trusted contacts]
```

### 2.5 Structural assessment

| Dimension | Strength | Weakness |
|---|---|---|
| Service boundaries | Clear domain ownership, dedicated databases | Cross-service orchestration incomplete |
| Monorepo hygiene | Legacy monolith and unused packages removed | Mixed npm, Bun and pnpm tooling |
| Frontend modularity | Admin separates 20+ feature components | `App.tsx` is 3,603 lines; mock backend is 2,336 lines |
| Polyglot consistency | Shared OpenAPI 3.1 documentation | Four incompatible API contracts |
| Infrastructure | Enterprise Kubernetes and Helm foundations | Migrations and dependencies not fully integrated |

---

## 3. Completion Status

| Subsystem | Preview | Production | Weighted |
|---|---:|---:|---:|
| Auth, contacts and user profile | 90% | 62% | 68% |
| Journey tracking, pings, check-ins | 85% | 48% | 55% |
| Emergency SOS, alerting, external channels | 80% | 25% | 35% |
| Evidence vault and media storage | 85% | 35% | 45% |
| Post-quantum cryptography | 90% | 15% | 28% |
| Community unsafe zones | 90% | 78% | 80% |
| Admin Console and operations backend | 88% | 18% | 32% |
| Java anomaly engine and ML | N/A | 42% | 42% |
| Android client integration | N/A | 40% | 40% |
| DevOps, CI/CD, observability, testing | 65% | 45% | 50% |
| **Overall** | **~85%** | **~48%** | **~52%** |

**Biggest gaps:** PostgreSQL integration, event relay and Kafka, SMS/email/FCM delivery, durable object storage, Admin backend, Android API compatibility, backend PQC, CI/CD and database integration testing.

---

## 4. Implemented Features

Verified through source inspection and the available build and test checks.

### 4.1 Shared microservice framework

`packages/contracts/src/service-kit.ts`

- Health endpoints, including `/health/live` and `/health/ready`
- Prometheus `/metrics` and structured JSON logging
- W3C `traceparent` and `x-correlation-id` propagation
- Graceful shutdown
- Typed `DomainError` to HTTP mapping

### 4.2 Cryptographic primitives

`packages/contracts/src/security.ts`, `services/journey-service`, `services/evidence-service`

- `crypto.scryptSync` password hashing with random per-user salts
- Constant-time password comparison
- SHA-256 hashing of refresh and emergency response tokens
- AES-256-GCM with random IVs and authentication-tag verification
- RFC 6238 TOTP MFA with single-use recovery codes

### 4.3 API gateway

`services/api-gateway/src/app.ts`

- Request size limits and security response headers
- CORS allowlist and JWT validation
- External `/internal/*` blocking
- Upstream circuit breakers and route proxying

### 4.4 User-facing APIs

Verified against **in-memory** repositories via `tests/integration.test.mjs`:

- Registration, login, refresh rotation, logout, duress login
- Trusted contacts CRUD and reordering
- Travel sessions, GPS ping and batch ping, snooze and end
- Public tracking lookup
- Alert listing, resolution and public acknowledgement
- Unsafe zone reporting and voting
- Encrypted text evidence CRUD
- Audit log ingestion, feature flags, webhook CRUD

### 4.5 PWA (`apps/web-client`)

- Responsive mobile-first UI with authentication and Leaflet maps
- Journey controls, trusted contacts, check-ins, unsafe zones, alerts and safety tools
- PDF evidence export, public tracking and contact response views
- Client-side ML-KEM-768/1024 hybrid encryption module

### 4.6 Admin Console (`apps/web-admin`)

Command Center, Live Operations, Users, Journeys, Alerts, Zones, Escalations, Risk and Anomaly, Fraud, Incidents, Governance, Automations, Audit, Data Explorer, Security, Reports, Settings and Operations Copilot.

### 4.7 Infrastructure and documentation

- Helm templates, non-root containers, read-only root filesystem, dropped capabilities
- PodDisruptionBudget, HPA and KEDA manifests
- Kubernetes validation script, OpenAPI 3.1 specification, README

---

## 5. Partially Implemented Features

| Feature | Current state | Remaining gap |
|---|---|---|
| PostgreSQL persistence | Repositories and migrations exist | Missing `pg`, schema mismatches |
| Post-quantum cryptography | Client-side ML-KEM | No backend key management or decapsulation |
| MFA | Backend TOTP endpoints | No enrollment, challenge or recovery-code UI |
| Transactional outbox | Tables and worker abstraction | Worker never starts; no Node Kafka producer |
| Evidence media | Upload grant tokens | Binary files never stored |
| Java anomaly engine | Rules and scoring scaffolding | Stub ML, broken API integration, duplicate application classes |
| PWA offline | Basic service worker | No offline SOS queue or Background Sync |
| Admin integration | Rich frontend | Most backend endpoints missing |

---

## 6. Missing Features

### 6.1 Life-safety essentials

- SMS, SMTP/SendGrid email and Firebase Admin FCM delivery
- Automated emergency escalation
- Missed check-in expiration monitor
- Direct SOS-to-alert execution
- Durable notification delivery tracking
- Offline SOS and GPS ping synchronization
- Binary evidence storage

### 6.2 Backend and infrastructure

- Redis-backed rate limiting and account lockout
- Admin Backend-for-Frontend (BFF)
- Socket.IO or SSE server and WebSocket gateway proxy
- Geocoding and safe-routing proxies
- Automated Kubernetes database migration Job

### 6.3 Account and privacy

- `DELETE /users/me` and user data export
- Active device session listing and revocation
- `POST /auth/send-otp` and `POST /auth/verify-otp`
- Persistent notification, privacy and escalation preferences

### 6.4 Advanced capabilities

- Live audio/video emergency streaming and media archiving
- Real ML inference
- Tamper-evident audit logging
- Wearable and BLE panic triggers
- Regional emergency-services integration

---

## 7. Broken Components

| Component | Location | Confirmed failure |
|---|---|---|
| PostgreSQL boot | `packages/contracts/src/database.ts` | Missing `pg` causes `ERR_MODULE_NOT_FOUND` |
| Identity persistence | `identity-service` repositories and migrations | Queries reference missing columns |
| Java-to-Node integration | `NodeApiClient.java` | Gateway blocks the requested internal route |
| Spring Boot entrypoints | `services/anomaly-service` | Two `@SpringBootApplication` classes |
| Evidence upload | `evidence-service/src/app.ts` | Binary body discarded |
| Admin Live Operations | `operations-live.component.ts` | Socket.IO endpoint does not exist |
| GitHub Actions | `.github/workflows/ci.yml` | References deleted pnpm scripts and packages |
| Vercel deployment | `apps/*/vercel.json` | Invalid workspace commands |
| Android API | `SafeRoamApi.kt` | More than 25 endpoint mismatches |

---

## 8. Business Logic Issues

### 8.1 🔴 Manual SOS does not create an alert

`services/journey-service/src/application/journey.service.ts:234-263`

Manual SOS marks the session as alerted, inserts an outbox event and returns an `alertId`. The event is never relayed, so `alerting-service` never creates the alert.

**Impact:** The returned ID may not exist, and trusted contacts are not notified.

### 8.2 🟠 No single-active-journey rule

`journey.service.ts:57-112` allows multiple active journeys per user, leading to orphaned sessions and unreliable monitoring.

### 8.3 🟠 Duress salt is discarded

`identity-service/src/infrastructure/repositories.ts:127`: `updateDuressPassword` accepts `duressSalt` but does not save it. Duress verification can fail when the salt differs from the primary password salt.

### 8.4 🟡 Resolved alerts can be overwritten

`alerting.service.ts:99-127`: stale response tokens can modify resolved alerts.

### 8.5 🟡 Unbounded batch pings

`journey.service.ts:184-199`: no maximum batch size, sequential and repeated database operations, no transaction.

**Fix:** Limit to 100 pings per request and use transactional bulk processing.

### 8.6 Other issues

- `atKnownStop` is hardcoded to `false`
- Check-in deadlines accept invalid or past timestamps
- Contact ownership is not validated when creating check-ins
- No check-in expiration notifications
- Duress sessions do not trigger covert alerts

---

## 9. Frontend & UI/UX Findings

### 9.1 PWA

**Architecture**

- `App.tsx` (~3,603 lines) combines authentication, views, forms, maps, state and PDF export
- `mock-api.ts` is ~2,336 lines
- No route-level code splitting or React error boundaries
- `vite.config.ts` mounts `mockApiPlugin()` into the dev server, so preview and production need strict separation

**Missing MFA UI:** QR enrollment, TOTP verification, login challenge, recovery codes and account settings.

**Performance**

- Initial JavaScript bundle ~374 KB
- jsPDF and html2canvas add ~580 KB
- Login JPEG ~901 KB
- All screens load upfront

**Installability and offline**

- No 192×192, 512×512, maskable or Apple touch icons
- No Vite asset precaching
- No IndexedDB SOS queue, Background Sync or GPS replay

### 9.2 Admin Console

The console depends on about **68** `/api/admin/*` endpoints; `operations-service` implements **7**.

- **Missing:** admin login and session, user, journey, alert, zone, escalation and incident management, governance, reports, live operations, Socket.IO server
- **Build:** excluded from root npm workspaces, ~18 MB development build, inconsistent production optimization, deprecated dependencies
- **Testing:** zero `.spec.ts` files

### 9.3 Android

- More than 25 Retrofit endpoints do not match backend routes
- Geocoding and routing endpoints missing
- Several authentication paths differ
- Wrong instrumented-test package namespace

---

## 10. Backend & API Findings

### 10.1 Contract fragmentation

Four incompatible contracts exist:

1. Real microservices and API gateway
2. `apps/web-client/mock-api.ts`
3. Admin `admin.service.ts`
4. Android `SafeRoamApi.kt`

**Fix:** Make `docs/openapi/v1.yaml` the single source of truth, then generate typed clients and contract tests from it.

### 10.2 Missing pagination

`/sessions/history`, `/alerts`, `/evidence`, `/zones`, `/admin/audit-logs`

### 10.3 Input validation

Validation is ad hoc. Add Zod or TypeBox schemas, coordinate ranges, ISO timestamps, payload and string limits, and strict DTOs.

### 10.4 Process-local security state

The gateway rate limiter and identity login-failure tracking live in memory and must move to Redis.

### 10.5 Real-time limitations

The gateway uses HTTP fetch proxying and cannot handle WebSocket upgrades or the Socket.IO live operations connection.

---

## 11. Database Findings

| Service | Finding |
|---|---|
| All Node services with databases | Missing `pg`; insufficient pool controls |
| Identity | Missing role, duress salt and MFA columns |
| Journey | No active-session uniqueness constraint or deadline index |
| Alerting | No token expiration or escalation indexes |
| Community | No spatial indexes |
| Evidence | No object storage; expired upload grants not cleaned up |
| Anomaly | JPA projections reference legacy monolith tables |

### 11.1 Identity schema drift

| Migration defines | Queries also expect |
|---|---|
| `id`, `name`, `email`, `phone`, `salt`, `password_hash`, `duress_hash`, `fcm_token`, `created_at`, `updated_at` | `role`, `duress_salt`, `mfa_enabled`, `mfa_secret`, `mfa_recovery_hashes` |

A new immutable migration is required.

### 11.2 Recommended indexes

> [!NOTE]
> Adapt these to the actual table and index names before running them.

```sql
CREATE UNIQUE INDEX idx_one_active_session_per_user
ON travel_sessions (user_id)
WHERE status = 'active';

CREATE INDEX idx_checkins_status_deadline
ON checkins (status, deadline);

CREATE INDEX idx_alerts_escalation
ON alerts (status, escalation_level, created_at);

CREATE INDEX idx_unsafe_zones_coordinates
ON unsafe_zones (lat, lng);
```

### 11.3 Kubernetes migration gap

`dist/migrate.js` exists in service builds, but Helm does not run it. Add a pre-install/pre-upgrade migration Job or an equivalent controlled process.

---

## 12. Security Findings

### 12.1 🔴 Ephemeral cryptographic keys

**Affected:** `api-gateway/src/app.ts`, `identity-service/src/app.ts`, `evidence-service/src/app.ts`, `packages/contracts/src/security.ts`

Random keys are silently generated when `JWT_SIGNING_SECRET`, `INTERNAL_SERVICE_TOKEN` or `DATA_ENCRYPTION_KEY_BASE64` are missing.

**Impact:** Encrypted GPS and evidence data may be unrecoverable after restart; JWT and internal authentication may break across replicas.

**Fix:** Fail startup on missing or invalid secrets. Allow random fallbacks only in isolated tests.

### 12.2 🟠 Post-quantum guarantee not met

The PWA advertises quantum-resistant encryption, but `/api/crypto/pqc-key` and `/api/crypto/pqc-handshake` return 404 on the real backend, and sensitive evidence can silently fall back to another path.

**Fix:** Implement backend key management and decapsulation. Never show a quantum-encrypted status unless that workflow succeeded.

### 12.3 🟠 In-memory rate limiting

Bypassable across replicas. Use Redis-backed rate limiting and lockout.

### 12.4 🟠 MFA enforcement gap

Frontend integration is missing and administrator accounts are not consistently required to use MFA.

### 12.5 🟡 Emergency response tokens

No expiration; stale tokens can modify resolved alerts; terminal states not enforced.

### 12.6 🟡 Preview mock credentials

Credentials and handlers exist in `mock-api.ts`. Ensure they can never ship to staging or production.

### 12.7 Dependency audit (Bun)

| Application | Advisories |
|---|---|
| Root / web client | 2 (1 High, 1 Low) |
| Admin Console | 29 (21 High, 8 Moderate) |
| **Total** | **31** |

Affected families include `@grpc/grpc-js`, `tar`, `css-what`, `glob` and `minimatch`.

### 12.8 ✅ Verified strengths

- Parameterized SQL
- No dangerous `innerHTML`, `eval()` or Angular `bypassSecurityTrust*` usage detected
- Webhook SSRF protection and same-origin notification URL validation
- Non-root, read-only filesystem, dropped capabilities, `RuntimeDefault` seccomp, no service account token automount

---

## 13. Performance Issues

| Area | Problem | Improvement |
|---|---|---|
| GPS ingestion | Sequential writes | Transactional bulk inserts |
| List APIs | Unbounded queries | Cursor-based pagination |
| Profiles and sessions | Repeated reads, no cache | Redis caching with controlled invalidation |
| Unsafe zones | No spatial index | PostGIS or suitable spatial indexing |
| PWA | Large assets, eager loading | WebP/AVIF, lazy-load PDF libraries, route splitting |
| Admin | Unoptimized builds | Angular production builds, remove unused dependencies |

---

## 14. Testing & QA Gaps

| Layer | Current state | Gap |
|---|---|---|
| Node.js | 16/16 passing | In-memory repositories only |
| PWA | 0 test files | No component or E2E tests |
| Admin | 0 `.spec.ts` files | No guard, interceptor or workflow tests |
| Java | 7 JUnit files | Suite not executed |
| Android | 4 unit + 1 instrumented | Gradle suite not executed |
| PostgreSQL | 0 integration tests | Repository SQL unverified |
| Load | None | No GPS ingestion stress tests |
| Security | Limited | No DAST/SAST gates |

**Needed:** Testcontainers, migration tests, Vitest, React Testing Library, Angular unit tests, Playwright, k6, Maven and Gradle in CI, API contract validation.

### Critical end-to-end scenario

Run against real PostgreSQL, Redis, Kafka and object storage:

```mermaid
flowchart TD
    A[Registration] --> B[Authentication] --> C[Trusted contact setup]
    C --> D[Start journey] --> E[GPS ping ingestion] --> F[Manual SOS]
    F --> G[Alert creation] --> H[SMS / Email / FCM] --> I[Acknowledgement]
    I --> J[Resolution] --> K[Evidence upload] --> L[Encrypted retrieval]
```

---

## 15. Missing Data Fields

| Service | Missing fields or data |
|---|---|
| Identity | `role`, `duress_salt`, `mfa_enabled`, `mfa_secret`, `mfa_recovery_hashes`, `email_verified_at`, `phone_verified_at`, `locked_until`, `failed_login_attempts` |
| Journey | `ended_at`, origin coordinates, encrypted route breadcrumbs, known stops, check-in `notified_at` and `escalated_alert_id` |
| Alerting | `response_token_expires_at`, `acknowledged_by_contact_id`, `acknowledged_at`, `last_escalated_at`, `alert_deliveries` table |
| Evidence | `mime_type`, `file_size_bytes`, `sha256_checksum`, `pqc_key_id`, `pqc_encapsulated_key`, `storage_bucket` |
| Operations | `ip_address`, `user_agent`, `correlation_id`, `previous_hash` |

> **Note (Identity lockout design):** `failed_login_attempts` and `locked_until` are **not** stored as PostgreSQL columns; login lockout counters live in **Redis by design** (`RedisLoginLockoutStore` with Lua sliding-window scripts, falling back to `MemoryLoginLockoutStore` in development and test modes only). No audit scores were changed for this note.

`alert_deliveries` should track contact ID, channel, provider message ID, attempts, status, retry information, failure reason and timestamps. Hash-chaining is recommended for audit logs.

---

## 16. Technical Debt

### 16.1 Frontend monoliths

Decompose `App.tsx` and `mock-api.ts`. Suggested structure:

```text
apps/web-client/src/
├── app/            # router, providers, layouts
├── features/       # auth, journey, contacts, alerts, vault, community, settings
├── components/
├── hooks/
├── lib/
├── services/
├── types/
└── utils/
```

### 16.2 Package manager fragmentation

Root uses npm workspaces, Bun lockfiles exist, Admin is set up separately and excluded from workspaces, and CI and Vercel reference pnpm. **Standardize on one.**

### 16.3 Java anomaly service

Remove the duplicate entrypoint, fix internal authentication, replace legacy JPA projections with Kafka event-driven read models, and verify Maven packaging and tests.

### 16.4 API contracts

Generate TypeScript clients, Android Retrofit interfaces or DTOs, request/response types and contract tests from OpenAPI.

---

## 17. Feature Recommendations

### 17.1 Essential

| Feature | Scope |
|---|---|
| Multi-channel dispatch | Twilio SMS, SendGrid/SMTP, WhatsApp Business API, FCM; receipts, retries, fallback |
| Escalation engine | Missed check-in detection, configurable intervals, contact tiers, retries, history |
| Encrypted object storage | S3/GCS/MinIO, streaming, encryption at rest, MIME and magic-byte checks, SHA-256, signed URLs |
| Offline SOS | IndexedDB, Background Sync, persistent SOS and breadcrumb queues, auto-sync |

### 17.2 High priority

- Backend ML-KEM-768/1024 with key rotation
- Admin BFF and mandatory administrator MFA
- Redis-backed real-time events through Socket.IO or SSE
- Account security center, session revocation, data export and deletion

### 17.3 Reliability and UX

- **Silent duress alerting:** show a decoy interface and trigger a protected covert alert to designated contacts, with strict authorization and privacy controls
- **Safe routing:** server-side geocoding and routing combined with unsafe-zone data
- **Check-in nudges:** reminders before deadlines, configurable escalation after

### 17.4 Advanced

Live audio/video streaming, encrypted media archiving, ONNX anomaly inference, route-deviation and stationary detection, tamper-evident audit ledger.

### 17.5 Future expansion

Wear OS, Apple Watch, BLE buttons, campus portals, corporate commute monitoring, ride-hailing and India 112 / E911 integrations.

---

## 18. Production Readiness

| Gate | Status | Assessment |
|---|---|---|
| Node compilation | ✅ Passing | Build and in-memory tests pass |
| PostgreSQL persistence | ⛔ Blocked | Missing `pg`, schema mismatches |
| SOS-to-alert workflow | ❌ Broken | No relay or notification delivery |
| Evidence media storage | ❌ Non-functional | Files discarded |
| Post-quantum encryption | ⚠️ Partial | Client and mock only |
| Admin operations | ⚠️ Partial | Most routes missing |
| Android integration | ❌ Incompatible (unverified at runtime) | Static route mismatches |
| Java anomaly engine | ❌ Incompatible (unverified at runtime) | Static integration problems |
| Security hardening | ⚠️ Partial | Good base; secret and rate-limit issues |
| CI/CD | ❌ Broken | Invalid commands and scripts |
| Automated QA | ⚠️ Insufficient | No frontend or PostgreSQL integration tests |

### Minimum before deployment

- [ ] Database driver and schema corrections
- [ ] Production secret validation
- [ ] Migration automation
- [ ] Transactional event relay
- [ ] End-to-end SOS and alert creation
- [ ] Real notification integrations
- [ ] Durable evidence media storage
- [ ] PostgreSQL and infrastructure integration tests

---

## 19. Scorecard

**Rubric:** 90–100 production-hardened · 75–89 solid, minor gaps · 60–74 functional core, notable gaps · 40–59 significant incomplete paths · below 40 critical blockers

| # | Category | Score | Weight |
|---:|---|---:|---:|
| 1 | Architecture and code structure | 68 | 10% |
| 2 | Feature completeness | 46 | 12% |
| 3 | Business logic accuracy | 52 | 10% |
| 4 | Frontend quality and UI/UX | 70 | 8% |
| 5 | Backend and API quality | 48 | 12% |
| 6 | Database and data model | 50 | 10% |
| 7 | Security | 62 | 12% |
| 8 | Performance and scalability | 54 | 6% |
| 9 | Testing and QA | 38 | 8% |
| 10 | Error handling and validation | 65 | 4% |
| 11 | Maintainability | 60 | 3% |
| 12 | DevOps and deployment | 42 | 3% |
| 13 | Documentation and DX | 82 | 2% |

| Result | Score |
|---|---:|
| Simple mean | 56.7 / 100 |
| Weighted score | 54.9 / 100 |
| **Final score** | **55 / 100** |

---

## 20. Critical Issues Register

| ID | Severity | Issue | Effort |
|---|---|---|---|
| SR-01 | 🔴 | Missing PostgreSQL driver | 0.5–1 day |
| SR-02 | 🔴 | Identity schema drift | 1 day |
| SR-03 | 🔴 | Outbox relay and dispatch not wired | 1.5–2 weeks |
| SR-04 | 🔴 | Evidence upload discards files | 4–5 days |
| SR-05 | 🔴 | Admin backend disconnect | 2–3 weeks |
| SR-06 | 🔴 | Ephemeral cryptographic keys | 0.5 day |
| SR-07 | 🟠 | No backend PQC | 3–5 days |
| SR-08 | 🟠 | Java anomaly integration | 1 week |
| SR-09 | 🟠 | Broken CI/CD and Vercel config | 2 days |
| SR-10 | 🟠 | Android route mismatches | 1 week |
| SR-11 | 🟠 | In-memory rate limiting and lockout | 2–3 days |
| SR-12 | 🟡 | MFA UI, journey uniqueness, batch limits, token expiry | 4–6 days |

### SR-01 · Missing PostgreSQL driver 🔴

- **Files:** `packages/contracts/src/database.ts`, `packages/contracts/package.json`, `services/*/package.json`, `services/*/Dockerfile`
- **Problem:** Services dynamically import `pg` when `DATABASE_URL` is set, but it is not in the manifests or container installs.
- **Fix:** Add `pg` (and `@types/pg`), update Dockerfiles, configure pool timeouts and SSL, add PostgreSQL smoke tests.
- **Done when:** All services boot and persist data.

### SR-02 · Identity schema drift 🔴

- **Files:** `identity-service/src/infrastructure/migrations.ts`, `repositories.ts`
- **Problem:** Five columns are missing and `updateDuressPassword` discards the salt.
- **Fix:** Add migration `002_add_role_mfa_and_duress_salt` and update repository SQL.
- **Done when:** PostgreSQL and in-memory repositories behave the same for auth, RBAC, MFA and duress.

### SR-03 · Outbox relay and emergency dispatch 🔴

- **Modules:** `journey-service`, `alerting-service`, `packages/contracts/src/database.ts`
- **Problem:** Workers never start, no Kafka producers, SOS creates no alert, check-ins unmonitored, no providers.
- **Fix:** Add Kafka producers and consumers, start outbox workers, build SOS-to-alert, check-in monitoring, escalation scheduling, SMS/email/FCM and delivery tracking.
- **Done when:** SOS, missed check-ins and anomalies create alerts and notify contacts.

### SR-04 · Evidence files discarded 🔴

- **Files:** `evidence-service/src/app.ts`, `application/evidence.service.ts`
- **Problem:** Metadata is read but the file is never consumed or stored, despite a successful response.
- **Fix:** S3/GCS/MinIO, streaming uploads, signature and MIME validation, SHA-256, metadata, authenticated downloads with time-limited signed URLs.
- **Done when:** Evidence is durably stored, encrypted and retrievable.

### SR-05 · Admin backend disconnect 🔴

- **Modules:** `operations-service`, `api-gateway`, `admin.service.ts`, `operations-live.component.ts`
- **Problem:** About 68 routes required, 7 exist, no Socket.IO server.
- **Fix:** Build an Admin BFF (auth, RBAC, mandatory MFA, users, journeys, alerts, zones, escalations, governance, audit, reports, live operations) with WebSocket or SSE.
- **Done when:** The console runs with no mock dependencies.

### SR-06 · Ephemeral cryptographic keys 🔴

- **Modules:** API gateway, identity, evidence, shared security package
- **Problem:** Random keys generated when secrets are missing.
- **Fix:** Validate secrets, key length and encoding at startup; use managed secrets or KMS; random keys in tests only.
- **Done when:** Misconfigured deployments fail before accepting traffic.

### SR-07 · No backend PQC 🟠

- **Modules:** `api-gateway`, `evidence-service`, `web-client/src/lib/quantumCrypto.ts`
- **Fix:** ML-KEM key management, key IDs, handshake and decapsulation, evidence integration, rotation, fail closed where PQC is required.
- **Done when:** A verifiable client-to-backend hybrid encryption flow exists.

### SR-08 · Java anomaly integration 🟠

- **Modules:** `anomaly-service`, `journey-service`, `api-gateway`
- **Problem:** Duplicate application classes, wrong route and auth headers, legacy projections.
- **Fix:** Remove the redundant class, correct routing and authentication, use Kafka read models.
- **Done when:** The engine consumes live telemetry and publishes anomaly events.

### SR-09 · Broken CI/CD and Vercel 🟠

- **Files:** `.github/workflows/ci.yml`, `apps/*/vercel.json`
- **Fix:** Standardize package management; CI should run Node builds, PostgreSQL tests, PWA build and lint, Angular production build, Maven, Gradle, Kubernetes validation and dependency audits.
- **Done when:** Builds and deployments are reliably validated.

### SR-10 · Android route mismatches 🟠

- **Files:** `SafeRoamApi.kt`, `docs/openapi/v1.yaml`, `services/*`
- **Fix:** Finalize OpenAPI v1, align paths, methods and DTOs, add missing endpoints and contract tests, fix test namespace.
- **Done when:** Android matches the real backend.

### SR-11 · Process-local rate limiting 🟠

- **Modules:** `api-gateway`, `identity-service`
- **Fix:** Redis sliding-window limits and lockout counters, with monitoring for Redis failures.
- **Done when:** Abuse protection is consistent across replicas.

### SR-12 · Auth and state consistency 🟡

- **Modules:** PWA, Admin Console, `journey-service`, `alerting-service`
- **Fix:** MFA screens, one active journey per user with a database constraint, 100-ping limit, token TTL, terminal alert states, dependency upgrades.
- **Done when:** Authentication and state handling are consistent.

---

## 21. Implementation Roadmap

| Phase | Focus | Priority | Effort |
|---:|---|---|---|
| 1 | Foundation and boot blockers | P0 | 3–4 days |
| 2 | Core life-safety loop | P0 | 2–2.5 weeks |
| 3 | Security and distributed controls | P1 | 1.5–2 weeks |
| 4 | Admin Console backend | P1 | 2–3 weeks |
| 5 | Anomaly engine and Android contracts | P1 | 1.5–2 weeks |
| 6 | Frontend modularization and offline PWA | P2 | 1.5–2 weeks |
| 7 | Automated testing and QA | P2 | 1.5–2 weeks |
| 8 | Observability, ML and compliance | P3 | 2–3 weeks |

### Phase 1 — Foundation and boot blockers (P0)

- [ ] Install `pg` and `@types/pg`; update Node Dockerfiles
- [ ] Verify PostgreSQL startup
- [ ] Create identity migration 002; fix role and duress salt persistence
- [ ] Add fail-fast secret validation
- [ ] Add Kubernetes migration Job
- [ ] Fix GitHub Actions and Vercel configurations
- [ ] Standardize package management

**Outcome:** No startup crashes, schema errors, key-loss risk or broken CI config.

### Phase 2 — Core life-safety loop (P0)

- [ ] Integrate KafkaJS and start outbox workers
- [ ] Implement SOS-to-alert, check-in monitoring and escalation
- [ ] Integrate Twilio, SMTP/SendGrid and Firebase Admin FCM
- [ ] Add delivery tracking, retries and fallback
- [ ] Add S3/MinIO storage, authenticated downloads and SHA-256 checks

**Outcome:** The emergency workflow works on the real backend.

### Phase 3 — Security and distributed controls (P1)

- [ ] Redis rate limiting and account lockout
- [ ] Backend PQC endpoints, ML-KEM decapsulation and key rotation
- [ ] PWA MFA enrollment and Admin MFA enforcement
- [ ] Token expiration and terminal alert states
- [ ] Single active journey; 100-ping batch limit
- [ ] Zod/TypeBox validation
- [ ] Resolve dependency advisories

**Outcome:** Major security gaps closed.

### Phase 4 — Admin Console backend (P1)

- [ ] Admin BFF with login, sessions, RBAC and mandatory MFA
- [ ] User, journey, alert, zone and escalation APIs
- [ ] Governance, audit, reports and live operations
- [ ] Redis-backed WebSocket or SSE
- [ ] Optimize Angular builds and add Admin to the root workspace

**Outcome:** Real operational management without mock data.

### Phase 5 — Anomaly engine and Android (P1)

- [ ] Remove duplicate entrypoint; fix `NodeApiClient` and authentication
- [ ] Replace JPA projections with Kafka read models
- [ ] Finalize OpenAPI v1; align Retrofit endpoints and DTOs
- [ ] Add missing APIs; fix test namespace
- [ ] Verify Maven and Gradle builds

**Outcome:** Anomaly and Android integration restored.

### Phase 6 — Frontend and offline PWA (P2)

- [ ] Decompose `App.tsx` and `mock-api.ts` into feature modules
- [ ] Add error boundaries and lazy loading
- [ ] Optimize imagery and lazy-load PDF libraries
- [ ] Add PNG and maskable icons
- [ ] IndexedDB SOS queue and Background Sync
- [ ] Pagination, database indexes and geospatial optimization

**Outcome:** Better maintainability, load time and offline resilience.

### Phase 7 — Testing and QA (P2)

- [ ] Testcontainers for all six PostgreSQL repositories and the migration runner
- [ ] Vitest, React Testing Library and Angular unit tests
- [ ] Playwright E2E for SOS and Admin workflows
- [ ] k6 GPS load tests
- [ ] Maven and Gradle tests in CI
- [ ] API contract tests and security gates

**Outcome:** Objective release confidence.

### Phase 8 — Observability, ML and compliance (P3)

- [ ] OpenTelemetry, Grafana SLO dashboards, PagerDuty/Slack alerts
- [ ] Monitor SOS delivery latency and outbox lag
- [ ] Replace stub ML with real inference
- [ ] Persist breadcrumbs and detect known stops
- [ ] Tamper-evident audit logs
- [ ] GDPR/DPDP export and erasure
- [ ] Third-party penetration test

**Outcome:** Enterprise-grade reliability, visibility and compliance.

---

## 22. Conclusion

SafeRoam has a strong architectural foundation and substantial product functionality. What matters now is the difference between **working in a preview** and **working reliably on real infrastructure**.

Still incomplete:

1. PostgreSQL-backed execution
2. End-to-end SOS processing
3. Trusted-contact notification delivery
4. Missed check-in detection
5. Emergency escalation
6. Durable photo and audio evidence storage
7. Backend PQC
8. Production Admin integration
9. Android API compatibility
10. Production-grade integration testing

**Recommendation:** Complete Phases 1 and 2 first, validate the full emergency workflow on real infrastructure, then continue. SafeRoam should be considered production-ready only after its core safety workflows have been independently tested under realistic failure conditions.

---

*End of audit.*