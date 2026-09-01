# SafeRoam Backend with Docker

The root Compose stack runs the complete backend locally:

- PostgreSQL 16;
- Redis 7;
- Express API on port 4000;
- dedicated BullMQ/database reconciliation worker;
- private Spring Boot anomaly service on port 8081.

The API and anomaly service use separate databases inside the same PostgreSQL container. This prevents their independently managed webhook tables and migration histories from colliding.

## Prerequisites

- Docker Desktop or Docker Engine with Compose v2
- Node.js 22 or newer, used only to generate local credentials

## Start

```powershell
node scripts/generate-docker-env.mjs
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker ps
```

The generated `.env.docker` is ignored by Git and contains a local RSA keypair, encryption key, HMAC secret, and PostgreSQL password. Do not reuse these credentials outside local development.

## Verify

```powershell
Invoke-RestMethod http://localhost:4000/api/v1/health/ready
Invoke-RestMethod http://localhost:8081/health/readiness
docker compose --env-file .env.docker logs --tail 100 api worker anomaly-service
```

API documentation is available at `http://localhost:4000/api-docs`. Java actuator health is available at `http://localhost:8081/health`.

Firebase, Twilio, SMTP, and S3 are intentionally omitted from the local development environment. Their adapters report unavailable or skip delivery; production startup continues to require their real credentials.

## Connect an Android debug build

From the repository root, the local runner verifies the API, creates the ADB tunnel, installs the debug APK, and launches it:

```powershell
.\scripts\run-android-local.ps1
```

The installed launcher is labeled **SafeRoam Dev**, and Logcat prints the selected local API origin during startup.

For a USB or wireless-ADB physical device, set the following local-only value in `apps/mobile-android/local.properties`:

```properties
DEBUG_BASE_URL="http://127.0.0.1:4000/"
```

Then expose the host API through the existing ADB connection before launching SafeRoam:

```powershell
adb reverse tcp:4000 tcp:4000
adb reverse --list
```

The debug resource configuration permits cleartext traffic only to device loopback. Release builds continue to use `BASE_URL`/`SAFEROAM_BASE_URL` and the HTTPS-only production network policy. ADB reverse rules must be recreated after the device disconnects or ADB restarts.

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
