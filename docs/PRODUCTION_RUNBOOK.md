# SafeRoam production runbook

## Release topology

Deploy SafeRoam's 8 independent microservices (`api-gateway`, `identity-service`, `journey-service`, `alerting-service`, `community-service`, `evidence-service`, `operations-service`, and `anomaly-service`) onto Kubernetes using the shared Helm chart (`deploy/k8s/charts/saferoam-service`) and ArgoCD GitOps manifests (`deploy/k8s/gitops/`). Keep `anomaly-service` and internal domain services restricted to cluster-internal traffic enforced by Istio mTLS (`deploy/k8s/platform/mtls-security.yaml`). Expose the PWA at `app.saferoam.app`, admin console at `admin.saferoam.app`, and API Gateway at `api.saferoam.app` under the same registrable domain so Strict cookies remain same-site.

Use the environment overlays in `deploy/k8s/services/<service>/values-{dev,staging,prod}.yaml` and validate manifests before release with `npm run validate:k8s`. Configure PostgreSQL daily backups plus PITR before the first production migration, and record a successful restore drill.

## Secret creation

Run these commands in a protected operator shell and store outputs in your external secrets manager (`deploy/k8s/platform/external-secrets-store.yaml`); never commit generated material.

```sh
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out jwt-private.pem
openssl rsa -pubout -in jwt-private.pem -out jwt-public.pem
openssl base64 -A -in jwt-private.pem
openssl base64 -A -in jwt-public.pem
openssl rand -base64 32
openssl rand -hex 32
```

The first two base64 values are `JWT_PRIVATE_KEY_BASE64` and `JWT_PUBLIC_KEY_BASE64`; the 32-byte base64 value is `DATA_ENCRYPTION_KEY_BASE64`; the hex value is `INTERNAL_HMAC_SECRET`. Base64-encode the complete Firebase service-account JSON as `FIREBASE_SERVICE_ACCOUNT_BASE64`. Keep Twilio, SMTP, S3-compatible storage, Android signing, and Firebase client values in their platform secret stores.

## Migration and release

1. Confirm the backup is current and restore-tested. Record row counts for users, sessions, pings, evidence, alerts, and queue rows.
2. Put the API into maintenance mode or stop writes. Deploy the new image without shifting traffic.
3. For an existing database with plaintext route, ping, or alert-location rows, run `pnpm --filter @saferoam/api telemetry:backfill` first. The command adds only the envelope columns it needs, encrypts in 500-row batches, verifies each envelope, and is safe to resume. Do not run the enforcement migrations until their final verified counts are recorded.
4. Run `pnpm --filter @saferoam/api migration:run` exactly once from a Railway one-off shell. Fresh databases skip step 3; the baseline migration creates the schema and the enforcement migration sees zero legacy rows.
5. Verify `location_pings.encryptedLocation` and `routes.encryptedEndpoints` are non-null for every retained row, verify every alert that has a location has `alerts.encryptedLocation`, and confirm all legacy private coordinate columns are null before restoring writes.
6. Start one worker, then the private anomaly service, then API replicas. Verify readiness and queue depth before restoring writes.
7. Deploy both Vercel projects and run the smoke checks below. Promote Android only after Play pre-launch tests pass.

Never automatically revert a migration that has transformed or encrypted data. Roll application traffic back to the preceding compatible image first. Use `migration:revert` only for a migration explicitly documented as reversible and only after a fresh backup. Forward-fix data migrations.

## Key rotation

Add the new AES key to the runtime keyring, increment `DATA_ENCRYPTION_KEY_ID`, deploy readers that accept old and new versions, re-encrypt in batches with verification, then remove the old key only after the retention window and restore drill. For JWT rotation, deploy the new public key to all verifiers before switching the signing private key; retain the previous verifier through the maximum refresh lifetime. Rotate the HMAC secret during a coordinated Node/Java maintenance window because both directions must change together.

## Smoke checks

- `/api/v1/health/live` and `/api/v1/health/ready` are healthy; `/api` responses include deprecation headers.
- Registration/login set only HttpOnly auth cookies; refresh bodies contain no token; CSRF and invalid origins are rejected.
- Start a journey, submit online and offline pings, reconnect, snooze, end it, and confirm the Firebase delivery copy expires.
- Trigger a test alert and SOS: database queue rows exist before FCM/SMS attempts, duplicate requests reuse the result, and contact acknowledgement cancels later levels.
- Stop Java long enough to open the breaker, confirm Node silence fallback and an operations transition event, then verify one half-open probe closes it.
- Confirm admin RBAC, live socket operations, audit log creation, signed evidence download expiry, and the human-initiated `tel:112`/Android dial handoff.

## Monitoring and incidents

Dashboard API latency/error rate, database saturation/replication lag, Redis availability, BullMQ plus `alert_queue` depth/dead letters, Java timeout/breaker state, FCM/Twilio delivery failures, RTDB write failures, missed-check-in lag, and storage encryption/download errors. Alert operations on readiness failure, any breaker transition, queue age over two minutes, dead-letter growth, or critical delivery failure.

For an incident: preserve audit and delivery records, disable affected channel/service with a feature flag where available, keep trusted-contact/manual-112 paths visible, post operator status, and do not claim emergency services were contacted. After recovery, reconcile BullMQ with PostgreSQL, replay only idempotent pending rows, expire all ended-session grants, rotate exposed credentials, and document timeline and corrective actions.
