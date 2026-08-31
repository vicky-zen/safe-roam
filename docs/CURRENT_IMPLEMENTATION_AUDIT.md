# SafeRoam Current Implementation Audit

**Audit date:** 31 August 2026  
**Scope:** Source code, configuration, migrations, tests, build outputs, and deployment documentation currently present in this repository.  
**Purpose:** Describe what SafeRoam does today, how its principal flows work, what was verified, and which planned capabilities remain incomplete or operator-dependent.

This report describes the repository as implemented. It does not treat the original production plan or older architecture documentation as proof that a capability exists.

## Executive assessment

SafeRoam is now a substantial multi-client safety platform rather than the original simulation. Its core production path is implemented around an Express/TypeORM API, PostgreSQL, Redis-backed durable work, a private Java anomaly service, a React PWA, an Angular operations console, and a native Android application targeting API 36.

The strongest implemented path is the authenticated journey lifecycle: create a journey, collect encrypted location pings, evaluate anomalies, persist alerts before attempting delivery, notify trusted contacts, accept a contact response, and expose a human-initiated 112 handoff. Cookie authentication, CSRF defenses, private HMAC service authentication, encrypted server-side telemetry/evidence, hashed grants, queue idempotency, and database-backed delivery attempts are present in source.

The repository is not yet production-complete. Several important gaps are operational, not cosmetic:

- Duress authentication is indistinguishable to the client and preserves the duress claim, but it does not currently dispatch the planned covert trusted-contact alert.
- The Java late-arrival rule exists and is tested, but no runtime service invokes it.
- The admin webhook UI and API route mounts do not agree, and the live-operations Socket.IO client does not agree with the server path or event names.
- One authenticated Socket.IO location event does not repeat the journey-ownership authorization used by the subscription event.
- The shared OpenAPI document is partial and is not the generator source for both TypeScript and Kotlin DTOs.
- Android offline replay lacks stable request idempotency, and several settings are stored but do not alter runtime behavior.
- Full browser E2E, emulator-backed integration, chaos, and physical-device background acceptance testing remain outstanding.

The current code builds cleanly across the web applications and API. The audited API, Java, and Android unit tests pass; Android compilation and lint complete with no lint errors. Production release still requires infrastructure, secrets, signing, deployment, migration, backup, and store-account work outside the repository.

## Status terminology

| Status | Meaning |
|---|---|
| Implemented | Runtime source and its principal wiring are present. |
| Verified | Implemented and exercised during this audit by a build, test, or static validation. |
| Partial | Some layers exist, but the complete user-visible or operational flow does not. |
| Operator-dependent | Code/configuration exists, but an external account, credential, infrastructure action, or production validation is still required. |
| Dormant | Source exists but is excluded, disabled, or not called by the runtime path. |

## Repository architecture

| Area | Current implementation |
|---|---|
| User web client | React 19 + Vite progressive web application |
| Operations client | Angular 21 standalone application with PrimeNG |
| Native client | Kotlin/Jetpack Compose Android app; minimum API 24, compile/target API 36 |
| Core backend | Express 5, TypeScript, TypeORM, PostgreSQL |
| Background work | Dedicated API worker using BullMQ, Redis, and PostgreSQL reconciliation |
| Anomaly service | Spring Boot 3.3.5 on Java 17, called through private HMAC-authenticated HTTP |
| Shared contracts | `@saferoam/shared` TypeScript types plus a partial handwritten OpenAPI document |
| Delivery/integrations | Firebase Admin/RTDB/FCM, Twilio SMS, SMTP email, S3-compatible object storage |
| Hosting definitions | Vercel for both web clients; Railway service definitions for API, worker, and anomaly service |

The repository currently contains approximately 200 Express route declarations, 36 TypeORM entity definitions, 58 Android screen files, and 21 Angular feature/component areas.

