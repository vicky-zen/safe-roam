# SafeRoam — Enterprise Personal Safety & Real-Time Anomaly Intelligence Platform

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7%20%7C%205.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=0B101B)](https://react.dev/)
[![Angular](https://img.shields.io/badge/Angular-21-DD0031?logo=angular&logoColor=white)](https://angular.dev/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.3.5-6DB33F?logo=springboot&logoColor=white)](https://spring.io/projects/spring-boot)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.0%20%7C%20Compose-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org/)
[![Post-Quantum](https://img.shields.io/badge/PQC-NIST%20FIPS%20203%20ML--KEM-1E293B)](https://csrc.nist.gov/pubs/fips/203/final)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1.0-6BA539?logo=openapiinitiative&logoColor=white)](docs/openapi/v1.yaml)

SafeRoam is a full-stack, cloud-native **passive personal safety and real-time anomaly intelligence platform** engineered as an India-first (`+91` / `112` human-led handoff) monorepo. It brings together a **React 19 Progressive Web App (PWA)**, an **Angular 21 Enterprise Operations Console**, a **native Kotlin Jetpack Compose Android application**, **seven TypeScript/Node.js microservices**, and a **Java 17 / Spring Boot 3.3 anomaly detection engine** backed by PostgreSQL, Redis, Kafka, and Kubernetes GitOps delivery.

---

## Table of Contents

- [Project Overview & Objectives](#project-overview--objectives)
- [Key Features & Functionality](#key-features--functionality)
- [Technology Stack & System Architecture](#technology-stack--system-architecture)
- [Project Directory Structure](#project-directory-structure)
- [Installation & Local Setup](#installation--local-setup)
- [Environment Variables & Configuration](#environment-variables--configuration)
- [Database Setup, Migrations & Management](#database-setup-migrations--management)
- [PWA & Admin Operations Console](#pwa--admin-operations-console)
- [Authentication, Authorization & User Roles](#authentication-authorization--user-roles)
- [API Documentation & Integrations](#api-documentation--integrations)
- [Security Architecture & Best Practices](#security-architecture--best-practices)
- [Development Workflow & Commands](#development-workflow--commands)
- [Testing & Quality Assurance](#testing--quality-assurance)
- [Production Build & Deployment](#production-build--deployment)
- [Troubleshooting & FAQ](#troubleshooting--faq)
- [Contributing & Licensing](#contributing--licensing)

---

## Project Overview & Objectives

Traditional safety apps depend on a distressed user unlocking a phone and pressing a panic button under pressure. SafeRoam is designed around **passive, privacy-preserving safety**:

1. **Zero-Friction Passive Monitoring**: Users opt in to share specific journeys, check-in timers, and safe corridors; SafeRoam detects unexpected stops, route deviations, late arrivals, and signal silence automatically.
2. **Covert Protection Under Coercion**: A secondary **duress password** presents an indistinguishable normal UI while silently emitting an audited escalation event to trusted contacts and operations.
3. **Human-Led Escalation**: Priority-ordered trusted contacts receive live tracking snapshots and acknowledgment tokens before explicit, human-initiated `112` emergency handoffs—never fabricating automated police dispatch claims.
4. **Defense-in-Depth & Post-Quantum Readiness**: Client sessions negotiate **NIST FIPS 203 (`ML-KEM-768` / `ML-KEM-1024`) + `HKDF-SHA-256` + `AES-256-GCM`**, edge traffic enforces strict CSRF/Origin/rate-limit controls, and inter-service identity uses HMAC-SHA-256 signed headers with 60-second anti-replay windows.
5. **Cloud-Native Operational Maturity**: Independent domain databases, transactional outbox eventing, circuit breakers, Helm charts, ArgoCD `ApplicationSet` GitOps manifests, Istio mTLS, and OpenTelemetry instrumentation.

---

## Key Features & Functionality

### Personal Safety PWA (`apps/web-client`)
- **Post-Quantum Session Protection**: Real-time `ML-KEM-768` / `ML-KEM-1024` key encapsulation via `@noble/post-quantum` with a live header `QuantumCipherBadge` (pulsing quantum status indicator and hover specification tooltip).
- **Monitored Journeys**: Configurable durations (`15m`, `30m`, `1h`, `2h`), transport modes (`walk`, `car`, `bike`, `transit`), snooze windows (`15m`, `30m`, `60m`), shareable read-only tracking links, and instant manual SOS.
- **Offline Telemetry Buffering**: IndexedDB-backed `pingQueue` captures location pings while offline and replays them idempotently via `/api/v1/sessions/:sessionId/pings/batch` upon reconnect.
- **Dead Man's Switch Check-Ins**: Scheduled countdown check-ins that escalate to selected trusted contacts when a deadline is missed.
- **Trusted Circle Priority Management**: Create, edit, delete, and reorder priority escalation contacts.
- **Covert Duress Password**: Configure an alternate sign-in credential that opens a normal workspace while silently triggering distress escalation.
- **Encrypted Evidence Vault**: Store AES-256-GCM encrypted text notes, photos, and audio evidence with client-side PDF export (`jspdf`) and strict media/size validation.
- **Community Unsafe Zones & Safety Tools**: Report and peer-verify unsafe zones (`harassment`, `assault`, `theft`, `poor_lighting`, `isolated_area`, `other`), schedule simulated incoming fake calls (`5s`, `10s`, `30s`), and locate nearby emergency facilities.
- **Interactive Demo Workspace**: Built-in zero-backend preview mode (`mock-api.ts`) with one-click demo access when no proxy target is configured.

### Enterprise Operations Console (`apps/web-admin`)
- **18 Dedicated Operational Views**: Overview dashboard, Citizens, Travel, Alerts triage, Unsafe Zones moderation, Escalations, Analytics (`Chart.js`), Audit Logs, Live Operations Map (`Leaflet` + `Socket.IO`), User Intelligence, Risk & Fraud, P1–P4 Incidents, Governance, Feature Flags, Data Explorer, Automation Rules, Security Ops, and Webhooks management.
- **Role-Protected Routing**: Route protection via `adminGuard`, reactive form validations with inline field errors, and a dark/light themed PrimeNG + Lucide interface.

### Native Android Client (`apps/mobile-android`)
- **Hardware Panic Triggers**: Background volume/power button sequences to trigger SOS without unlocking the screen.
- **Room Offline Buffering & WorkManager**: Local persistence and resilient ping synchronization.
- **Biometric & Device Integrity**: AndroidX Biometric authentication, Encrypted SharedPreferences (`security-crypto`), RootBeer integrity checks, CameraX capture, MapLibre/Google Maps integration, and FCM push notifications.

### Distributed Backend & Anomaly Engine (`services/*`)
- **API Gateway (`services/api-gateway`)**: Unified `/api/v1` ingress (with deprecated `/api` Sunset headers), per-IP sliding-window rate limiting, double-submit CSRF, Origin allowlist checks, request-size limits, per-upstream circuit breakers, exponential backoff retries on idempotent reads, and HMAC identity header signing.
- **6 Stateful Domain Microservices**: `identity-service`, `journey-service`, `alerting-service`, `community-service`, `evidence-service`, and `operations-service`, each with isolated PostgreSQL migrations (`src/migrate.ts`), transactional outbox records, `/health/live`, `/health/ready`, and Prometheus `/metrics`.
- **Java Anomaly Intelligence Engine (`services/anomaly-service`)**: Spring Boot 3.3.5 service with PostgreSQL + Flyway (`V1`–`V7`), Redis state, Kafka consumer/producer support, configurable rules engine, entity risk scoring snapshots, and webhook delivery.

---

## Technology Stack & System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Applications"]
        PWA["Customer Web PWA<br/>React 19 · Vite 6 · Tailwind v4<br/>ML-KEM-768/1024 + AES-256-GCM"]
        ADMIN["Admin Operations Console<br/>Angular 21 · PrimeNG 21<br/>Leaflet · Chart.js · Socket.IO"]
        ANDROID["Native Android Client<br/>Kotlin 2.0 · Jetpack Compose<br/>Hilt · Room · WorkManager"]
    end

    subgraph Edge["Edge Ingress & Security Layer"]
        GW["API Gateway :4000<br/>CSRF · Origin · Rate Limit<br/>Circuit Breakers · HMAC Identity"]
        REDIS[("Redis 7<br/>Rate Limits · Cache · State")]
    end

    subgraph Mesh["Domain Microservices (Node.js 20+ / TypeScript)"]
        ID["identity-service :4001<br/>Auth · TOTP MFA · Duress · Contacts"]
        JRN["journey-service :4002<br/>Sessions · GPS Pings · Check-ins"]
        ALT["alerting-service :4003<br/>SOS · Escalations · Emergency Tokens"]
        COM["community-service :4004<br/>Unsafe Zones · Peer Voting"]
        EVD["evidence-service :4005<br/>AES-256-GCM Vault · Upload Grants"]
        OPS["operations-service :4006<br/>Admin RBAC · Audit · Flags · Webhooks"]
    end

    subgraph Intelligence["Event Streaming & Anomaly Engine"]
        KAFKA["Apache Kafka<br/>9 Versioned v1.0 Topics"]
        ANOM["anomaly-service :8081<br/>Java 17 · Spring Boot 3.3.5<br/>Flyway · Rules · Risk Scoring"]
    end

    subgraph Storage["Persistence"]
        PG[("PostgreSQL 16<br/>Domain Schemas + Outbox<br/>+ saferoam_anomaly")]
    end

    PWA -->|HTTPS / PQC Headers| GW
    ADMIN -->|HTTPS / WSS| GW
    ANDROID -->|HTTPS / X-SafeRoam-Client| GW

    GW <--> REDIS
    GW -->|Signed x-saferoam-* Headers| ID & JRN & ALT & COM & EVD & OPS
    ID & JRN & ALT & COM & EVD & OPS --> PG
    ID & JRN & ALT & COM & EVD & OPS -.->|Transactional Outbox| KAFKA
    KAFKA --> ANOM
    ANOM --> PG
    ANOM <--> REDIS
    ANOM -->|HMAC Callbacks| GW
```

### Workspace Inventory & Tech Stack Matrix

| Workspace / Directory | Runtime & Framework | Key Libraries / Tooling | Default Port |
| :--- | :--- | :--- | :---: |
| `apps/web-client` | React 19, Vite 6, TypeScript 5.7 | Tailwind CSS v4, `@noble/post-quantum`, `lucide-react`, `firebase`, `jspdf` | `3000` |
| `apps/web-admin` | Angular 21, TypeScript 5.9 | PrimeNG 21 (`@primeuix/themes`), Chart.js 4, Leaflet 1.9, `lucide-angular`, `socket.io-client`, Vitest 4 | `3000` |
| `apps/mobile-android` | Kotlin 2.0, Android SDK 36 (`minSdk 24`) | Jetpack Compose (Material 3), Hilt, Retrofit 2, OkHttp 4, Room 2.8, WorkManager, MapLibre, CameraX, Firebase Messaging | — |
| `packages/contracts` | Node.js 20+, TypeScript 5.7 | Zero-runtime-dependency service kit, OpenAPI 3.1, Protobuf (`saferoam_internal.proto`), security/resilience/migration helpers | — |
| `services/api-gateway` | Node.js 20+, TypeScript 5.7 | `@saferoam/contracts`, HTTP reverse proxy, sliding-window rate limiter, circuit breakers | `4000` |
| `services/identity-service` | Node.js 20+, TypeScript 5.7 | `scrypt` hashing, RFC 6238 TOTP MFA, covert duress, trusted contacts, PostgreSQL migrations | `4001` |
| `services/journey-service` | Node.js 20+, TypeScript 5.7 | Active sessions, AES-256-GCM `CoordinateCipher`, offline ping batch replay, public share tokens | `4002` |
| `services/alerting-service` | Node.js 20+, TypeScript 5.7 | SOS alerts, escalation lifecycle, emergency contact response tokens, notifications | `4003` |
| `services/community-service` | Node.js 20+, TypeScript 5.7 | Crowdsourced unsafe zones, peer verification votes | `4004` |
| `services/evidence-service` | Node.js 20+, TypeScript 5.7 | AES-256-GCM `VaultCipher`, MIME & 10 MiB upload validation, signed upload grants | `4005` |
| `services/operations-service` | Node.js 20+, TypeScript 5.7 | Admin RBAC enforcement, audit log ingestion, feature flags, SSRF-hardened webhooks | `4006` |
| `services/anomaly-service` | Java 17, Spring Boot 3.3.5, Maven | Spring Security, JPA, Flyway, Spring Kafka, Redis, Micrometer/Prometheus, OpenTelemetry | `8081` |

---

## Project Directory Structure

```text
saferoam/
├── .github/
│   └── workflows/
│       ├── ci.yml                         # Node, Java, Android & Trivy/Gitleaks verification pipeline
│       └── microservices-ci.yml           # Path-filtered microservice builds, Helm lint, OCI images & test pyramid
├── apps/
│   ├── mobile-android/                    # Native Kotlin + Jetpack Compose Android client
│   │   ├── app/src/main/java/com/saferoam/app/
│   │   ├── gradle/libs.versions.toml      # Centralized Android dependency catalog
│   │   └── build.gradle.kts
│   ├── web-admin/                         # Angular 21 Enterprise Operations Console
│   │   ├── public/images/                 # Operations center login artwork & branding
│   │   ├── scripts/generate-environment.mjs
│   │   ├── src/app/
│   │   │   ├── app.routes.ts              # 18 guarded operational routes + login
│   │   │   ├── admin.guard.ts             # Route authentication guard
│   │   │   ├── components/                # dashboard, alerts, journeys, operations-live, security-ops, etc.
│   │   │   └── services/                  # AdminService & API clients
│   │   └── vercel.json                    # Production headers & SPA rewrites
│   └── web-client/                        # React 19 Customer Safety PWA
│       ├── public/
│       │   ├── manifest.webmanifest       # PWA Web App Manifest
│       │   ├── firebase-messaging-sw.js   # Push notification service worker
│       │   └── icon.svg
│       ├── src/
│       │   ├── App.tsx                    # Full PWA application & Auth views
│       │   ├── components/                # QuantumCipherBadge & UI components
│       │   ├── lib/                       # api.ts, quantumCrypto.ts, pingQueue.ts, tracking.ts, push.ts, validation.ts
│       │   ├── workers/ticker.worker.ts   # Background timer web worker
│       │   └── assets/images/             # Twilight editorial login artwork & SVG logo
│       ├── mock-api.ts                    # Self-contained local preview API middleware
│       ├── vite.config.ts
│       └── vercel.json                    # Production CSP/HSTS headers & SPA rewrites
├── deploy/
│   └── k8s/
│       ├── charts/saferoam-service/       # Reusable Helm chart (Deployment, HPA/PDB, SecurityContext, Schema)
│       ├── gitops/                        # ArgoCD root-app.yaml & services-applicationset.yaml
│       ├── platform/                      # Namespaces, Istio mTLS, Gateway API, External Secrets, OTel Collector
│       └── services/<service>/            # Base + dev/staging/prod Helm values for all 8 services
├── docs/
│   ├── ARCHITECTURE.md                    # Domain boundaries & workspace architecture
│   ├── DOCKER_DEVELOPMENT.md              # Local Docker Compose workflow
│   ├── KUBERNETES_MICROSERVICES_ARCHITECTURE.md
│   ├── openapi/v1.yaml                    # Canonical OpenAPI 3.1.0 API specification
│   ├── PLAY_DATA_SAFETY.md                # Google Play Data Safety declarations
│   ├── PLAY_RELEASE_CHECKLIST.md          # Play Store release checklist
│   ├── PRIVACY_POLICY.md                  # SafeRoam privacy policy
│   └── PRODUCTION_RUNBOOK.md              # Production deployment, key rotation & incident response
├── firebase/                              # Firebase Realtime Database security rules
├── infrastructure/
│   └── docker/postgres/init-anomaly-db.sql # Creates `saferoam_anomaly` DB on Postgres container bootstrap
├── packages/
│   └── contracts/                         # @saferoam/contracts shared service kit
│       └── src/
│           ├── database.ts                # SqlExecutor, MigrationRunner (SHA-256 drift checks), OutboxRelayWorker
│           ├── errors.ts                  # Typed HTTP error hierarchy & ErrorResponse serializer
│           ├── events.ts                  # 9 Kafka topics & v1.0 EventEnvelope contracts
│           ├── proto/saferoam_internal.proto # Internal gRPC service definitions
│           ├── resilience.ts              # CircuitBreaker, withRetry, withTimeout, SlidingWindowRateLimiter, MemoryCacheStore
│           ├── security.ts                # HMAC gateway identity, session tokens, RFC 6238 TOTP, upload validation, security headers
│           └── service-kit.ts             # Microservice HTTP server factory, /health/*, /metrics, structured log redaction
├── scripts/
│   ├── extract-service-repo.mjs           # Standalone service extraction helper
│   ├── generate-docker-env.mjs            # Generates isolated local `.env.docker` secrets (0600 permissions)
│   ├── run-android-local.ps1              # Windows PowerShell helper for Android local runs
│   └── validate-k8s-manifests.mjs         # Validates all 8×3 Helm overlays, ArgoCD paths & OpenAPI 3.1 contract
├── services/
│   ├── api-gateway/                       # Edge ingress gateway (:4000)
│   ├── identity-service/                  # Auth, MFA, duress, trusted contacts (:4001)
│   ├── journey-service/                   # Journeys, pings, check-ins, share tracking (:4002)
│   ├── alerting-service/                  # SOS, escalations, emergency contact tokens (:4003)
│   ├── community-service/                 # Unsafe zones & peer moderation (:4004)
│   ├── evidence-service/                  # AES-256-GCM evidence vault (:4005)
│   ├── operations-service/                # Admin RBAC, audit logs, feature flags, webhooks (:4006)
│   └── anomaly-service/                   # Java 17 / Spring Boot 3.3.5 anomaly engine (:8081)
├── tests/
│   ├── unit.test.mjs                      # Password hashing, ciphers, SSRF webhook checks, MigrationRunner, OutboxRelayWorker
│   ├── resilience.test.mjs                # CircuitBreaker, retries, timeouts, rate limiter, cache eviction
│   ├── integration.test.mjs               # End-to-end 7-service mesh through API Gateway
│   ├── contract.test.mjs                  # Kafka schemas, OpenAPI 3.1 routes, K8s/Helm manifests, PreSync migrate runners
│   └── security.test.mjs                  # Zero-trust gateway, RBAC, CSRF, DoS, brute-force, MFA, uploads & headers
├── compose.yaml                           # Full local multi-service Docker Compose topology
├── firebase.json                          # Firebase RTDB rules & local emulator ports
├── .env.example                           # Environment variable template
└── package.json                           # Monorepo workspaces & root scripts
```

---

## Installation & Local Setup

### Prerequisites

| Tool | Required Version | Used For |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.0.0` (CI uses Node 22) | PWA, Admin Console, 7 Node.js microservices, test suite |
| **npm** | Bundled with Node.js | Monorepo workspace installation & scripts |
| **Docker & Docker Compose** | v2+ (optional for frontend-only) | Running PostgreSQL 16, Redis 7, all 8 backend microservices |
| **JDK (Temurin)** | Java `17` (optional) | Running `services/anomaly-service` or `apps/mobile-android` locally |
| **Android Studio / SDK** | `compileSdk 36`, `minSdk 24` (optional) | Building/running `apps/mobile-android` |

### 1. Clone & Install Dependencies

```bash
git clone <repository-url> saferoam
cd saferoam
npm install
```

### 2. Run the Customer Web PWA Immediately (Zero-Infrastructure Mode)

When `SAFEROAM_API_PROXY_TARGET` is not configured, `apps/web-client/vite.config.ts` automatically mounts the in-memory `mock-api.ts` middleware so you can launch and interact with the full PWA immediately:

```bash
npm run dev
# Available at http://localhost:3000
```

Click **Explore Demo Workspace** on the login page (or sign in with the local demo credentials in `mock-api.ts`) to inspect journeys, check-ins, trusted contacts, unsafe zones, and the Evidence Vault.

### 3. Run the Full Microservices Stack with Docker Compose

Generate isolated local development credentials (written to `.env.docker` with `0600` file permissions and ignored by Git), then boot PostgreSQL 16, Redis 7, all 7 Node.js services, and the Java Anomaly Engine:

```bash
npm run docker:env
npm run docker:up
npm run docker:status
```

Verify the API Gateway and upstream circuit breakers once containers are healthy:

```bash
curl http://localhost:4000/health/ready
curl http://localhost:4000/health/upstreams
```

To connect the PWA to your live local API Gateway instead of `mock-api.ts`:

```bash
SAFEROAM_API_PROXY_TARGET=http://localhost:4000 npm run dev
```

### 4. Run the Angular Admin Operations Console

`apps/web-admin` manages its own Angular 21 dependencies independently from the root npm workspace:

```bash
npm --prefix apps/web-admin install
npm --prefix apps/web-admin run dev
# Runs `env:local` to generate environment + proxy to http://localhost:4000, then serves on port 3000
```

> **Note**: Both `apps/web-client` and `apps/web-admin` default to port `3000`. If running both simultaneously, pass `-- --port 4200` to the Admin Console (`npm --prefix apps/web-admin run dev -- --port 4200`) — `http://localhost:4200` is pre-allowed in `ALLOWED_ORIGINS`.

### 5. Run the Java Anomaly Engine Standalone (Optional)

```bash
cd services/anomaly-service
./mvnw clean spring-boot:run
# Health endpoint: http://localhost:8081/health/readiness
```

### 6. Build the Native Android App (Optional)

1. Copy `apps/mobile-android/app/google-services.json.example` to `apps/mobile-android/app/google-services.json`.
2. Ensure `apps/mobile-android/.env.local` defines `SAFEROAM_API_URL`.
3. Build the debug APK:

```bash
cd apps/mobile-android
./gradlew assembleDebug -PsaferoamEnvironment=local
```

---

## Environment Variables & Configuration

Copy `.env.example` or use `npm run docker:env` for local Docker stacks. **Never commit secrets or `.env.docker` to source control.**

### Core Infrastructure & Persistence

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `COMPOSE_PROJECT_NAME` | Docker Compose project namespace | `saferoam` |
| `POSTGRES_USER` | PostgreSQL superuser / service user | `saferoam` |
| `POSTGRES_PASSWORD` | PostgreSQL password (generated by `docker:env`) | `<48-char hex>` |
| `POSTGRES_DB` | Primary PostgreSQL database name | `saferoam` |
| `DATABASE_URL` | PostgreSQL connection URI for Node.js domain services | `postgresql://saferoam:<pass>@postgres:5432/saferoam` |
| `DB_SSL` | Enable TLS for PostgreSQL connections (`true` in production) | `false` (local) / `true` (prod) |
| `DB_RUN_MIGRATIONS` | Toggle automatic migration execution on startup | `true` / `false` |
| `DB_SYNCHRONIZE` | Schema sync flag (always `false` in production) | `false` |
| `REDIS_URL` | Redis connection URI | `redis://redis:6379` |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` | Individual Redis connection parameters (used by `anomaly-service`) | `redis` / `6379` / `""` |
| `DISABLE_REDIS` | Fall back to in-memory cache/rate-limiter when Redis is unavailable | `false` |
| `APP_VERSION` | Release identifier surfaced in `/health/*` and structured logs | `2.0.0` / `docker-local` |

### Cryptography, Authentication & Service-to-Service Trust

| Variable | Description | Generation / Format |
| :--- | :--- | :--- |
| `JWT_SIGNING_SECRET` | Symmetric signing secret for `sr_access` session tokens | `openssl rand -hex 32` |
| `JWT_PRIVATE_KEY_BASE64` | Base64-encoded RSA-3072 PKCS#8 private key (for asymmetric JWT flows) | `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072` |
| `JWT_PUBLIC_KEY_BASE64` | Base64-encoded RSA public key matching the private key | `openssl rsa -pubout` |
| `JWT_ACCESS_EXPIRY` / `JWT_REFRESH_EXPIRY` | Session access & refresh lifetimes | e.g., `15m` / `7d` |
| `DATA_ENCRYPTION_KEY_BASE64` | 32-byte base64 AES-256-GCM key for `CoordinateCipher` & `VaultCipher` | `openssl rand -base64 32` |
| `DATA_ENCRYPTION_KEY_ID` | Active key version identifier for zero-downtime key rotation | `v1` |
| `INTERNAL_SERVICE_TOKEN` | Shared secret for HMAC-signed gateway identity headers & `/internal/*` routes | `openssl rand -hex 32` |
| `INTERNAL_HMAC_SECRET` | Shared HMAC secret between Node.js gateway and Java `anomaly-service` | `openssl rand -hex 32` |

### Edge Gateway, CORS & Rate Limiting

| Variable | Description | Default |
| :--- | :--- | :--- |
| `ALLOWED_ORIGINS` | Comma-separated allowlist for CORS and cross-origin mutation verification | `http://localhost:3000,http://localhost:5173,http://localhost:4200` |
| `RATE_LIMIT_MAX` | Maximum requests per IP per sliding window | `120` |
| `RATE_LIMIT_WINDOW_MS` | Rate-limit window duration in milliseconds | `60000` |
| `FRONTEND_URL` / `ADMIN_FRONTEND_URL` | Canonical public origins for PWA and Admin Console | `https://app.saferoam.app` / `https://admin.saferoam.app` |
| `IDENTITY_SERVICE_URL`, `JOURNEY_SERVICE_URL`, `ALERTING_SERVICE_URL`, `COMMUNITY_SERVICE_URL`, `EVIDENCE_SERVICE_URL`, `OPERATIONS_SERVICE_URL` | Upstream microservice base URLs used by `api-gateway` | Cluster DNS (`*.svc.cluster.local:4001–4006`) or Compose service names |

### Anomaly Service (`services/anomaly-service`)

| Variable | Description | Default |
| :--- | :--- | :--- |
| `ANOMALY_DB_URL` | JDBC URI for the isolated anomaly PostgreSQL database | `jdbc:postgresql://postgres:5432/saferoam_anomaly` |
| `ANOMALY_SERVICE_PORT` | Spring Boot HTTP listen port | `8081` |
| `ANOMALY_SERVICE_URL` | Internal URL for anomaly service calls | `http://anomaly-service:8081` |
| `NODE_API_URL` | Upstream API Gateway base URL for callbacks | `http://api-gateway:4000` |
| `KAFKA_ENABLED` | Enable Apache Kafka stream consumers/producers | `false` (local) / `true` (prod) |
| `ML_SCORING_ENABLED` / `ML_SCORING_URL` | Enable external ML scoring sidecar integration | `false` |

### Frontend PWA, Admin Console & External Providers

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `SAFEROAM_API_PROXY_TARGET` | PWA & Admin Dev | Dev server proxy target for `/api` and `/socket.io` (e.g., `http://localhost:4000`) |
| `SAFEROAM_API_ORIGIN` | Admin Console | API origin injected by `apps/web-admin/scripts/generate-environment.mjs` (HTTPS required in production) |
| `VITE_API_URL` | PWA | Optional explicit API base URL (defaults to `/api`) |
| `VITE_FIREBASE_*` & `VITE_FIREBASE_VAPID_KEY` | PWA | Firebase web client configuration & Web Push VAPID key |
| `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`, `FIREBASE_SERVICE_ACCOUNT_BASE64` | Backend | Firebase Realtime Database & FCM push delivery credentials |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | Alerting | SMS emergency notification delivery |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Identity / Alerting | Transactional email & password recovery delivery |
| `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_ENDPOINT` | Evidence | S3-compatible encrypted object storage |
| `SAFEROAM_API_URL` | Android | Base API URL configured in `apps/mobile-android/.env.{local,production}` |

---

## Database Setup, Migrations & Management

SafeRoam enforces **database-per-domain isolation** and deterministic, checksum-verified migrations:

### 1. Node.js Domain Microservices (`MigrationRunner`)
Each of the 6 stateful Node.js microservices (`identity`, `journey`, `alerting`, `community`, `evidence`, `operations`) ships:
- An ordered SQL migration manifest at `services/<service>/src/infrastructure/migrations.ts` (initial schemas `001_init_<domain>_schema` including domain tables and an `outbox_events` table).
- A compiled standalone PreSync migration entrypoint at `services/<service>/dist/migrate.js` built from `src/migrate.ts`.
- Idempotent execution backed by `schema_migrations` (`version`, `name`, `checksum`, `applied_at`) with **SHA-256 checksum drift detection** in `packages/contracts/src/database.ts`. If a previously applied migration is modified, execution halts immediately to protect data integrity.

Run a service migration against PostgreSQL after building services:

```bash
npm run build:services
DATABASE_URL="postgresql://saferoam:<password>@localhost:5432/saferoam" \
  node services/identity-service/dist/migrate.js
```

Repeat for `journey-service`, `alerting-service`, `community-service`, `evidence-service`, and `operations-service` (or let Kubernetes PreSync hooks in `deploy/k8s/charts/saferoam-service` execute them automatically prior to rolling deployments).

### 2. Java Anomaly Engine (Flyway)
- Docker Compose bootstraps an isolated `saferoam_anomaly` database via `infrastructure/docker/postgres/init-anomaly-db.sql`.
- `services/anomaly-service` manages its schema strictly via **Flyway** (`ANOMALY_JPA_DDL_AUTO=none`) using SQL migrations in `services/anomaly-service/src/main/resources/db/migration/`:
  - `V1__create_anomaly_events.sql`
  - `V2__create_anomaly_status_history.sql`
  - `V3__create_rules.sql`
  - `V4__create_webhooks.sql`
  - `V5__create_risk_score_snapshots.sql`
  - `V7__seed_default_rules.sql`

### 3. Operational Management Practices
- **Forward-Fix Policy**: Never auto-revert migrations that transform or encrypt user/location data. Roll back application traffic to the prior compatible container image and apply a forward-fix migration after verifying backups.
- **Backups & PITR**: Enable daily PostgreSQL snapshots plus Point-in-Time Recovery (PITR) before production releases and validate restore drills regularly (see [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md)).

---

## PWA & Admin Operations Console

### Customer Safety PWA (`apps/web-client`)
- **Manifest & Installability**: Configured in `apps/web-client/public/manifest.webmanifest` (`display: "standalone"`, `theme_color: "#e8354a"`, `background_color: "#09090e"`).
- **Service Worker & Push**: `apps/web-client/public/firebase-messaging-sw.js` handles background push notifications.
- **Background Timers**: `apps/web-client/src/workers/ticker.worker.ts` runs countdown tickers off the main thread for active journeys and check-ins.
- **Login & Onboarding Experience**: Split-screen twilight editorial layout (`pwa_login_twilight_1797170292608.jpg`) with segmented Sign In / Create Account / Account Recovery flows, below-field inline validation errors (`src/lib/validation.ts`), accessible password visibility toggles, resilient image fallback, live `QuantumCipherBadge`, and one-click Demo Workspace entry.
- **Core Navigation Views**: `home`, `journeys`, `contacts`, `checkins`, `zones`, `alerts`, `tools`, and `settings`.

### Enterprise Admin Console (`apps/web-admin`)
- **Authentication & Login UX**: Split-screen command-center login (`admin_login_command_1797170291819.jpg`) with inline Angular reactive validation, password recovery flow, accessible `aria-invalid` / `aria-pressed` semantics, and `adminGuard` route protection.
- **Operational Modules (`src/app/app.routes.ts`)**:
  - **Safety Operations**: `/dashboard`, `/operations-live` (Leaflet live map + Socket.IO), `/journeys`, `/alerts`, `/escalations`, `/incidents`
  - **Citizens & Community**: `/users`, `/users/:id/intelligence`, `/zones`
  - **Risk, Security & Governance**: `/risk-fraud`, `/security`, `/governance`, `/audit-logs`
  - **Platform Controls & Telemetry**: `/analytics`, `/feature-flags`, `/automation`, `/webhooks`, `/data-explorer`
- **Environment Generation**: `npm --prefix apps/web-admin run env:local` and `env:production` generate typed environment files (`src/environments/environment.*.generated.ts`) and local dev proxy mappings (`proxy.generated.json`).

---

## Authentication, Authorization & User Roles

### Session & Credential Lifecycle
1. **Password Storage**: Passwords and covert duress passwords are hashed with **`crypto.scryptSync`** (32-byte derived key, unique per-user salt) and compared using **`crypto.timingSafeEqual`** (`services/identity-service/src/domain/models.ts`). Password policy requires at least 8 characters, one uppercase letter, and one digit.
2. **HttpOnly Strict Cookies**: `POST /api/v1/auth/login` and `POST /api/v1/auth/refresh` issue HMAC-SHA-256 signed session tokens in an `HttpOnly; SameSite=Strict; Secure` cookie (`sr_access`, 15-minute default TTL). Tokens are omitted from JSON response bodies for browser sessions to eliminate XSS token theft.
3. **Session Revocation**: `POST /api/v1/auth/logout` and password changes revoke active `jti` claims and clear `sr_access`.
4. **RFC 6238 TOTP MFA**: Native zero-dependency TOTP enrollment (`/auth/mfa/enroll`), confirmation (`/auth/mfa/confirm`), disablement (`/auth/mfa/disable`), `otpauth://` provisioning URIs, and 8 single-use hashed recovery codes.
5. **Covert Duress Authentication**: Logging in with a configured duress password issues a valid session (`isDuress: true` in signed claims) with an identical HTTP `200` payload while enqueuing a `identity.duress_detected` outbox event.
6. **Brute-Force & Anti-Enumeration Defenses**:
   - Account lockout after **5 failed attempts within 15 minutes** (15-minute lockout window).
   - IP-level lockout after **20 failed attempts within 15 minutes**.
   - `POST /api/v1/auth/password/forgot` always returns a generic response regardless of whether an email exists.

### CSRF & Cross-Origin Protection
- `GET /api/v1/auth/csrf` sets a `SameSite=Strict; Secure` cookie (`sr_csrf`) and returns the token.
- All state-changing browser requests (`POST`, `PUT`, `PATCH`, `DELETE`) must supply a matching `X-CSRF-Token` header verified in constant time, and cross-origin mutations are validated against `ALLOWED_ORIGINS`.
- Native Android clients authenticating purely via `Authorization: Bearer <token>` without cookies send `X-SafeRoam-Client: android`.

### Zero-Trust Inter-Service Propagation & Roles
The API Gateway strips all untrusted client-supplied `x-saferoam-*` headers before proxying, cryptographically verifies the client session token, and mints fresh **HMAC-SHA-256 signed gateway identity headers**:
- `x-saferoam-user-id`
- `x-saferoam-is-admin`
- `x-saferoam-is-duress`
- `x-saferoam-gateway-ts` (verified within a `±60s` replay window)
- `x-saferoam-gateway-sig`

| Role | Scope & Capabilities | Enforcement Point |
| :--- | :--- | :--- |
| **`user`** (Citizen) | Manage own profile, MFA, duress password, trusted contacts, journeys, check-ins, own alerts, community zone reports, and AES-256-GCM Evidence Vault records. Strict ownership checks prevent IDOR across all domain services. | Gateway signed identity + per-service `ctx.userId` ownership filters |
| **`admin`** (Operations) | Full access to `/api/v1/admin/*` endpoints (dashboard telemetry, audit logs, feature flags, webhooks, moderation, live operations). | Gateway `isAdmin` claim + `operations-service` explicit `if (!ctx.isAdmin) throw ForbiddenError` |
| **`system`** (Internal Service) | Service-to-service calls (`/internal/v1/*` such as contact lookup, outbox inspection, audit ingestion). Blocked completely at the public API Gateway (`403 Forbidden`) and gated internally via constant-time `x-saferoam-internal-token` checks. | `api-gateway` path deny-list + `service-kit.ts` internal token verifier |

---

## API Documentation & Integrations

The canonical API contract is maintained in **[`docs/openapi/v1.yaml`](docs/openapi/v1.yaml)** (OpenAPI `3.1.0`) and automatically validated by `npm run test:contract`, `npm run check:api-types`, and `npm run validate:k8s`.

### Versioning & Base URLs
- **Primary Base Path**: `/api/v1` (e.g., `http://localhost:4000/api/v1`, `https://api.saferoam.app/api/v1`)
- **Legacy Alias**: `/api/*` remains mapped with RFC deprecation headers (`Deprecation: true`, `Sunset: Tue, 01 Dec 2026 00:00:00 GMT`).
- **Operational Probes** (available on Gateway & every Node.js service): `GET /health/live`, `GET /health/ready`, `GET /metrics` (Prometheus text exposition), plus `GET /health/upstreams` on the API Gateway.

### API Gateway Routing Map

| Path Prefix | Upstream Service | Core Endpoints |
| :--- | :--- | :--- |
| `/api/v1/config/client`, `/api/v1/auth/csrf` | `api-gateway` (`:4000`) | Public client configuration (India `112` defaults), CSRF token issuance |
| `/api/v1/auth/*`, `/api/v1/users/*`, `/api/v1/contacts/*` | `identity-service` (`:4001`) | Register, login, refresh, logout, password change/reset, MFA enroll/confirm/disable, duress password, FCM token, trusted contacts CRUD & reorder |
| `/api/v1/sessions/*`, `/api/v1/checkins/*`, `/api/v1/geocode/*`, `/api/v1/routing/*` | `journey-service` (`:4002`) | Start/active/history/end journeys, single & batch GPS pings, snooze, manual SOS, public `/sessions/track/{shareToken}` |
| `/api/v1/alerts/*`, `/api/v1/notifications/*` | `alerting-service` (`:4003`) | List/detail/read/resolve/delete alerts, public `/alerts/emergency/{responseToken}` & contact acknowledgment |
| `/api/v1/zones/*` | `community-service` (`:4004`) | List/report unsafe zones, peer verification voting |
| `/api/v1/evidence/*` | `evidence-service` (`:4005`) | List/create/delete encrypted vault items, `/evidence/upload` grant validation |
| `/api/v1/admin/*` | `operations-service` (`:4006`) | Dashboard summary, audit logs, feature flags, HTTPS webhook CRUD |

### Example Integration Flow (`curl`)

```bash
# 1. Obtain a CSRF cookie & token
CSRF_TOKEN=$(curl -s -c cookies.txt http://localhost:4000/api/v1/auth/csrf | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.data.csrfToken)")

# 2. Authenticate (sets HttpOnly `sr_access` cookie)
curl -s -b cookies.txt -c cookies.txt \
  -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: ${CSRF_TOKEN}" \
  -d '{"email":"user@example.com","password":"YourPassword1!"}'

# 3. Fetch authenticated profile
curl -s -b cookies.txt http://localhost:4000/api/v1/users/me
```

### Standardized Error Envelope
All microservices serialize errors using a consistent contract (`packages/contracts/src/errors.ts`):

```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "Password must be at least 8 characters and include an uppercase letter and a number.",
  "requestId": "9f6c3a1e-4b2d-4c8a-9b1f-1234567890ab"
}
```

### Event-Driven Kafka Contracts & Internal gRPC
- **Kafka Topics (`packages/contracts/src/events.ts`, `schemaVersion: "1.0"`)**:
  `location.signals`, `journey.lifecycle`, `anomaly.created`, `anomaly.status_changed`, `identity.duress_detected`, `checkin.missed`, `alert.escalated`, `community.zone_flagged`, `audit.events`.
- **Transactional Outbox**: Services enqueue events atomically alongside domain writes and relay them via `OutboxRelayWorker` with dead-letter handling on persistent failures.
- **gRPC Protobuf Contract**: Internal service definitions are maintained in `packages/contracts/src/proto/saferoam_internal.proto`.

---

## Security Architecture & Best Practices

SafeRoam implements layered security controls continuously verified by `tests/security.test.mjs`:

| Control Domain | Implementation |
| :--- | :--- |
| **Post-Quantum Cryptography** | Client-side **NIST FIPS 203 `ML-KEM-768` (Level 3) / `ML-KEM-1024` (Level 5)** via `@noble/post-quantum`, deriving session keys with `HKDF-SHA-256` (`saferoam-pqc-aes-256-gcm-v1`) and encrypting sensitive payloads with **AES-256-GCM** (`apps/web-client/src/lib/quantumCrypto.ts`). |
| **Encryption at Rest** | Field-level authenticated **AES-256-GCM** encryption (`CoordinateCipher` for GPS telemetry and `VaultCipher` for Evidence Vault records) with tamper detection and versioned `DATA_ENCRYPTION_KEY_ID` rotation. |
| **SSRF Prevention** | Outbound webhook registration (`operations-service`) enforces HTTPS-only URLs and rejects loopback, link-local, RFC 1918 private networks, IPv6 unique-local addresses, and cloud metadata endpoints (`169.254.169.254`). |
| **Upload Hardening** | Evidence uploads enforce a strict MIME allowlist (JPEG, PNG, WebP, MP3/MP4/WebM/OGG/WAV audio, MP4/WebM video, PDF, encrypted binary) and a hard **10 MiB** payload cap (`MAX_EVIDENCE_UPLOAD_BYTES`); standard API bodies are capped at **256 KiB**. |
| **HTTP Security Headers** | Every API response sets `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `Cross-Origin-Resource-Policy: same-site`, `X-Permitted-Cross-Domain-Policies: none`, and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`. Both Vercel frontend deployments enforce strict CSP, COOP, CORP, HSTS, and `Permissions-Policy`. |
| **Log Redaction** | `createStructuredLogger` recursively redacts 21 sensitive field names (`password`, `duressPassword`, `token`, `mfaSecret`, `totpCode`, `authorization`, `cookie`, `privateKey`, `sharedSecret`, etc.) before emitting JSON logs. |
| **Service Mesh & Secrets** | Production Kubernetes deployments enforce **Istio strict mTLS** (`deploy/k8s/platform/mtls-security.yaml`), non-root read-only containers, and External Secrets Operator synchronization (`external-secrets-store.yaml`). |

---

## Development Workflow & Commands

### Root Monorepo Scripts (`package.json`)

| Command | Description |
| :--- | :--- |
| `npm run dev` / `npm run dev:client` | Start the React Customer PWA dev server on port `3000` |
| `npm run build` / `npm run build:client` | Typecheck and build the production React PWA bundle |
| `npm run start` | Preview the built React PWA bundle on port `3000` |
| `npm run lint` | Run strict TypeScript check (`tsc --noEmit`) on `apps/web-client` |
| `npm run build:contracts` | Compile `@saferoam/contracts` TypeScript declarations and JS output |
| `npm run build:services` | Compile contracts + all 7 Node.js microservices (including `dist/migrate.js`) |
| `npm run typecheck:services` | Run `tsc --noEmit` across contracts and all 7 Node.js microservices |
| `npm test` | Build all services and run the entire 5-file Node.js test suite (`16` test cases) |
| `npm run test:unit` | Run cryptographic, SSRF, migration, and outbox unit tests |
| `npm run test:resilience` | Run circuit breaker, retry, timeout, rate limiter, and cache tests |
| `npm run test:integration` | Run live 7-service distributed mesh integration tests via API Gateway |
| `npm run test:contract` | Run Kafka schema, OpenAPI 3.1, K8s/Helm, and PreSync migration contract tests |
| `npm run test:security` | Run zero-trust gateway, RBAC, CSRF, DoS, brute-force, MFA, upload & header security tests |
| `npm run validate:k8s` | Validate all 8 services × 3 Helm overlays, ArgoCD paths, and OpenAPI 3.1 contract |
| `npm run docker:env` | Generate `.env.docker` with isolated local credentials (pass `-- --force` to rotate) |
| `npm run docker:config` | Render and validate the resolved `compose.yaml` configuration |
| `npm run docker:up` | Build and start PostgreSQL, Redis, and all 8 microservices in Docker |
| `npm run docker:down` | Stop and remove local Docker Compose containers |
| `npm run docker:logs` | Follow logs for `api-gateway`, `identity-service`, `journey-service`, `alerting-service`, and `anomaly-service` |
| `npm run docker:status` | Display health and port status for running Docker Compose containers |

### App & Service-Specific Commands

| Target | Command | Description |
| :--- | :--- | :--- |
| **Admin Console** | `npm --prefix apps/web-admin run dev` | Generate local env + start Angular dev server |
| **Admin Console** | `npm --prefix apps/web-admin run build:local` | Build Admin Console with local development configuration |
| **Admin Console** | `npm --prefix apps/web-admin run build` | Generate production env + build optimized Angular bundle |
| **Admin Console** | `npm --prefix apps/web-admin run test` | Execute Angular Vitest test suite |
| **Anomaly Engine** | `cd services/anomaly-service && ./mvnw verify` | Compile, run unit/integration tests, and package Spring Boot JAR |
| **Android App** | `cd apps/mobile-android && ./gradlew testDebugUnitTest lintDebug` | Run Android unit tests and lint checks |
| **Service Extraction** | `node scripts/extract-service-repo.mjs` | Extract an individual microservice for standalone repository deployment |

---

## Testing & Quality Assurance

SafeRoam maintains a multi-tier automated test pyramid powered by the built-in Node.js test runner (`node --test`), Vitest, JUnit/Maven, and Gradle:

### Backend & Platform Test Pyramid (`npm test`)

| Test Suite | File | What It Verifies |
| :--- | :--- | :--- |
| **Unit** | `tests/unit.test.mjs` | Password strength & timing-safe comparison; `CoordinateCipher` & `VaultCipher` AES-256-GCM encryption/tamper detection; webhook SSRF host blocking; `MigrationRunner` idempotency & checksum drift detection; `OutboxRelayWorker` publish & dead-lettering |
| **Resilience** | `tests/resilience.test.mjs` | `CircuitBreaker` `CLOSED -> OPEN -> HALF_OPEN -> CLOSED` transitions & probe re-open; `withRetry` exponential backoff with jitter; `withTimeout` abort semantics; `SlidingWindowRateLimiter` & `MemoryCacheStore` TTL/LRU eviction |
| **Integration** | `tests/integration.test.mjs` | Full 7-service distributed mesh wired behind `api-gateway` exercising registration, login, contacts, journey sessions, pings, SOS alerts, unsafe zones, Evidence Vault, and admin operations |
| **Contract** | `tests/contract.test.mjs` | Kafka topic naming & v1.0 envelopes; canonical OpenAPI 3.1.0 coverage; Kubernetes manifests, ArgoCD GitOps paths, and Helm `dev`/`staging`/`prod` overlays; compiled PreSync `dist/migrate.js` artifacts across all 6 stateful services |
| **Security** | `tests/security.test.mjs` | Zero-trust header stripping & anti-spoofing, Admin RBAC enforcement, double-submit CSRF & Origin checks, body-size DoS caps, brute-force account lockout, TOTP MFA lifecycle, upload MIME/size enforcement, and security response headers |

### CI/CD Pipelines (`.github/workflows/`)
- **`microservices-ci.yml`**: Path-filtered matrix builds for all 7 Node.js services + Java `anomaly-service`, Helm `lint` & `template` checks across `dev`, `staging`, and `prod`, OCI container builds with SBOM & provenance (`ghcr.io/saferoam/*`), full test pyramid (`npm test`), and `npm run validate:k8s`.
- **`ci.yml`**: Cross-platform verification covering Java `./mvnw verify`, Android unit tests/lint/`bundleRelease` `.aab` artifact upload, plus **Gitleaks** secret scanning and **Trivy** SARIF vulnerability scanning.

---

## Production Build & Deployment

### 1. Kubernetes & ArgoCD GitOps (Backend Microservices)
All 8 backend services share the hardened Helm chart in `deploy/k8s/charts/saferoam-service` with environment-specific overlays (`values.yaml`, `values-dev.yaml`, `values-staging.yaml`, `values-prod.yaml`) under `deploy/k8s/services/<service>/`.

```bash
# Validate every service overlay, platform manifest, and OpenAPI contract
npm run validate:k8s

# Render a production Helm manifest locally before release
helm template api-gateway-prod deploy/k8s/charts/saferoam-service \
  -f deploy/k8s/services/api-gateway/values.yaml \
  -f deploy/k8s/services/api-gateway/values-prod.yaml
```

Platform manifests in `deploy/k8s/platform/` configure:
- Namespace isolation (`namespaces.yaml`)
- Strict Istio mTLS (`mtls-security.yaml`)
- Kubernetes Gateway API routing (`gateway-api.yaml`)
- External Secrets Store integration (`external-secrets-store.yaml`)
- OpenTelemetry Collector (`otel-collector.yaml`)
- ArgoCD root app and `ApplicationSet` (`deploy/k8s/gitops/`)

### 2. Frontend Deployments (Vercel)
Deploy `apps/web-client` (`app.saferoam.app`) and `apps/web-admin` (`admin.saferoam.app`) under the same registrable domain as the API Gateway (`api.saferoam.app`) so `SameSite=Strict` authentication cookies remain first-party:
- **Customer PWA**: Configured via `apps/web-client/vercel.json` (Vite output `dist`, strict CSP/HSTS/Permissions-Policy headers, immutable asset caching).
- **Admin Console**: Configured via `apps/web-admin/vercel.json` (Angular output `dist/admin/browser`, requires `SAFEROAM_API_ORIGIN=https://api.saferoam.app`).

### 3. Native Android Production Bundle (Google Play)
Configure signing environment variables (`SAFEROAM_KEYSTORE_PATH`, `SAFEROAM_KEYSTORE_PASSWORD`, `SAFEROAM_KEY_ALIAS`, `SAFEROAM_KEY_PASSWORD`) and `SAFEROAM_MAPS_API_KEY`, then build a minified, resource-shrunk `.aab`:

```bash
cd apps/mobile-android
./gradlew bundleRelease -PsaferoamEnvironment=production
```

Review [docs/PLAY_RELEASE_CHECKLIST.md](docs/PLAY_RELEASE_CHECKLIST.md) and [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) for pre-release smoke checks, secret creation, and zero-downtime key rotation procedures.

---

## Troubleshooting & FAQ

<details>
<summary><strong>Why do mutating API requests return <code>403 Forbidden: Missing or invalid CSRF token</code>?</strong></summary>

Browser mutations (`POST`, `PUT`, `PATCH`, `DELETE`) require double-submit CSRF protection. Call `GET /api/v1/auth/csrf` first so the gateway sets the `sr_csrf` cookie, then pass the returned `csrfToken` in the `X-CSRF-Token` request header. Also verify your request `Origin` is listed in `ALLOWED_ORIGINS`.
</details>

<details>
<summary><strong>How do I switch the Customer PWA between the built-in preview API and the live Docker API Gateway?</strong></summary>

By default, `apps/web-client/vite.config.ts` loads `mock-api.ts` when `SAFEROAM_API_PROXY_TARGET` is unset or points to `api.saferoam.app`. Set `SAFEROAM_API_PROXY_TARGET=http://localhost:4000` before running `npm run dev` to proxy `/api` and `/socket.io` directly to your local API Gateway.
</details>

<details>
<summary><strong>Both the PWA and Admin Console want port 3000 — how do I run them together?</strong></summary>

Start the PWA on port `3000` (`npm run dev`) and launch the Admin Console on port `4200`:
```bash
npm --prefix apps/web-admin run dev -- --port 4200
```
`http://localhost:4200` is pre-configured in the API Gateway's default `ALLOWED_ORIGINS`.
</details>

<details>
<summary><strong>A migration fails with <code>Migration checksum drift detected</code>. How should I resolve it?</strong></summary>

`MigrationRunner` hashes every migration's SQL with SHA-256 and compares it against `schema_migrations`. Never edit an already-applied migration in place; instead, restore the original migration SQL and append a new versioned migration (e.g., `002_...`).
</details>

<details>
<summary><strong>How do I rotate local Docker credentials?</strong></summary>

Run `npm run docker:env -- --force`, then recreate your Docker containers (`npm run docker:down -v && npm run docker:up`) so PostgreSQL initializes cleanly with the new password.
</details>

<details>
<summary><strong>The Android build fails with <code>Missing Android environment file</code> or missing <code>google-services.json</code>.</strong></summary>

Ensure `apps/mobile-android/.env.local` (or `.env.production` for production builds) defines `SAFEROAM_API_URL`, and copy `apps/mobile-android/app/google-services.json.example` to `apps/mobile-android/app/google-services.json` before running `./gradlew`.
</details>

---

## Contributing & Licensing

### Contribution Workflow
1. Create a feature branch from `main` (`git checkout -b feat/<short-description>`).
2. Keep changes scoped to their owning domain workspace (`apps/*`, `packages/contracts`, or `services/*`) and update `docs/openapi/v1.yaml` (then run `npm run generate:api-types`) whenever adding or modifying public API routes.
3. Run the full verification suite before opening a Pull Request:
   ```bash
   npm run build && npm run lint
   npm run typecheck:services && npm test && npm run validate:k8s
   ```
4. Never commit `.env*` secrets, keystores, or personal test data. Security vulnerabilities should be reported privately to the platform maintainers rather than opened as public issues.

### Additional Documentation
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Monorepo domain boundaries and service responsibilities
- [docs/KUBERNETES_MICROSERVICES_ARCHITECTURE.md](docs/KUBERNETES_MICROSERVICES_ARCHITECTURE.md) — Kubernetes, Helm, ArgoCD, and service mesh topology
- [docs/PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) — Production deployment, secret management, key rotation, and incident response
- [docs/DOCKER_DEVELOPMENT.md](docs/DOCKER_DEVELOPMENT.md) — Local Docker Compose guide
- [docs/PRIVACY_POLICY.md](docs/PRIVACY_POLICY.md) & [docs/PLAY_DATA_SAFETY.md](docs/PLAY_DATA_SAFETY.md) — Privacy commitments and Play Store data disclosures

### License
This repository is marked `"private": true` across its workspaces (`saferoam-monorepo`) and is currently **All Rights Reserved — Proprietary** (no open-source `LICENSE` file is distributed in this repository). Contact the repository owner before redistributing or using this software outside authorized deployments.
