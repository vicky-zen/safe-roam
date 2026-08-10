# SafeRoam Architecture & Repository Guide

Welcome to the **SafeRoam** monorepo! This document describes the structure, domain boundaries, and build orchestration for developers and maintainers.

---

## 1. Monorepo Directory Structure

```text
safe-roam/
├── apps/                                # FRONTEND & MOBILE APPLICATIONS
│   ├── mobile-android/                  # Native Android App (Kotlin / Jetpack Compose)
│   ├── web-admin/                       # Angular Enterprise Admin Portal Dashboard
│   └── web-client/                      # React + Vite Customer Web App
│
├── services/                            # BACKEND MICROSERVICES & APIS
│   ├── anomaly-service/                 # Java 17 Spring Boot Real-time Anomaly Intelligence Engine
│   └── core-api/                        # Express + Prisma REST & WebSocket API Gateway
│
├── packages/                            # SHARED LIBRARIES & CONTRACTS
│   └── ts-types/                        # Shared TypeScript DTOs & Domain Interfaces (@saferoam/shared)
│
├── docs/                                # Project Architecture & Integration Documentation
├── package.json                         # Root workspace script orchestrator
└── pnpm-workspace.yaml                  # Monorepo pnpm workspace configuration
```

---

## 2. Applications & Services Summary

### Applications (`apps/`)
- **`apps/web-client`**: Customer Web App built with React 18, Vite, and Tailwind CSS. Provides live safety tracking, check-in setup, and safety map navigation.
- **`apps/web-admin`**: Enterprise Admin & Moderation Portal built with Angular 17+. Provides system configuration, user management, audit log inspection, and anomaly rule configuration.
- **`apps/mobile-android`**: Native Android app built with Kotlin, Jetpack Compose, and Material3. Includes background location tracking, SOS panic button, and fake call setup.

### Backend Services (`services/`)
- **`services/core-api`**: Express REST API & WebSocket server using Prisma ORM with PostgreSQL & Redis. Manages authentication, user sessions, safe zones, evidence storage, and live sockets.
- **`services/anomaly-service`**: Microservice built with Java 17, Spring Boot 3.3, Flyway, and Apache Kafka. Executes anomaly algorithms (Isolation Forest, LOF), rule evaluation engines, risk snapshotting, and webhook event delivery.

### Packages (`packages/`)
- **`packages/ts-types`** (`@saferoam/shared`): Common TypeScript contracts and type definitions shared across `core-api`, `web-client`, and `web-admin`.

---

## 3. Quick Start & Developer Scripts

Run these commands from the repository root:

```bash
# Install all node workspace dependencies
pnpm install

# Run backend API service in dev mode
pnpm dev:api

# Run React Web Client in dev mode
pnpm dev:client

# Run Angular Admin Portal in dev mode
pnpm dev:admin

# Run all web dev servers in parallel
pnpm dev:all

# Build shared contracts
pnpm build:shared

# Build all web apps & Node services
pnpm build:all
```

### Building Java Anomaly Service
```bash
cd services/anomaly-service
mvn clean compile
```

### Building Android Application
```bash
cd apps/mobile-android
./gradlew build
```