```mermaid
flowchart LR
    PWA[React PWA] -->|Strict cookies + CSRF| API[Express API]
    Admin[Angular admin] -->|Admin cookies + CSRF| API
    Android[Android app] -->|OkHttp cookie jar| API
    API --> PG[(PostgreSQL)]
    API --> Redis[(Redis)]
    API -->|Private HMAC HTTP| Java[Java anomaly service]
    Java -->|HMAC callback| API
    Worker[Dedicated worker] --> PG
    Worker --> Redis
    Worker --> FCM[Firebase / FCM]
    Worker --> SMS[Twilio SMS]
    Worker --> Email[SMTP]
    API --> Storage[S3-compatible storage]
    PWA -->|Session-scoped custom token| FCM
```

Kafka is not part of the production-critical path. Its adapter remains optional and disabled by default.

## End-to-end functional flows

### 1. Registration, login, refresh, and logout

1. A browser or Android client registers or submits credentials to `/api/v1/auth`.
2. Passwords are verified with bcrypt. Login compares both normal and configured duress credentials without exposing which path matched.
3. The API issues short-lived access and rotating refresh cookies. Browser access and refresh values are never returned in response bodies.
4. Browser mutations use a double-submit CSRF cookie/header. The Android client identifies itself through `X-SafeRoam-Client: android`, has no browser origin, and uses its native cookie flow.
5. Access refresh rotates persisted refresh-token state. The `is_duress` claim survives refresh.
6. Logout revokes the current refresh session; logout-all revokes all sessions for the user.

Browser cookies use `HttpOnly`, `Secure`, and `SameSite=Strict` in production. Admin cookies have separate names and session handling. Android retains its access cookie only in memory and persists refresh material in Keystore-backed encrypted preferences. No bearer token is placed in Android UI state, DataStore, logs, or an authorization header.

Additional account flows include OTP send/verify/resend, forgot/reset password, duress-password setup, password change, session health, active device/session inspection and revocation, TOTP enable/verify/disable, personal-data export, and location-data purge.

**Known gap:** a duress login does not currently create or dispatch the covert data-only contact alert described by the production plan.

### 2. Journey creation and location ingestion

1. The user chooses a destination and estimated duration in the PWA or Android app.
2. The API creates a `TravelSession`, associated route information, and capability metadata.
3. The client samples location. The PWA schedules 30-second ticks in a Web Worker and obtains geolocation on the main thread. Android uses a foreground location service and persists offline pings in Room.
4. The client sends a single ping or batch to `/api/v1/sessions`. PWA batches include stable idempotency metadata and are flushed in timestamp order.
5. The API validates the payload, encrypts private coordinates as an AES-256-GCM envelope, and commits the authoritative location record to PostgreSQL.
6. Only after the database commit does the API publish an expiring delivery copy to Firebase RTDB.
7. The API builds decrypted in-memory journey context and calls the private Java service. Java does not need plaintext location columns or direct access to private journey tables.
8. Ending a journey revokes contact/tracking grants, removes its Firebase delivery copy, and makes old tracking tokens unusable.

Completed endpoints contribute to known-stop learning. At most one visit is counted per journey; endpoints within 50 metres are grouped and promoted after three visits.

### 3. Anomaly detection and fallback

The Node-to-Java request and Java-to-Node callback are signed with HMAC-SHA256 over timestamp, HTTP method, path, and raw body. Java rejects timestamps outside the 30-second window and uses Redis to reject replayed signatures.

Operational Java rules are:

- Off-route: more than 300 metres from the planned route for two consecutive pings.
- Prolonged stop: stationary for at least ten minutes outside a known stop.
- Loss of signal: five minutes normally or three minutes for an iOS PWA, skipped while snoozed or at a known stop. A scheduled scanner evaluates this every 60 seconds.

The late-arrival rule implements the intended ten-minute threshold and has tests, but is not registered with a runtime scanner. It is therefore partial rather than operational.

If Java times out three consecutive times at its three-second limit, a Redis-backed circuit breaker opens for 60 seconds. One half-open probe can close it. While open, Node continues the silence/loss-of-signal fallback and creates operational incidents on breaker transitions.

Java's checked-in production detector evaluates rule components and stops after the first match. It does not explicitly sort multiple simultaneous findings by severity. Older model/controller sources and model-registry code are excluded by the Maven build; current ML scoring is a deterministic stub and should not be represented as an active ML platform.

### 4. Alert persistence, delivery, and escalation

