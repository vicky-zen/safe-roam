# SafeRoam Architecture & Repository Guide

Welcome to the **SafeRoam** monorepo. This document describes the active repository structure, domain boundaries, and build commands.

---

## 1. Monorepo Directory Structure

```text
safe-roam/
├── apps/                                # FRONTEND & MOBILE APPLICATIONS
│   ├── mobile-android/                  # Native Android App (Kotlin / Jetpack Compose)
│   ├── web-admin/                       # Angular 21 Enterprise Operations Console
│   └── web-client/                      # React 19 + Vite Customer Safety PWA
│
├── services/                            # BACKEND MICROSERVICES
│   ├── api-gateway/                     # Edge Ingress, CSRF, Rate Limiting, Circuit Breakers
│   ├── identity-service/                # Authentication, MFA, Duress, Trusted Contacts
│   ├── journey-service/                 # Live Journeys, Encrypted Pings, Scheduled Check-ins
│   ├── alerting-service/                # Alert Lifecycle & Public Emergency Escalation Links
│   ├── community-service/               # Unsafe Zone Reporting & Community Verification
│   ├── evidence-service/                # Encrypted Evidence Vault & Upload Grants
│   ├── operations-service/              # Admin Governance, Audit Logs, Webhooks, Feature Flags
│   └── anomaly-service/                 # Java 17 Spring Boot Real-time Anomaly Engine
│
├── packages/                            # SHARED PLATFORM PACKAGES
│   └── contracts/                       # Shared Service Kit, Security Primitives, OpenAPI 3.1 (@saferoam/contracts)
│
├── deploy/k8s/                          # Helm Charts, ArgoCD GitOps & Platform Manifests
├── docs/                                # Architecture, Security, Privacy & Runbook Docs
├── scripts/                             # Operational & Validation Scripts
├── tests/                               # Unit, Integration, Resilience, Contract & Security Suites
├── compose.yaml                         # Local Docker Compose Microservice Stack
└── package.json                         # Root Workspace Orchestrator
```

---

## 2. Applications & Services Summary

### Applications (`apps/`)
- **`apps/web-client`**: Customer Safety PWA built with React 19, Vite, Tailwind CSS v4, and NIST FIPS 203 ML-KEM post-quantum encryption.
- **`apps/web-admin`**: Enterprise Operations Console built with Angular 21, PrimeNG, Chart.js, and Leaflet for live triage, governance, and zone moderation.
- **`apps/mobile-android`**: Native Android client built with Kotlin, Jetpack Compose, and Material3 featuring hardware panic triggers, offline ping buffering, and live tracking.

### Backend Services (`services/`)
- **`services/api-gateway`**: Edge router enforcing Origin allowlists, timing-safe double-submit CSRF, payload size caps, rate limiting, circuit breakers, and HMAC-signed gateway identity headers.
- **`services/identity-service`**, **`journey-service`**, **`alerting-service`**, **`community-service`**, **`evidence-service`**, **`operations-service`**: Domain-isolated Node.js microservices following Clean Architecture with PostgreSQL migrations and transactional outbox workers.
- **`services/anomaly-service`**: Java 17 Spring Boot microservice evaluating real-time spatial and temporal anomaly rules (Isolation Forest / LOF).

### Shared Packages (`packages/`)
- **`packages/contracts`** (`@saferoam/contracts`): Shared service bootstrap kit, HMAC identity verification, RFC 6238 TOTP MFA primitives, upload validation, Kafka event contracts, resilience primitives, and OpenAPI 3.1 specification.

---

## 3. Quick Start & Developer Scripts

Run these commands from the repository root:

```bash
# Run Customer Web PWA in development mode (port 3000)
npm run dev

# Build and lint the Customer Web PWA
npm run build && npm run lint

# Typecheck and build contracts + all 7 Node.js microservices
npm run typecheck:services && npm run build:services

# Run full automated test suite (unit, resilience, contract, integration, security)
npm test

# Validate Kubernetes manifests, Helm values, and OpenAPI 3.1 contract
npm run validate:k8s

# Build the Angular Admin Console locally
npm --prefix apps/web-admin run build:local
```

### Building Java Anomaly Service
```bash
cd services/anomaly-service
./mvnw clean compile
```

### Building Android Application
```bash
cd apps/mobile-android
./gradlew assembleDebug -PsaferoamEnvironment=local
```
