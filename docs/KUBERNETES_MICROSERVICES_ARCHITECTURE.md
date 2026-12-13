# SafeRoam Cloud-Agnostic Kubernetes & Microservices Architecture

This document is the operational blueprint for SafeRoam's Domain-Oriented Microservice Architecture (DOMA) on Kubernetes.

## 1. Domain Boundaries & Kubernetes Namespaces

| Namespace | Domain | Microservices | Backing Data | Scaling Policy |
| :--- | :--- | :--- | :--- | :--- |
| `saferoam-edge` | Edge Perimeter | `api-gateway` | Managed Redis | HPA (CPU 65%, 2–15 pods) |
| `saferoam-core` | Core Identity, Community & Vault | `identity-service`, `community-service`, `evidence-service` | `identity_db`, `community_db`, `vault_db`, S3 | HPA (CPU 70%, 2–10 pods) |
| `saferoam-safety` | Real-Time Safety Critical Path | `journey-service`, `anomaly-service` (Java 17), `alerting-service` | `journey_db`, `anomaly_db`, `alerting_db`, Managed Kafka, Redis | KEDA (Kafka consumer lag) + HPA |
| `saferoam-ops` | Enterprise Administration | `operations-service` | `ops_db`, Managed Kafka | HPA (CPU 70%, 2–6 pods) |
| `saferoam-platform` | Shared Platform Plumbing | ArgoCD, KEDA, External Secrets, OpenTelemetry Collector | Cluster-scoped | Managed platform controllers |

## 2. Event-Driven Communication & Transactional Outbox

All asynchronous cross-domain workflows use versioned envelopes from `@saferoam/contracts` over Managed Kafka:

- `location.signals`: Emitted by `journey-service` after durable AES-256-GCM commit; consumed by `anomaly-service`.
- `journey.lifecycle`: Emitted on journey start, snooze, SOS, and end; consumed by `anomaly-service` and `operations-service`.
- `anomaly.created`: Emitted by `anomaly-service` (off-route, prolonged stop, loss of signal, late arrival); consumed by `alerting-service`.
- `identity.duress_detected`: Emitted covertly by `identity-service` on duress authentication; consumed by `alerting-service`.
- `checkin.missed`: Emitted when a scheduled check-in passes its deadline; consumed by `alerting-service`.
- `alert.escalated` & `audit.events`: Consumed by `operations-service` for enterprise dashboards and immutable audit trails.

Synchronous service-to-service queries use internal HTTP/gRPC contracts (`packages/contracts/src/proto/saferoam_internal.proto`) over strict cluster-wide mTLS.

## 3. Zero-Trust Security Controls

- **Strict mTLS**: Cluster-wide `PeerAuthentication` (`STRICT`) plus per-service `AuthorizationPolicy` manifests enforce least-privilege service identities.
- **Default-Deny NetworkPolicies**: Every microservice declares explicit allowed ingress namespaces and database/Redis/Kafka egress ports. `anomaly-service` has zero public ingress.
- **Pod Security Admission**: All application namespaces enforce Kubernetes `restricted` PSS (non-root UID `10001`, `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, `RuntimeDefault` seccomp).
- **External Secrets**: Zero static secrets in Git. All credentials are synced dynamically via `ExternalSecret` resources backed by Vault, AWS Secrets Manager, or GCP Secret Manager.

## 4. Deployment & GitOps Workflow (Helm + ArgoCD)

```bash
# 1. Bootstrap DOMA namespaces, Gateway API, mTLS, External Secrets, and OTel Collector
kubectl apply -f deploy/k8s/platform/namespaces.yaml
kubectl apply -f deploy/k8s/platform/

# 2. Bootstrap ArgoCD App-of-Apps (reconciles all 8 services across dev/staging/prod)
kubectl apply -f deploy/k8s/gitops/root-app.yaml
```

## 5. Transitioning to Independent Service Repositories (Polyrepo)

Each service in `services/` has zero source imports from sibling services and depends only on the publishable `@saferoam/contracts` package. To extract any service into its own Git repository:

```bash
node scripts/extract-service-repo.mjs journey-service ../saferoam-journey-service
```

This generates a standalone repository containing the service source, hardened multi-stage `Dockerfile`, self-contained Helm chart, and independent GitHub Actions CI/CD workflow.

## 6. Clean Architecture, Persistence & Resilience Standards

Every Node.js microservice in `services/` follows strict Clean Architecture layers:

- **`src/domain/`**: Pure entities, security/crypto invariants (`CoordinateCipher`, `VaultCipher`, timing-safe password/duress hashing, outbound webhook URL validation), and repository port interfaces.
- **`src/application/`**: SOLID use-case services orchestrating domain rules, idempotency checks, and transactional outbox event emission.
- **`src/infrastructure/`**: Versioned PostgreSQL SQL migrations (`migrations.ts`), compiled PreSync migration runner (`src/migrate.ts` -> `dist/migrate.js`), parameterized `$1..$N` PostgreSQL repository adapters, and hermetic in-memory adapters for zero-dependency test verification.
- **`src/app.ts` & `src/index.ts`**: Dependency-injected HTTP presentation adapter and thin production bootstrap wiring PostgreSQL when `DATABASE_URL` is configured.

Shared platform resilience (`@saferoam/contracts`) provides:
- Per-upstream **Circuit Breakers** (`CLOSED` -> `OPEN` -> `HALF_OPEN`) in `api-gateway` with Prometheus state gauges and `/health/upstreams` inspection.
- **Exponential Backoff with Jitter** (`withRetry`) for safe idempotent reads and **Strict Deadline Timeouts** (`withTimeout`).
- **Sliding-Window & Redis Rate Limiters**, **TTL/LRU Cache**, and **Transactional Outbox Relay Worker**.
- Canonical **OpenAPI 3.1.0** specification (`packages/contracts/openapi.yaml`).

## 7. Automated Verification & Quality Gates

```bash
# Compile contracts + all 7 microservices and run Unit, Resilience, Integration, and Contract tests
npm test

# Validate all 8 services × 3 environments (dev, staging, prod) + OpenAPI 3.1 contract
npm run validate:k8s

# Strict TypeScript typechecking across all microservices
npm run typecheck:services
```

All legacy monolith routes have been fully migrated to the domain microservices above and the deprecated monolith has been decommissioned.