1. An anomaly, SOS, missed check-in, or other trigger derives an idempotency key from journey, alert type, and minute bucket.
2. The alert and every intended delivery attempt are written to PostgreSQL before external delivery starts.
3. `alert_queue` rows move through `pending`, `processing`, `retrying`, `delivered`, `dead_letter`, or `cancelled`.
4. Workers claim rows with PostgreSQL locking and `SKIP LOCKED`, making parallel workers safe. Failed work is capped at five attempts and stores exponential next-attempt metadata.
5. BullMQ provides immediate nudges while a 30-second database reconciliation loop ensures PostgreSQL remains the source of truth.

For critical alerts, SOS, duress-class alerts, and missed check-ins, FCM and SMS attempts are created together and dispatched concurrently. Lower-severity alerts start with FCM and retain a prewritten, cancelled SMS attempt that is activated immediately when FCM fails. SMTP handles email work where configured.

Escalation behavior currently implemented is:

- Known stop: priority-1 contact with a five-minute response window.
- Risk score below 50: priority-1 contact with a three-minute initial window.
- Normal chain: priority levels 1, 2, and 3, then all remaining contacts; normal windows are 4, 3, and 2 minutes.
- Risk score above 70: three-minute windows.
- SOS: all active contacts immediately and concurrently.
- Authenticated contact response: cancel pending levels and outstanding grants.
- Exhausted chain: create a `manual_handoff_requested` event for contacts and operations.

Clients present a human-initiated `tel:112`/`ACTION_DIAL` action. The platform does not automatically call emergency services. `emergency_services_called` is retained only for legacy read compatibility; current terminal state uses manual handoff request/confirmation.

### 5. Trusted tracking and contact response

Journey share links use 32-byte random tokens whose hashes, not plaintext values, are durable. A successful exchange returns a grant scoped to one active journey. Grants expire and are revoked immediately when the journey ends, preventing historical tracking.

The public tracking client receives only the active journey projection. It can poll the API and use a short-lived Firebase custom token for live updates. Contact response links are independently scoped and can acknowledge safety or record that a person called 112. A valid response cancels pending escalation levels.

### 6. Scheduled check-ins

Users can create, inspect, confirm, and cancel check-ins. Durable jobs schedule a reminder 15 minutes before the deadline. An idempotent 60-second scanner marks overdue records missed and enters them into the persisted alert/delivery path. API restarts do not depend on in-process timers for correctness.

### 7. Evidence

Text evidence is encrypted using AES-256-GCM before durable persistence. Media is encrypted before upload to S3-compatible object storage. PostgreSQL stores the authoritative metadata. Downloads use short-lived signed grants, with a development-only in-memory fallback when Redis is unavailable. The PWA can capture photo, text, and foreground audio and can create a client-side jsPDF export; Android provides camera, audio, text, upload, and export flows.

### 8. Unsafe zones and nearby assistance

Authenticated users can read the public unsafe-zone projection, submit reports, vote, and flag content. Public coordinates remain visible, while reporter identity and audit information are held separately from that projection. Clients also expose nearby emergency-service discovery and map/deep-link assistance.

### 9. Administration and operations

The Angular console uses an admin cookie session and a route guard, while the API exposes role/permission middleware and audit events. The console provides dashboard, users, journeys, alerts, zones, escalations, analytics, audit logs, live operations, intelligence, risk/fraud, incidents, governance, feature flags, data exploration, automation, security operations, and webhook screens.

Most screens use typed API data rather than fixtures. The “AI Copilot” endpoint is currently a database-backed keyword/heuristic helper, not a hosted AI or language-model integration.

The live-operations screen can load its REST snapshot, but its real-time layer is not correctly wired: the client uses the default Socket.IO path while the server uses `/api/socket.io`, and the client/server event names do not match. Webhook management is also broken from the bundled client because the client calls `/admin/webhooks...` while the server mounts those root-style routes directly below `/admin`.

## Implemented feature inventory

### React PWA

