# 🛡️ SafeRoam — Full-Stack Personal Safety & Anomaly Detection System

SafeRoam is an enterprise personal safety and real-time anomaly intelligence platform built across a monorepo containing a native Kotlin Android application, a React customer web app, an Angular admin portal, a Node.js API Gateway, and a Spring Boot microservice.

---

## 🏗️ System Architecture

```mermaid
graph TD
    subgraph Clients & Frontends
        A[Mobile Android App<br/>Kotlin / Jetpack Compose] -->|HTTPS / WSS| D[API Gateway<br/>Node.js / TypeScript]
        B[Customer Web PWA<br/>React 19 / Vite / Tailwind v4] -->|HTTPS / WSS| D
        C[Enterprise Admin Console<br/>Angular 21 / PrimeNG] -->|HTTPS| D
    end

    subgraph Domain Microservices
        D -->|HMAC-Signed Identity| S[Domain Services<br/>identity · journey · alerting<br/>community · evidence · operations]
        S -->|PostgreSQL| E[(Domain Databases)]
        D -->|Rate Limits / Cache| F[(Redis)]
        S -->|Transactional Outbox| G[Apache Kafka]
        G -->|Signal Stream| H[Java Anomaly Engine<br/>Spring Boot 3.3 / Flyway]
    end
```

---

## Workspace Package & App Inventory

| Directory | Type | Tech Stack | Description |
| :--- | :--- | :--- | :--- |
| [`apps/mobile-android`](apps/mobile-android) | Native Mobile | Kotlin 2.0, Jetpack Compose, Material3, Retrofit, Room | Android client featuring hardware panic listeners, offline ping buffering, live map tracking, and fake call simulation. |
| [`apps/web-client`](apps/web-client) | Web PWA | React 19, Vite, Tailwind CSS v4, `@noble/post-quantum` | Customer PWA with NIST FIPS 203 ML-KEM post-quantum session encryption, live trip monitoring, check-ins, and Evidence Vault. |
| [`apps/web-admin`](apps/web-admin) | Enterprise Admin | Angular 21, PrimeNG, Chart.js, RxJS | Operations console for distress triage, live map operations, audit governance, and zone moderation. |
| [`services/api-gateway`](services/api-gateway) | Edge API Gateway | Node.js 20+, TypeScript | Unified ingress routing, double-submit CSRF, HMAC-signed identity propagation, rate limiting, and circuit breakers. |
| [`services/*-service`](services) | Domain Microservices | Node.js 20+, PostgreSQL, Outbox Pattern | Independent `identity`, `journey`, `alerting`, `community`, `evidence`, and `operations` services with PreSync migrations. |
| [`services/anomaly-service`](services/anomaly-service) | Anomaly Microservice | Java 17, Spring Boot 3.3, Flyway, LOF / Isolation Forest | Real-time stream processing engine evaluating anomaly rules, entity risk scoring, and webhook notifications. |
| [`packages/contracts`](packages/contracts) | Shared Service Kit | TypeScript (`@saferoam/contracts`) | OpenAPI 3.1 contract, Kafka event schemas, security primitives, resilience primitives, and repository migration helpers. |

---

## Key Safety Capabilities

- **Post-Quantum Encryption**: NIST FIPS 203 `ML-KEM-768` / `ML-KEM-1024` key encapsulation with `HKDF-SHA-256` and `AES-256-GCM` for session protection and Evidence Vault payloads.
- **Live Travel Sessions**: High-frequency location ping tracking with offline fallback buffering.
- **Hardware Panic Button**: Hardware key combination triggers SOS on Android (5x Power / 3x Volume press listeners).
- **Covert Duress Escalation**: Signing in with a secondary duress password preserves normal UI behavior while silently escalating alerts.
- **Dead Man's Switch Check-ins**: Automated safety countdown timers with escalation on missed check-ins.
- **Real-time Emergency Facilities**: Location-aware discovery of nearby police stations, hospitals, and pharmacies via OpenStreetMap Overpass.
- **Real-time Anomaly Intelligence**: LOF & Isolation Forest models detect off-route deviations, prolonged stops, and signal dropouts.
- **Kubernetes & GitOps Ready**: Helm charts, ArgoCD ApplicationSets, Istio mTLS, External Secrets, and OTel collector manifests in `deploy/k8s/`.

---

## Quick Start & Verification Commands

```bash
# Start Customer Web PWA (port 3000)
npm run dev

# Build and lint the Customer Web PWA
npm run build && npm run lint

# Typecheck and build all 7 Node.js microservices + contracts
npm run typecheck:services && npm run build:services

# Run unit, integration, contract, and resilience test suites
npm test

# Validate Kubernetes manifests, Helm values, and OpenAPI 3.1 contract
npm run validate:k8s

# Build the Angular Admin Console locally
npm --prefix apps/web-admin run build:local
```

### Docker Compose Local Stack

```bash
npm run docker:env
npm run docker:up
npm run docker:status
```

### Java Anomaly Engine & Native Android

```bash
# Anomaly Engine
cd services/anomaly-service && ./mvnw clean spring-boot:run

# Android Debug Build
cd apps/mobile-android && ./gradlew assembleDebug -PsaferoamEnvironment=local
```

---

## Further Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — Domain boundaries and monorepo structure.
- [KUBERNETES_MICROSERVICES_ARCHITECTURE.md](docs/KUBERNETES_MICROSERVICES_ARCHITECTURE.md) — Microservices, Helm, ArgoCD, and service mesh topology.
- [PRODUCTION_RUNBOOK.md](docs/PRODUCTION_RUNBOOK.md) — Deployment, secret management, key rotation, and incident response.
- [DOCKER_DEVELOPMENT.md](docs/DOCKER_DEVELOPMENT.md) — Local Docker Compose workflow.
