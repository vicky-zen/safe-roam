import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

import { InMemoryOutbox, KAFKA_TOPICS } from '../packages/contracts/dist/index.js';

const ROOT = process.cwd();

test('Contract: All Kafka topics follow domain.event naming convention and produce valid v1.0 envelopes', () => {
  const topics = Object.values(KAFKA_TOPICS);
  assert.ok(topics.length >= 9);
  for (const topic of topics) {
    assert.match(topic, /^[a-z]+\.[a-z_]+$/);
  }

  const outbox = new InMemoryOutbox();
  const rec = outbox.enqueue(
    'journey-service',
    KAFKA_TOPICS.LOCATION_SIGNALS,
    'location.ping',
    'session',
    'sess-123',
    { lat: 12.97, lng: 77.59 },
    'idem-123',
    '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
  );

  assert.equal(rec.payload.schemaVersion, '1.0');
  assert.equal(rec.payload.sourceService, 'journey-service');
  assert.equal(rec.payload.partitionKey, 'sess-123');
  assert.equal(rec.payload.idempotencyKey, 'idem-123');
  assert.ok(Date.parse(rec.payload.occurredAt) > 0);
});

test('Contract: Canonical OpenAPI 3.1.0 specification covers all core platform routes', () => {
  const spec = fs.readFileSync(path.join(ROOT, 'packages/contracts/openapi.yaml'), 'utf8');
  assert.match(spec, /^openapi:\s*3\.1\.0/m);
  for (const requiredPath of [
    '/config/client:',
    '/auth/register:',
    '/auth/login:',
    '/auth/password/change:',
    '/auth/password/forgot:',
    '/auth/password/reset:',
    '/users/duress-password:',
    '/contacts:',
    '/contacts/{contactId}:',
    '/contacts/reorder:',
    '/sessions/start:',
    '/sessions/{sessionId}/ping:',
    '/alerts:',
    '/alerts/{alertId}:',
    '/alerts/{alertId}/read:',
    '/alerts/{alertId}/resolve:',
    '/zones:',
    '/evidence:',
    '/admin/webhooks:',
  ]) {
    assert.ok(spec.includes(requiredPath), `OpenAPI spec missing required path ${requiredPath}`);
  }
});

test('Contract: Kubernetes manifests, ArgoCD GitOps paths, and Helm dev/staging/prod overlays validate cleanly', () => {
  const output = execFileSync(process.execPath, [path.join(ROOT, 'scripts/validate-k8s-manifests.mjs')], {
    encoding: 'utf8',
  });
  assert.match(output, /Validated 8 services × 3 environments/);
});

test('Contract: All 6 stateful domain microservices compile PreSync dist/migrate.js runners', () => {
  for (const svc of [
    'identity-service',
    'journey-service',
    'alerting-service',
    'community-service',
    'evidence-service',
    'operations-service',
  ]) {
    const migrateJs = path.join(ROOT, 'services', svc, 'dist', 'migrate.js');
    assert.equal(fs.existsSync(migrateJs), true, `Missing compiled migration runner: ${migrateJs}`);
  }
});

test('Contract: Unified npm workspace, Vercel configs, GitHub Actions CI, and Helm migration hooks stay aligned', () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(rootPkg.workspaces.includes('apps/web-admin'), true, 'apps/web-admin must be in root npm workspaces');
  assert.equal(rootPkg.workspaces.includes('apps/web-client'), true, 'apps/web-client must be in root npm workspaces');
  assert.equal(fs.existsSync(path.join(ROOT, 'package-lock.json')), true, 'Root package-lock.json must exist');
  assert.equal(fs.existsSync(path.join(ROOT, 'bun.lock')), false, 'Stale root bun.lock must be removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'apps/web-admin/bun.lock')), false, 'Stale apps/web-admin/bun.lock must be removed');

  const angularJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/web-admin/angular.json'), 'utf8'));
  assert.equal(angularJson.cli?.packageManager, 'npm');

  const clientVercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/web-client/vercel.json'), 'utf8'));
  assert.equal(clientVercel.installCommand, 'cd ../.. && npm ci');
  assert.equal(clientVercel.buildCommand, 'cd ../.. && npm run build --workspace=@saferoam/client');
  assert.equal(clientVercel.outputDirectory, 'dist');

  const adminVercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/web-admin/vercel.json'), 'utf8'));
  assert.equal(adminVercel.installCommand, 'cd ../.. && npm ci');
  assert.equal(adminVercel.buildCommand, 'cd ../.. && npm run build --workspace=@saferoam/admin');
  assert.equal(adminVercel.outputDirectory, 'dist/admin/browser');

  const ciYml = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.equal(ciYml.includes('pnpm'), false, 'ci.yml must not reference pnpm');
  assert.equal(ciYml.includes('@saferoam/api'), false, 'ci.yml must not reference deleted @saferoam/api package');
  for (const requiredCmd of [
    'npm ci',
    'npm run typecheck:services',
    'npm run build:services',
    'npm test',
    'npm run test:postgres',
    'npm run lint:client',
    'npm run build:client',
    'npm run build:admin',
    'npm run validate:k8s',
    'npm run audit:deps',
    './mvnw -B test',
    'gradle testDebugUnitTest lintDebug bundleRelease',
  ]) {
    assert.equal(ciYml.includes(requiredCmd), true, `ci.yml missing required CI command: ${requiredCmd}`);
  }

  const securityOpsTpl = fs.readFileSync(
    path.join(ROOT, 'deploy/k8s/charts/saferoam-service/templates/security-and-ops.yaml'),
    'utf8'
  );
  assert.equal(securityOpsTpl.includes('"helm.sh/hook": pre-install,pre-upgrade'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-weight": "-10"'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-weight": "-5"'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-delete-policy": before-hook-creation,hook-succeeded'), true);
});