| Area | Available functionality | Status/limitations |
|---|---|---|
| Authentication | Register, login, cookie refresh, logout, session restoration | Implemented; no dedicated PWA forgot/reset screen |
| Home | Active-state summary, quick safety actions, status feedback | Implemented |
| Journeys | Start, active monitoring, end, history/detail, share link, snooze 15/30/60 | Implemented |
| Offline tracking | IndexedDB ping queue, ordered batch replay, batch idempotency | Implemented |
| Background behavior | Web Worker tick scheduling, service worker/offline shell | Best effort; suspended browsers cannot guarantee GPS |
| SOS | Immediate SOS plus shake detection and two-second cancellation | Implemented; iOS sensor permission starts from user gesture |
| Shake rule | Three acceleration spikes over 25 m/s² in 1.5 seconds | Implemented |
| Battery | Warnings at 15% and 8% where Battery API exists | Implemented with browser capability limits |
| Contacts | Add and list trusted contacts | Partial; edit/delete/reorder UI is not complete |
| Check-ins | Create, list, confirm, cancel | Implemented |
| Alerts | Alert list and status presentation | Partial; detailed read/delete workflow is limited |
| Evidence | Photo, text, foreground audio, jsPDF export | Implemented; audio stops on foreground/visibility loss and is capped |
| Unsafe zones | List, report, vote, external map link | Implemented; not a rich embedded map UI |
| Tracking | Web Share/copy link, public REST/Firebase tracking | Implemented |
| Fake call | Local scheduling for 5, 10, or 30 seconds | Implemented, device-local only |
| PWA installation | Manifest, install prompt, service worker, FCM worker | Implemented; no explicit “update available” workflow |
| Async UX | Loading, empty, error, offline states | Implemented across the compact application |

The PWA explicitly explains that browser monitoring is best-effort, especially on iOS, and recommends Android for reliable background operation. There is no browser E2E or unit suite in the current package.

### Angular admin

The application has lazy standalone route areas for:

- dashboard and analytics;
- users and user-linked journeys, alerts, contacts, zones, and evidence;
- journeys, alerts, zones, and escalation operations;
- audit logs and live operations;
- user intelligence, risk/fraud, incidents, and support-ticket API operations;
- governance, roles, permissions, and temporary grants;
- feature flags and campaigns at the API layer;
- allowlisted data explorer queries;
- automation rules;
- security events/threats;
- webhooks and webhook delivery data.

Shared client behavior includes cookie credentials, CSRF propagation, canonical `/api/v1` rewriting, session restoration, authentication guards, loading/error states, and theme/sidebar preferences stored without credentials.

Partial or broken areas:

- live Socket.IO updates do not currently connect to the server contract;
- webhook screen URLs do not match the mounted API paths;
- support tickets and campaigns have API capabilities but no equivalent dedicated navigation area in the inspected route tree;
- frontend guarding is authentication-focused; authorization must continue to be enforced by API permission middleware;
- Leaflet CSS is injected from `unpkg`, while the deployed CSP permits local styles only, so deployed map styling may be blocked;
- no meaningful admin automated test suite was identified.

### Android application

The Android client includes 58 Compose screen files covering these functional groups:

- splash, onboarding, permission onboarding, login, registration, OTP, forgot/reset password;
- home, journey start, route preview, active journey, SOS confirmation/dashboard, warning/emergency, completion, history, detail, and sharing;
- trusted public tracking, tracking completion, and emergency/contact response;
- trusted-contact list, add, edit, detail, and escalation priority;
- check-in create, list, detail, and missed states;
- alert center, alert detail, emergency-trusted contact, and live tracking;
- evidence journal and evidence capture;
- safety maps, unsafe-zone reporting/detail, local safe zones/geofences, and nearby emergency services;
- fake-call setup and incoming-call presentation;
- profile, personal information, settings, security, password, duress, privacy, notifications, permissions, legal/help/about.

Runtime capabilities include:

