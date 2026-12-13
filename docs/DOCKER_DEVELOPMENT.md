# SafeRoam Backend with Docker

The root Compose stack runs the complete microservice backend locally:

- PostgreSQL 16;
- Redis 7;
- API Gateway on port 4000;
- six domain microservices (`identity`, `journey`, `alerting`, `community`, `evidence`, `operations`);
- private Spring Boot anomaly service on port 8081.

The Node.js services and anomaly service use separate databases inside the same PostgreSQL container so independently managed migration histories never collide.

## Prerequisites

- Docker Desktop or Docker Engine with Compose v2
- Node.js 22 or newer, used only to generate local credentials

## Start

```powershell
node scripts/generate-docker-env.mjs
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker ps
```

The generated `.env.docker` is ignored by Git and contains local RSA keys, session signing secret, internal service token, encryption key, HMAC secret, and PostgreSQL password. Do not reuse these credentials outside local development.

## Verify

```powershell
Invoke-RestMethod http://localhost:4000/health/ready
Invoke-RestMethod http://localhost:8081/health/readiness
docker compose --env-file .env.docker logs --tail 100 api-gateway identity-service journey-service anomaly-service
```

OpenAPI 3.1 documentation lives in `packages/contracts/openapi.yaml`. Java actuator health is available at `http://localhost:8081/health`.

Firebase, Twilio, SMTP, and S3 are intentionally omitted from the local development environment. Their adapters report unavailable or skip delivery; production startup continues to require their real credentials.

## Client environments

API origins are configured only in the client environment files:

| Client | Local | Production |
| --- | --- | --- |
| Android | `apps/mobile-android/.env.local` | `apps/mobile-android/.env.production` |
| Admin | `apps/web-admin/.env.local` | `apps/web-admin/.env.production` |
| PWA | `apps/web-client/.env.local` | `apps/web-client/.env.production` |

The admin environment generator creates Angular's typed environment module and development proxy before `dev` or `build`. Vite loads the PWA environment for the selected mode. Android selects its file with `-PsaferoamEnvironment=local` or `-PsaferoamEnvironment=production`; its API URL is not selected from the Gradle build type.

## Connect an Android debug build

From the repository root, the local runner verifies the API, creates the ADB tunnel, installs the debug APK, and launches it:

```powershell
.\scripts\run-android-local.ps1
```

Logcat prints the selected environment name and API origin during startup.

The Android API origin comes from `apps/mobile-android/.env.local`:

```properties
SAFEROAM_API_URL=http://127.0.0.1:4000/
```

Then expose the host API through the existing ADB connection before launching SafeRoam:

```powershell
adb reverse tcp:4000 tcp:4000
adb reverse --list
```

The local network-security configuration permits cleartext traffic only to device loopback. Production bundles select `.env.production` explicitly with `-PsaferoamEnvironment=production` and retain the HTTPS-only network policy. ADB reverse rules must be recreated after the device disconnects or ADB restarts.

Create a production Android bundle explicitly with:

```powershell
cd apps/mobile-android
.\gradlew.bat bundleRelease -PsaferoamEnvironment=production
```

## Stop

```powershell
docker compose --env-file .env.docker down
```

To also remove local PostgreSQL and Redis data, use the explicit destructive form only when the data is no longer needed:

```powershell
docker compose --env-file .env.docker down --volumes
```

## Recreate after changing database initialization

PostgreSQL runs initialization scripts only for an empty data volume. If the anomaly database was not created in an older local volume, back up anything needed and recreate the local volumes before starting again.
