# 🛡️ SafeRoam — Full-Stack Personal Safety & Anomaly Detection System

SafeRoam is an enterprise personal safety and real-time anomaly intelligence platform built across a monorepo containing a native Kotlin Android application, a React customer web app, an Angular admin portal, a Node.js API Gateway, and a Spring Boot microservice.

---

## 🏗️ System Architecture

```mermaid
graph TD
    subgraph Clients & Frontends
        A[Mobile Android App<br/>Kotlin / Jetpack Compose] -->|HTTPS / WSS| D[Node.js Core API Gateway<br/>Express / Prisma / Socket.io]
        B[Customer Web App<br/>React 18 / Vite / Tailwind] -->|HTTPS / WSS| D
        C[Enterprise Admin Portal<br/>Angular 17+ / PrimeNG] -->|HTTPS| D
    end

    subgraph Core Backend & Microservices
        D -->|PostgreSQL| E[(Database)]
        D -->|Cache / Locks| F[(Redis)]
        D -->|Kafka Events| G[Apache Kafka]
        G -->|Signal Stream| H[Java Anomaly Engine<br/>Spring Boot 3.3 / Flyway]
        H -->|HMAC Webhooks / REST| D
    end
```

---

## 📦 Workspace Package & App Inventory

| Directory | Type | Tech Stack | Description |
| :--- | :--- | :--- | :--- |
| [`apps/mobile-android`](file:///d:/safe-roam/apps/mobile-android) | Native Mobile | Kotlin 2.0, Jetpack Compose, Material3, Retrofit, Room | Android client featuring hardware panic listeners, offline ping buffering, live map tracking, and fake call simulation. |
| [`apps/web-client`](file:///d:/safe-roam/apps/web-client) | Web App | React 18, Vite, Tailwind CSS, Lucide Icons | Responsive customer portal for live trip monitoring, check-in setup, and safety map navigation. |
| [`apps/web-admin`](file:///d:/safe-roam/apps/web-admin) | Enterprise Admin | Angular 17+, PrimeNG, Chart.js, RxJS | Enterprise moderation dashboard for system metrics, user escalation inspection, and anomaly rule configuration. |
| [`services/core-api`](file:///d:/safe-roam/services/core-api) | REST & Socket API | Node.js 20, Express, Prisma ORM, TypeScript | API Gateway handling JWT authentication, duress login, session persistence, safe zones, evidence storage, and rate limiting. |
| [`services/anomaly-service`](file:///d:/safe-roam/services/anomaly-service) | Anomaly Microservice | Java 17, Spring Boot 3.3, Flyway, LOF / Isolation Forest | Real-time stream processing engine evaluating anomaly rules, entity risk scoring, and webhook notifications. |
| [`packages/ts-types`](file:///d:/safe-roam/packages/ts-types) | Shared Library | TypeScript (`@saferoam/shared`) | Common Data Transfer Objects (DTOs), API contracts, and domain interfaces shared across web and Node services. |

---

## ✨ Key Safety Capabilities

- **🚀 Live Travel Sessions**: High-frequency location ping tracking with offline SQLite fallback buffering (`OfflinePingDao`).
- **🚨 Hardware Panic Button**: Hardware key combination triggers SOS (5x Power Button / 3x Volume Button press listeners).
- **🎭 Duress Password Escalation**: Logging in with a secondary duress password activates full UI functionality while covertly triggering alert escalation on the backend.
- **⏱️ Dead Man's Switch Check-ins**: Automated safety countdown timers with SMS/FCM notification escalation on missed check-ins.
- **📍 Real-time Emergency Facilities**: Location-aware discovery of nearby police stations, hospitals, and pharmacies via OpenStreetMap Overpass integration (`/api/geocode/nearby`).
- **🤖 Real-time Anomaly Intelligence**: LOF (Local Outlier Factor) & Isolation Forest algorithms detect off-route deviations, prolonged stops, and signal dropouts.
- **🔒 Webhook Engine**: HMAC-SHA256 signed event delivery with exponential backoff retries.

---

## 🛠️ Prerequisites

Before getting started, ensure you have installed:
- **Node.js**: `v20.x` or higher
- **pnpm**: `v9.x` or higher (`npm i -g pnpm`)
- **Java JDK**: `17` or higher (for `anomaly-service`)
- **Maven**: `3.9+` (or use `./mvnw` wrapper)
- **Android Studio**: Ladybug / SDK 35 (for `mobile-android`)
- **PostgreSQL**: `15+` & **Redis**: `7+` (optional for local dev if mock modes are enabled)

---

## ⚡ Quick Start & Development Commands

### Complete backend with Docker

Docker Compose runs PostgreSQL, Redis, the Node API, its dedicated worker, and the private Java anomaly service:

```powershell
node scripts/generate-docker-env.mjs
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker ps
```

The API is exposed at `http://localhost:4000` and anomaly health at `http://localhost:8081/health`. See [`docs/DOCKER_DEVELOPMENT.md`](docs/DOCKER_DEVELOPMENT.md) for health checks, logs, shutdown, and data-volume guidance.

### Run services directly

From the repository root:

```bash
# 1. Install all monorepo node dependencies
pnpm install

# 2. Build the shared contracts package
pnpm build:shared

# 3. Start Node Core API Gateway in development mode (port 4000)
pnpm dev:api

# 4. Start React Web Client in development mode (port 5173)
pnpm dev:client

# 5. Start Angular Admin Portal in development mode (port 4200)
pnpm dev:admin

# 6. Run all web dev servers concurrently
pnpm dev:all
```

### Running Java Anomaly Engine
```bash
cd services/anomaly-service
mvn clean spring-boot:run
```

### Building Native Android App
```bash
cd apps/mobile-android
./gradlew assembleDebug -PsaferoamEnvironment=local
```

---

## ⚙️ Environment Configuration

1. Copy `.env.example` to `.env` in `services/core-api`:
   ```bash
   cp services/core-api/.env.example services/core-api/.env
   ```
2. Update required variables:
   - `DATABASE_URL`: PostgreSQL connection string.
   - `JWT_PRIVATE_KEY_BASE64` & `JWT_PUBLIC_KEY_BASE64`: RS256 keypair for JWT signing.
   - `INTERNAL_HMAC_SECRET`: 32-byte secret for M2M communication with `anomaly-service`.

---

## 📖 Further Documentation & Audit Reports

- [ARCHITECTURE.md](file:///d:/safe-roam/docs/ARCHITECTURE.md) — Detailed domain boundaries and monorepo guidelines.