- Hilt dependency injection, Retrofit/OkHttp, Kotlin serialization, Room, WorkManager, Firebase, Maps Compose, and CameraX;
- memory-only access cookies and Keystore-backed encrypted refresh/session preferences;
- canonical `/api/v1` rewriting and CSRF-compatible native client identification;
- a 30-second foreground location service with `START_STICKY` recovery;
- recovery work after boot and package replacement;
- Room persistence and WorkManager replay for offline pings;
- FCM token rotation handling and a non-exported messaging service;
- 15% and 8% battery warnings;
- local safe-zone boundary notifications;
- hardware shake SOS using three spikes above 25 m/s² in 1.5 seconds;
- photo/audio/text evidence;
- `ACTION_DIAL` for 112, with no `SEND_SMS`, `RECEIVE_SMS`, or direct-call permission;
- a standardized Compose layout with safe-drawing and IME insets, responsive maximum widths, consistent spacing/typography/touch targets, safe bottom navigation, and a stable non-dynamic color system.

Android gaps and caveats:

- offline replay submits individual pings without a stable idempotency key or batch replay identifier, so a lost response followed by retry can duplicate a write;
- offline Room ping rows store ordinary latitude/longitude values and the database is not SQLCipher-backed;
- “Adaptive Update Intervals” and “SMS Fallback Alerts” persist preferences but do not alter tracking cadence or server delivery behavior;
- “Clear Offline Map Cache” currently displays confirmation feedback without clearing a real cache;
- the client declares a test-alert endpoint that the API does not expose;
- a certificate-pinner builder exists without configured pins and therefore supplies no effective pinning;
- physical API 24/API 36, screen-off, process-death, reboot, intermittent-network, FCM-rotation, and shake false-positive acceptance runs were not performed in this audit;
- the release bundle requires external signing variables to become Play-uploadable.

### Core API

The canonical contract is `/api/v1`; `/api` remains a one-release compatibility alias and emits deprecation and sunset headers. Internal service callbacks are mounted separately beneath `/internal`.

Implemented route groups include:

| Group | Principal capabilities |
|---|---|
| Auth | Register/login/refresh/logout, OTP, password recovery, duress password, session health |
| Users | Profile, password, settings, privacy, escalation/notifications, FCM token, devices, export/purge, TOTP |
| Contacts | CRUD and escalation-priority reorder |
| Sessions | Start/active/history/detail/summary/delete, snooze, ping/batch, SOS, check-in, end, tracking grant |
| Alerts | List/detail/read/delete, contact-token read/ack, manual handoff request/confirm |
| Check-ins | Create/list/confirm/cancel |
| Evidence | Text/media capture, signed retrieval, export |
| Zones | Public projection, report, vote, flag |
| Location assistance | Geocoding, route lookup, nearby services |
| Notifications | User notification retrieval/state |
| Search/batch | Cross-area search and controlled bulk operations |
| Admin | Dashboard, users, journeys, alerts, zones, escalation, analytics, audit, operations, intelligence, risk/fraud, support, incidents, governance, features, campaigns, grants, data explorer, automation, security, webhooks |
| Internal | Java anomaly callbacks and private journey-context access |
| Operational | Health, readiness, metrics, Swagger/OpenAPI viewer |

API infrastructure includes Joi body/parameter/query validation with unknown-field rejection, Helmet/CSP, strict CORS, rate limiting, sanitization, structured redacted logging, request IDs, compression, metrics, centralized error handling, upload signature/MIME/size validation, and production startup validation for principal credentials.

### Java anomaly service

Implemented runtime components include:

- HMAC inbound authentication with timestamp-skew and Redis replay defenses;
- HMAC-signed callbacks to Node;
- off-route and prolonged-stop per-ping rules;
- scheduled loss-of-signal scanning;
- a tested but unwired late-arrival rule;
- anomaly-event persistence and status transitions;
- rule CRUD and a generic rule evaluator;
- risk-score records;
- webhook CRUD, dispatch records, and retry handling;
- Redis cache support;
- optional Kafka publishing through a no-op implementation when disabled.

Legacy platform/model sources are deliberately excluded from compilation. The deployed service should be described as deterministic rules and scoring infrastructure, not as a trained ML anomaly system.

### Shared contracts

The TypeScript package defines core user/contact/session/alert/check-in/zone/evidence DTOs and production types including:

- `EscalationState`;
- `AlertQueueStatus`;
- `DeliveryChannel`;
- `ClientCapabilities`;
- `EncryptedLocationEnvelope`;
- `TrackingGrant`;
- `ManualEmergencyHandoff`.

The OpenAPI document is not yet a complete contract source: it describes only a fraction of the approximately 200 route declarations and contains stale enum/examples. TypeScript and Kotlin DTOs are maintained separately rather than generated together from that document.

## Data model and migration state

PostgreSQL is authoritative. The inspected entity set covers users/settings/tokens, contacts, routes, travel sessions, encrypted pings, known stops, alerts, delivery queue, escalation logs, scheduled check-ins, encrypted evidence, unsafe zones/votes/flags, admin accounts/login logs, audit logs/settings, OTP/reset tokens, roles/permissions, password history, notifications, fraud, support, incidents, feature flags, automation rules, temporary grants, campaigns, webhooks/deliveries, and contact-response grants.

The migration chain is additive and forward-moving:

1. `160...AdditiveSchemaBaseline`
2. `170...PerformanceIndexes`
3. `180...ProductionSafetyFoundation`
4. `181...EnforceEncryptedTelemetry`
5. `182...StandaloneCheckinAlerts`
6. `183...IdempotentPingIngestion`
7. `184...DurableEscalationState`
8. `185...EnforceEncryptedAlertLocations`

The telemetry migration path supports batched backfill, decryption verification, and subsequent plaintext removal. TypeORM synchronization is limited to development; production uses migrations, with explicit migration and rollback commands and an automatic production migration option.

Migration structure and TypeScript compilation were validated, but fresh and upgrade migrations were not executed against a local PostgreSQL instance during this audit because Docker/PostgreSQL infrastructure was not available in the audit environment. CI defines PostgreSQL and Redis services for this validation.

## Security controls and findings

### Implemented controls

- RS256 access and refresh cookies with separate browser/admin namespaces.
- No credential-bearing browser local/session storage; only theme/sidebar preferences use web storage.
- CSRF double-submit protection and strict origin/CORS validation.
- Refresh rotation and server-side refresh-session revocation.
- Android Keystore-backed refresh persistence and memory-only access material.
- AES-256-GCM envelopes with IV, authentication tag, and key version for private server-side coordinates and evidence.
- Hashed tracking/contact-response grants with active-journey scope and immediate end-of-journey revocation.
- Private HMAC authentication, skew validation, and replay rejection for Node/Java traffic.
- Structured redacted logs and production credential validation.
- Parameterized dynamic SQL in inspected runtime paths.
- Server-side SMS only and user-initiated emergency dialing.
- Firebase rules deny by default and rely on session-scoped custom claims.

### Security issues requiring attention

| Priority | Finding | Impact/recommended action |
|---|---|---|
| P0 | `session:location` returns cached journey location to any authenticated socket that knows a session ID; unlike `session:subscribe`, it does not verify owner/admin access. | Apply the same authorization before returning cached data. Also authorize typing events or remove them. Add cross-user socket tests. |
| P1 | Duress login does not dispatch the covert trusted-contact alert. | Persist an idempotent alert and delivery attempts inside the server-side duress path without changing the client response. |
| P1 | Android offline location rows and replay do not provide encrypted-at-rest Room storage or stable idempotency. | Add a stable client ping UUID/batch identifier, send it on replay, and encrypt the local queue or its sensitive columns. |
| P2 | Evidence object-storage credentials are validated when storage is used rather than in the central production startup gate. | Make required storage configuration fatal at startup when evidence media is enabled. |
| P2 | Android certificate pinning is effectively empty. | Either configure rotation-safe production pins and backup pins or remove the misleading pinner setup and rely explicitly on platform TLS. |

## Deployment and operations assets

Implemented repository assets include:

- Railway service definitions and deployable containers for the API web process, dedicated worker, and private Java service;
- Vercel configurations for PWA/admin builds, SPA rewrites, immutable assets, and security headers;
- Firebase RTDB rules, indexes, emulator configuration, and web messaging configuration points;
- environment templates and secret-generation guidance;
- production runbook, rollback guidance, smoke checks, dashboards/incident guidance, privacy policy, Play Data Safety material, and Play release checklist;
- CI jobs for frozen dependency install, lint/typecheck/build, API tests, migration validation, Java verification, Android unit/lint/bundle, secret scanning, and filesystem vulnerability scanning.

Operator-dependent work remains:

- create/configure PostgreSQL and Redis inside the Railway project/environment;
- supply production JWT, encryption, HMAC, Firebase, Twilio, SMTP, and object-storage secrets;
- configure Vercel projects, custom domains, shared parent domain, and DNS;
- create/deploy Firebase projects, rules, indexes, service accounts, and messaging configuration;
- run and verify production migrations, backup/PITR, and restore exercises;
- provide Android signing material, produce the signed AAB, complete Play declarations/reviewer video, and submit through Play Console;
- replace remaining documentation placeholders with actual support, privacy, retention, and processor details.

Railway private networking is an intended deployment property, not something the repository alone can prove. The Java service must remain without public ingress in the production project.

## Verification performed for this audit

| Verification | Result |
|---|---|
| Frozen monorepo installation state | Existing installed dependency tree used; source builds did not require a dependency rewrite |
| PWA, admin, shared package, and API builds | Passed through `pnpm build:all` |
| API unit tests | 63 passed across 7 files |
| Java verification | 42 tests passed |
| Android debug Kotlin compilation | Passed |
| Android lint | Completed with 0 errors; 114 findings total, including 100 warnings |
| Android unit tests | 11 passed across 4 suites |
| Android release artifact | Existing `app-release.aab` found (about 26 MB); production signing remains external |

Build notes:

- The audit machine used Node 25.2.1 while the repository declares Node 22.x. Builds still passed; production and CI should use the declared major version.
- Angular reports a Leaflet CommonJS optimization warning.
- Android lint warnings should be triaged before store submission even though none are classified as errors.

## Incomplete, disconnected, or misleading functionality

| Priority | Area | Current state |
|---|---|---|
| P0 | Socket location authorization | Authenticated cross-user access is possible if a journey ID is known. |
| P1 | Duress notification | Duress credential matching and claim continuity work; covert delivery is absent. |
| P1 | Late arrival | Rule and tests exist; no runtime scheduler calls it. |
| P1 | Admin live operations | REST snapshot works; Socket.IO path, transport expectations, and event names do not match. |
| P1 | Admin webhooks | Client calls `/admin/webhooks`; the server's router is mounted with root-style webhook paths beneath `/admin`. |
| P1 | Contract generation | OpenAPI is partial/stale and does not generate shared TypeScript/Kotlin DTOs. |
| P1 | Android offline replay | Persistent queue works, but retries are not stably idempotent. |
| P2 | Android settings | Adaptive intervals, SMS fallback, and cache clearing are presentation/persistence-only. |
| P2 | Android test alert | Client contract exists without a matching API route. |
| P2 | Admin map CSP | External Leaflet stylesheet may be rejected by deployed CSP. |
| P2 | Java “ML” surface | Production scoring is deterministic; excluded legacy ML code should not be advertised. |
| P2 | PWA management depth | Contacts/alerts expose a smaller subset of API CRUD than native/admin clients. |
| P2 | PWA update UX | Service worker exists, but there is no clear user-facing update-available flow. |
| P2 | Automated acceptance | Browser E2E, Firebase-emulator integration, chaos, and physical Android background tests are not present in the verified suite. |

## Documentation drift

The root README and some architecture prose describe an older system. Notable mismatches include Prisma instead of TypeORM, Kafka as the primary anomaly stream instead of private HTTP, Android SDK 35 instead of 36, and older frontend descriptions. Release decisions should use current source plus this audit until those documents are refreshed.

## Production-readiness conclusion

The repository has the core of a real, deployable safety product and no longer depends on simulation data for its principal user, operations, or delivery flows. Security and durability foundations are materially implemented, and the main projects compile with their audited unit suites passing.

It should not yet be declared production-ready. The P0 socket authorization flaw and P1 safety/operations gaps should be fixed first, followed by contract generation and Android replay correctness. Production acceptance must then exercise migrations and integrations against real PostgreSQL/Redis/Firebase/Twilio/storage environments, browser E2E flows, failure/duplicate scenarios, and physical Android background behavior. Only after those checks, signed artifacts, Play disclosures, backup validation, domains, and operational credentials are complete should the system be promoted to production.
