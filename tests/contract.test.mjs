import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

import { InMemoryOutbox, KAFKA_TOPICS, signGatewayIdentityHeaders } from '../packages/contracts/dist/index.js';
import { parseSimpleYaml } from '../scripts/generate-api-types.mjs';

const ROOT = process.cwd();
const OPENAPI_PATH = path.join(ROOT, 'docs/openapi/v1.yaml');
const DEPRECATED_OPENAPI_PATH = path.join(ROOT, 'packages/contracts/openapi.yaml');

/**
 * Canonical external route inventory extracted directly from the real
 * microservice HTTP handlers (excluding /internal/*, /health*, /metrics).
 * Used for bidirectional parity checking against docs/openapi/v1.yaml.
 */
const SERVICE_EXTERNAL_ROUTES = [
  // api-gateway
  ['GET', '/config/client'],
  ['GET', '/auth/csrf'],
  // identity-service
  ['POST', '/auth/register'],
  ['POST', '/auth/login'],
  ['POST', '/auth/refresh'],
  ['POST', '/auth/logout'],
  ['POST', '/auth/password/forgot'],
  ['POST', '/auth/password/reset'],
  ['POST', '/auth/password/change'],
  ['POST', '/auth/mfa/enroll'],
  ['POST', '/auth/mfa/confirm'],
  ['POST', '/auth/mfa/disable'],
  ['GET', '/users/me'],
  ['PUT', '/users/fcm-token'],
  ['PUT', '/users/duress-password'],
  ['POST', '/users/verification/request'],
  ['POST', '/users/verification/confirm'],
  ['GET', '/users/sessions'],
  ['POST', '/users/sessions/revoke-others'],
  ['DELETE', '/users/sessions/{jti}'],
  ['GET', '/users/preferences'],
  ['PUT', '/users/preferences'],
  ['GET', '/users/export'],
  ['POST', '/users/delete'],
  ['GET', '/contacts'],
  ['POST', '/contacts'],
  ['PUT', '/contacts/reorder'],
  ['PATCH', '/contacts/{contactId}'],
  ['DELETE', '/contacts/{contactId}'],
  // journey-service
  ['GET', '/geocode/search'],
  ['GET', '/geocode/reverse'],
  ['GET', '/geocode/nearby'],
  ['GET', '/routing/route'],
  ['GET', '/sessions/active'],
  ['GET', '/sessions/history'],
  ['POST', '/sessions/start'],
  ['POST', '/sessions/{sessionId}/ping'],
  ['POST', '/sessions/{sessionId}/pings/batch'],
  ['POST', '/sessions/{sessionId}/snooze'],
  ['POST', '/sessions/{sessionId}/sos'],
  ['POST', '/sessions/{sessionId}/tracking-token'],
  ['POST', '/sessions/{sessionId}/end'],
  ['GET', '/sessions/track/{shareToken}'],
  ['GET', '/checkins'],
  ['POST', '/checkins'],
  ['POST', '/checkins/{checkinId}/confirm'],
  ['POST', '/checkins/{checkinId}/cancel'],
  // alerting-service
  ['POST', '/notifications/webhooks/twilio'],
  ['POST', '/notifications/webhooks/sendgrid'],
  ['GET', '/alerts/emergency/{responseToken}'],
  ['POST', '/alerts/emergency/{responseToken}/acknowledge'],
  ['GET', '/alerts'],
  ['GET', '/alerts/escalation-policy'],
  ['PUT', '/alerts/escalation-policy'],
  ['GET', '/alerts/{alertId}/deliveries'],
  ['PATCH', '/alerts/{alertId}/read'],
  ['POST', '/alerts/{alertId}/resolve'],
  ['GET', '/alerts/{alertId}'],
  ['DELETE', '/alerts/{alertId}'],
  // community-service
  ['GET', '/zones'],
  ['POST', '/zones'],
  ['POST', '/zones/{zoneId}/vote'],
  ['POST', '/zones/{zoneId}/flag'],
  // evidence-service
  ['GET', '/crypto/pqc-status'],
  ['GET', '/crypto/pqc-key'],
  ['POST', '/crypto/pqc-handshake'],
  ['POST', '/crypto/pqc-keys/rotate'],
  ['GET', '/evidence'],
  ['POST', '/evidence'],
  ['POST', '/evidence/upload'],
  ['POST', '/evidence/{evidenceId}/download-grant'],
  ['GET', '/evidence/{evidenceId}/download'],
  ['DELETE', '/evidence/{evidenceId}'],
  // operations-service
  ['POST', '/admin/login'],
  ['POST', '/admin/refresh'],
  ['POST', '/admin/logout'],
  ['POST', '/admin/forgot-password'],
  ['GET', '/admin/session'],
  ['GET', '/admin/roles'],
  ['GET', '/admin/dashboard'],
  ['GET', '/admin/users/export'],
  ['GET', '/admin/users'],
  ['GET', '/admin/users/{userId}'],
  ['PUT', '/admin/users/{userId}'],
  ['DELETE', '/admin/users/{userId}'],
  ['GET', '/admin/users/{userId}/journeys'],
  ['GET', '/admin/users/{userId}/alerts'],
  ['GET', '/admin/users/{userId}/contacts'],
  ['GET', '/admin/users/{userId}/zone-reports'],
  ['GET', '/admin/users/{userId}/evidence'],
  ['PUT', '/admin/users/{userId}/suspend'],
  ['GET', '/admin/journeys'],
  ['POST', '/admin/journeys/{sessionId}/end'],
  ['GET', '/admin/alerts'],
  ['PUT', '/admin/alerts/{alertId}/resolve'],
  ['GET', '/admin/zones'],
  ['PUT', '/admin/zones/{zoneId}/verify'],
  ['DELETE', '/admin/zones/{zoneId}'],
  ['GET', '/admin/escalations/active'],
  ['POST', '/admin/escalations/{alertId}/escalate'],
  ['POST', '/admin/escalations/{alertId}/resolve'],
  ['GET', '/admin/audit-logs'],
  ['GET', '/admin/audit-logs/verify'],
  ['GET', '/admin/feature-flags'],
  ['PATCH', '/admin/feature-flags/{flagKey}'],
  ['GET', '/admin/webhooks'],
  ['POST', '/admin/webhooks'],
  ['PATCH', '/admin/webhooks/{webhookId}'],
  ['DELETE', '/admin/webhooks/{webhookId}'],
  ['GET', '/admin/ui/metadata'],
  ['GET', '/admin/incidents'],
  ['POST', '/admin/incidents'],
  ['PATCH', '/admin/incidents/{incidentId}'],
  ['GET', '/admin/support/tickets'],
  ['POST', '/admin/support/tickets'],
  ['PATCH', '/admin/support/tickets/{ticketId}'],
  ['GET', '/admin/governance/grants'],
  ['POST', '/admin/governance/grants'],
  ['PATCH', '/admin/governance/grants/{grantId}'],
];

function extractRawServicePaths(serviceFileRel) {
  const src = fs.readFileSync(path.join(ROOT, serviceFileRel), 'utf8');
  const found = new Set();

  // Exact string matches: ctx.pathname === '/foo' or apiPath === '/foo'
  for (const m of src.matchAll(/(?:ctx\.pathname|apiPath)\s*===\s*'([^']+)'/g)) {
    const p = m[1];
    const isGatewayPrefixGuard =
      serviceFileRel === 'services/api-gateway/src/app.ts' && (p === '/internal' || p === '/admin');
    if (!isGatewayPrefixGuard && !p.startsWith('/internal/') && !p.startsWith('/health') && p !== '/metrics') {
      found.add(p);
    }
  }
  // Regex route matches: ctx.pathname.match(/^\/...$/)
  for (const m of src.matchAll(/ctx\.pathname\.match\(\/\^\\\/(.+?)\$\/\)/g)) {
    let p = '/' + m[1].replace(/\\\//g, '/').replace(/\(\[\^\/\]\+\)/g, '{id}');
    if (!p.startsWith('/internal/')) {
      if (p === '/checkins/{id}/(confirm|cancel)') {
        found.add('/checkins/{id}/confirm');
        found.add('/checkins/{id}/cancel');
      } else if (p === '/admin/users/{id}/(journeys|alerts|contacts|zone-reports|evidence|suspend)') {
        for (const sub of ['journeys', 'alerts', 'contacts', 'zone-reports', 'evidence', 'suspend']) {
          found.add(`/admin/users/{id}/${sub}`);
        }
      } else {
        found.add(p);
      }
    }
  }
  return found;
}

function normalizeTemplate(p) {
  return p.replace(/\{[^}]+\}/g, '{id}');
}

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

test('Contract: Canonical OpenAPI 3.1.0 specification in docs/openapi/v1.yaml is the single source of truth', () => {
  assert.equal(
    fs.existsSync(DEPRECATED_OPENAPI_PATH),
    false,
    'Duplicate packages/contracts/openapi.yaml must be removed; use docs/openapi/v1.yaml'
  );

  const raw = fs.readFileSync(OPENAPI_PATH, 'utf8');
  const spec = parseSimpleYaml(raw);

  assert.equal(spec.openapi, '3.1.0');
  assert.equal(
    spec.servers?.[0]?.url?.endsWith('/api/v1') || JSON.stringify(spec.servers).includes('/api/v1'),
    true,
    'OpenAPI servers must target /api/v1'
  );

  // AlertStatus matches backend alerting-service/src/domain/models.ts verbatim
  assert.deepEqual(spec.components?.schemas?.AlertStatus?.enum, [
    'active',
    'acknowledged',
    'manual_handoff_requested',
    'resolved',
  ]);

  // Pagination meta schema
  assert.deepEqual(
    Object.keys(spec.components?.schemas?.PageMeta?.properties ?? {}).sort(),
    ['hasMore', 'limit', 'nextCursor']
  );

  // GET /zones requires authentication (Decision 5A)
  const getZones = spec.paths?.['/zones']?.get;
  assert.ok(getZones, 'GET /zones must exist in OpenAPI spec');
  assert.ok(
    Array.isArray(getZones.security) && getZones.security.length > 0,
    'GET /zones must require authentication'
  );

  // X-Idempotency-Key documented on /sessions/{sessionId}/sos
  const sosOp = spec.paths?.['/sessions/{sessionId}/sos']?.post;
  assert.ok(sosOp, 'POST /sessions/{sessionId}/sos must exist');
  assert.ok(
    JSON.stringify(sosOp.parameters ?? []).includes('IdempotencyKeyHeader') ||
      JSON.stringify(sosOp.parameters ?? []).includes('X-Idempotency-Key'),
    'POST /sessions/{sessionId}/sos must declare X-Idempotency-Key header'
  );

  // Security rules (CSRF + mandatory admin MFA) and deprecated /api/* alias metadata
  assert.ok(spec['x-security-rules'], 'Spec must document x-security-rules (CSRF & admin MFA)');
  assert.ok(spec['x-deprecated-alias'], 'Spec must record x-deprecated-alias status for /api/*');
  assert.ok(spec['x-planned-routes'], 'Spec must track unimplemented/planned routes outside paths:');
});

test('Contract: Bidirectional route parity between docs/openapi/v1.yaml and real microservice handlers', () => {
  const spec = parseSimpleYaml(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

  const specPairs = new Set();
  const specNormalizedPaths = new Set();
  for (const [routePath, ops] of Object.entries(spec.paths ?? {})) {
    specNormalizedPaths.add(normalizeTemplate(routePath));
    for (const method of Object.keys(ops ?? {})) {
      if (httpMethods.has(method.toLowerCase())) {
        specPairs.add(`${method.toUpperCase()} ${routePath}`);
      }
    }
  }

  const expectedPairs = new Set(SERVICE_EXTERNAL_ROUTES.map(([m, p]) => `${m} ${p}`));

  // Every real backend route must be documented with matching method
  for (const pair of expectedPairs) {
    assert.equal(specPairs.has(pair), true, `docs/openapi/v1.yaml is missing real route: ${pair}`);
  }
  // Every OpenAPI path+method must exist in the real backend (Decision 3A)
  for (const pair of specPairs) {
    assert.equal(
      expectedPairs.has(pair),
      true,
      `docs/openapi/v1.yaml declares route not found in backend handlers: ${pair}`
    );
  }

  // Also scrape every service app.ts file directly so newly added routes cannot escape the inventory
  const serviceFiles = [
    'services/api-gateway/src/app.ts',
    'services/identity-service/src/app.ts',
    'services/journey-service/src/app.ts',
    'services/alerting-service/src/app.ts',
    'services/community-service/src/app.ts',
    'services/evidence-service/src/app.ts',
    'services/operations-service/src/app.ts',
  ];
  for (const file of serviceFiles) {
    const discovered = extractRawServicePaths(file);
    for (const p of discovered) {
      assert.equal(
        specNormalizedPaths.has(normalizeTemplate(p)),
        true,
        `Discovered undocumented external path '${p}' in ${file}`
      );
    }
  }
});

test('Contract: Generated TypeScript API types match docs/openapi/v1.yaml with zero drift', () => {
  const output = execFileSync(process.execPath, [path.join(ROOT, 'scripts/generate-api-types.mjs'), '--check'], {
    encoding: 'utf8',
  });
  assert.match(output, /Verified 3 generated API type files match docs\/openapi\/v1\.yaml\./);
});

test('Contract: Android Retrofit API and DTOs align with canonical /api/v1 backend contract', () => {
  const apiKt = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/SafeRoamApi.kt'),
    'utf8'
  );
  const authDtos = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/dto/AuthDtos.kt'),
    'utf8'
  );
  const contactDtos = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/dto/ContactDtos.kt'),
    'utf8'
  );
  const sessionDtos = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/dto/SessionDtos.kt'),
    'utf8'
  );
  const alertDtos = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/dto/AlertDtos.kt'),
    'utf8'
  );
  const otherDtos = fs.readFileSync(
    path.join(ROOT, 'apps/mobile-android/app/src/main/java/com/saferoam/app/data/remote/dto/OtherDtos.kt'),
    'utf8'
  );

  const spec = parseSimpleYaml(fs.readFileSync(OPENAPI_PATH, 'utf8'));
  const httpMethods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
  const specPairs = new Set();
  for (const [routePath, ops] of Object.entries(spec.paths ?? {})) {
    for (const method of Object.keys(ops ?? {})) {
      if (httpMethods.has(method.toLowerCase())) {
        specPairs.add(`${method.toUpperCase()} ${normalizeTemplate(routePath)}`);
      }
    }
  }

  // Parse every non-@Deprecated Retrofit call in SafeRoamApi.kt and verify exact method + path parity
  const lines = apiKt.split(/\r?\n/);
  let activeDeprecated = false;
  const activeAndroidCalls = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    if (line.startsWith('@Deprecated(')) {
      activeDeprecated = true;
      continue;
    }
    const ann = line.match(/^@(GET|POST|PUT|PATCH|DELETE)\("([^"]+)"\)$/);
    if (ann) {
      const method = ann[1];
      const rawPath = ann[2];
      if (!activeDeprecated) {
        assert.equal(
          rawPath.startsWith('api/v1/'),
          true,
          `Active Android route must use api/v1/ prefix: ${method} ${rawPath}`
        );
        const stripped = '/' + rawPath.slice('api/v1/'.length);
        const normalized = `${method} ${normalizeTemplate(stripped)}`;
        assert.equal(
          specPairs.has(normalized),
          true,
          `Active SafeRoamApi.kt endpoint missing from docs/openapi/v1.yaml: ${method} ${stripped}`
        );
        activeAndroidCalls.push(normalized);
      }
      activeDeprecated = false;
      continue;
    }
    if (line.startsWith('suspend fun ') || line.startsWith('fun ')) {
      activeDeprecated = false;
    }
  }
  assert.ok(activeAndroidCalls.length >= 45, `Expected >= 45 active Retrofit endpoints, got ${activeAndroidCalls.length}`);

  for (const required of [
    '"api/v1/auth/refresh"',
    '"api/v1/auth/mfa/enroll"',
    '"api/v1/auth/mfa/confirm"',
    '"api/v1/auth/mfa/disable"',
    '"api/v1/sessions/{id}/pings/batch"',
    '"api/v1/sessions/{id}/tracking-token"',
    '"api/v1/alerts/escalation-policy"',
    '"api/v1/alerts/{id}/deliveries"',
    '"api/v1/alerts/{id}/resolve"',
    '"api/v1/evidence/{id}/download-grant"',
    '"api/v1/evidence/{id}/download"',
    '"api/v1/crypto/pqc-status"',
    '"api/v1/crypto/pqc-key"',
    '"api/v1/crypto/pqc-handshake"',
    '"api/v1/crypto/pqc-keys/rotate"',
    '"api/v1/geocode/search"',
    '"api/v1/geocode/reverse"',
    '"api/v1/geocode/nearby"',
    '"api/v1/routing/route"',
    'X-Idempotency-Key',
  ]) {
    assert.equal(apiKt.includes(required), true, `SafeRoamApi.kt missing canonical contract token: ${required}`);
  }

  // Reorder contacts returns List<ContactResponse>, not ReorderContactsResponse
  assert.equal(
    apiKt.includes('suspend fun updatePriorities(@Body request: ReorderContactsRequest): SuccessResponse<List<ContactResponse>>'),
    true,
    'updatePriorities must return SuccessResponse<List<ContactResponse>>'
  );

  // Critical DTO field alignments
  assert.equal(authDtos.includes('SerialName("code")'), true, 'ErrorResponse must include code');
  assert.equal(authDtos.includes('SerialName("requestId")'), true, 'ErrorResponse must include requestId');
  assert.equal(authDtos.includes('SerialName("newPassword")'), true, 'ResetPasswordRequest must serialize newPassword');
  assert.equal(authDtos.includes('SerialName("duressPassword")'), true, 'UpdateDuressPasswordRequest must serialize duressPassword');
  assert.equal(authDtos.includes('SerialName("newDuressPassword")'), false, 'UpdateDuressPasswordRequest must not serialize legacy newDuressPassword');
  assert.equal(authDtos.includes('data class PageMeta('), true, 'AuthDtos.kt must define PageMeta');
  assert.equal(
    contactDtos.includes('SerialName("orderedContactIds")'),
    true,
    'ReorderContactsRequest must serialize orderedContactIds'
  );
  assert.equal(sessionDtos.includes('SerialName("accepted")'), true, 'PingResponse must map accepted');
  assert.equal(sessionDtos.includes('SerialName("ok")'), true, 'EndSessionResponse must map ok');
  assert.equal(sessionDtos.includes('SerialName("deliveryStatus")'), true, 'SosResponse must map deliveryStatus');
  assert.equal(sessionDtos.includes('SerialName("sessionId")\n    val id: String'), true, 'SessionListItem.id must serialize from sessionId');
  assert.equal(alertDtos.includes('data class EmergencyAcknowledgeResponse(\n    @kotlinx.serialization.SerialName("status")\n    val status: String\n)'), true, 'EmergencyAcknowledgeResponse must map status');
  assert.equal(
    /text,\s*photo,\s*audio,\s*video/i.test(otherDtos),
    false,
    'CreateEvidenceRequest.type comment must not list unsupported "video" type'
  );
  assert.equal(
    otherDtos.includes('val fileSizeBytes: Long? = null'),
    true,
    'EvidenceResponse.fileSizeBytes must be Long? (not String?)'
  );

  // Verify zero com.example.* test package references remain in Android test suites
  for (const relRoot of ['apps/mobile-android/app/src/androidTest', 'apps/mobile-android/app/src/test']) {
    const absRoot = path.join(ROOT, relRoot);
    if (!fs.existsSync(absRoot)) continue;
    const stack = [absRoot];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith('.kt')) {
          const content = fs.readFileSync(full, 'utf8');
          assert.equal(
            content.includes('com.example.'),
            false,
            `Android test file still references com.example namespace: ${path.relative(ROOT, full)}`
          );
        }
      }
    }
  }
});

test('Contract: journey-service geocoding and routing endpoints enforce auth, validation, normalization, and honest 404/502 errors', async () => {
  const { createJourneyApp } = await import('../services/journey-service/dist/app.js');
  const encryptionKey = Buffer.alloc(32, 7);
  const internalAuthSecret = 'contract-test-internal-secret-value-123456';

  let nextFetchImpl = async () => {
    throw new Error('Unexpected outbound fetch');
  };
  const app = createJourneyApp({
    port: 0,
    encryptionKey,
    internalAuthSecret,
    autoStartRelay: false,
    autoStartScheduler: false,
    fetchFn: (...args) => nextFetchImpl(...args),
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function req(urlPath, authenticated = true) {
    const headers = authenticated
      ? signGatewayIdentityHeaders(
          { userId: 'user-geo-1', isAdmin: false, isDuress: false, mfaVerified: false, role: 'user' },
          internalAuthSecret
        )
      : {};
    const res = await fetch(baseUrl + urlPath, { headers });
    return { status: res.status, body: await res.json() };
  }

  try {
    // 1. All four endpoints require authentication
    for (const p of [
      '/geocode/search?q=MG+Road',
      '/geocode/reverse?lat=12.97&lng=77.59',
      '/geocode/nearby?lat=12.97&lng=77.59',
      '/routing/route?originLat=12.97&originLng=77.59&destLat=12.98&destLng=77.64',
    ]) {
      const r = await req(p, false);
      assert.equal(r.status, 401, `${p} must return 401 when unauthenticated`);
    }

    // 2. Strict query validation rejects bad coordinates / radius / mode
    assert.equal((await req('/geocode/reverse?lat=999&lng=77.59')).status, 400);
    assert.equal((await req('/geocode/reverse?lat=abc&lng=77.59')).status, 400);
    assert.equal((await req('/geocode/nearby?lat=12.97&lng=77.59&radius=99999')).status, 400);
    assert.equal((await req('/routing/route?originLat=12.97&originLng=77.59&destLat=12.98&destLng=77.64&mode=plane')).status, 400);

    // 3. GET /geocode/search returns normalized GeocodeSearchResult[]
    nextFetchImpl = async (url) => {
      assert.equal(new URL(String(url)).hostname, 'nominatim.openstreetmap.org');
      return new Response(
        JSON.stringify([{ name: 'MG Road', lat: '12.9756', lon: '77.6066', display_name: 'MG Road, Bengaluru' }]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const searchRes = await req('/geocode/search?q=MG+Road&limit=1');
    assert.equal(searchRes.status, 200);
    assert.deepEqual(searchRes.body.data, [
      { name: 'MG Road', lat: 12.9756, lon: 77.6066, displayName: 'MG Road, Bengaluru' },
    ]);

    // 4. GET /geocode/reverse returns normalized GeocodeSearchResult
    nextFetchImpl = async (url) => {
      assert.equal(new URL(String(url)).hostname, 'nominatim.openstreetmap.org');
      return new Response(
        JSON.stringify({ name: 'Indiranagar', lat: '12.9784', lon: '77.6408', display_name: 'Indiranagar, Bengaluru' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const revRes = await req('/geocode/reverse?lat=12.9784&lng=77.6408');
    assert.equal(revRes.status, 200);
    assert.deepEqual(revRes.body.data, {
      name: 'Indiranagar',
      lat: 12.9784,
      lon: 77.6408,
      displayName: 'Indiranagar, Bengaluru',
    });

    // 5. GET /geocode/nearby returns normalized EmergencyServiceDto[]
    nextFetchImpl = async (url) => {
      assert.equal(new URL(String(url)).hostname, 'overpass-api.de');
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: 'node',
              id: 101,
              lat: 12.976,
              lon: 77.602,
              tags: { amenity: 'police', name: 'Cubbon Park Police Station', phone: '112', 'addr:street': 'Kasturba Rd' },
            },
            {
              type: 'way',
              id: 202,
              center: { lat: 12.979, lon: 77.61 },
              tags: { amenity: 'fire_station', name: 'Central Fire Station' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const nearbyRes = await req('/geocode/nearby?lat=12.975&lng=77.605&radius=2000&limit=10');
    assert.equal(nearbyRes.status, 200);
    assert.deepEqual(nearbyRes.body.data, [
      {
        id: 'node-101',
        name: 'Cubbon Park Police Station',
        type: 'police',
        lat: 12.976,
        lng: 77.602,
        phone: '112',
        address: 'Kasturba Rd',
      },
      {
        id: 'way-202',
        name: 'Central Fire Station',
        type: 'help_center',
        lat: 12.979,
        lng: 77.61,
        phone: null,
        address: null,
      },
    ]);

    // 6. GET /routing/route returns normalized RouteGeometry and 404 when no route exists
    nextFetchImpl = async (url) => {
      assert.equal(new URL(String(url)).hostname, 'router.project-osrm.org');
      assert.ok(String(url).includes('/route/v1/foot/77.59,12.97;77.64,12.98'));
      return new Response(
        JSON.stringify({ routes: [{ geometry: '_p~iF~ps|U_ulLnnqC', distance: 6420.7, duration: 4812.2 }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };
    const routeRes = await req('/routing/route?originLat=12.97&originLng=77.59&destLat=12.98&destLng=77.64&mode=walk');
    assert.equal(routeRes.status, 200);
    assert.deepEqual(routeRes.body.data, {
      routePolyline: '_p~iF~ps|U_ulLnnqC',
      distanceMeters: 6421,
      expectedDurationS: 4812,
    });

    nextFetchImpl = async () =>
      new Response(JSON.stringify({ routes: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    assert.equal(
      (await req('/routing/route?originLat=12.97&originLng=77.59&destLat=12.98&destLng=77.64')).status,
      404
    );

    // 7. Upstream failures honestly return 502 (never fabricated data)
    nextFetchImpl = async () => new Response('upstream error', { status: 503 });
    assert.equal((await req('/geocode/search?q=MG+Road')).status, 502);
    assert.equal((await req('/geocode/reverse?lat=12.97&lng=77.59')).status, 502);
    assert.equal((await req('/geocode/nearby?lat=12.97&lng=77.59')).status, 502);
    assert.equal(
      (await req('/routing/route?originLat=12.97&originLng=77.59&destLat=12.98&destLng=77.64')).status,
      502
    );
  } finally {
    app.stopWorkers();
    await new Promise((resolve) => app.server.close(resolve));
  }
});

test('Contract: mock-api.ts enforces mode, v: 1, outcome, 100-ping cap, zone vote dedup, auth on /zones, and 404 on unknown /admin/*', () => {
  const script = `
    import assert from 'node:assert/strict';
    import http from 'node:http';
    import { createMockApiMiddleware } from './apps/web-client/mock-api.ts';

    const middleware = createMockApiMiddleware();
    const server = http.createServer((req, res) => {
      middleware(req, res, () => {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ success: false, message: 'No route' }));
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;

    function mergeCookies(existing, setCookieHeaders) {
      const map = new Map();
      for (const pair of existing.split(';')) {
        const idx = pair.indexOf('=');
        if (idx > 0) map.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
      for (const header of setCookieHeaders || []) {
        const first = header.split(';')[0];
        const idx = first.indexOf('=');
        if (idx > 0) map.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
      }
      return Array.from(map.entries()).map(([k, v]) => k + '=' + v).join('; ');
    }

    async function call(method, urlPath, body, state = { cookie: '', csrf: '' }) {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (state.cookie) headers['Cookie'] = state.cookie;
      if (state.csrf && method !== 'GET') headers['x-csrf-token'] = state.csrf;
      const res = await fetch(base + urlPath, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      state.cookie = mergeCookies(state.cookie, setCookies);
      const data = await res.json();
      return { status: res.status, data };
    }

    try {
      // 1. GET /zones requires authentication
      const unauthZones = await call('GET', '/api/v1/zones');
      assert.equal(unauthZones.status, 401, 'Unauthenticated GET /zones must return 401');

      // Get CSRF token
      const userState = { cookie: '', csrf: '' };
      const csrfRes = await call('GET', '/api/v1/auth/csrf', undefined, userState);
      assert.equal(csrfRes.status, 200);
      userState.csrf = csrfRes.data.data.csrfToken;

      // 2. pqc-handshake requires mode
      const noMode = await call('POST', '/api/v1/crypto/pqc-handshake', { keyId: 'k', cipherTextBase64: 'AA==', confirmationMac: 'AA==' }, userState);
      assert.equal(noMode.status, 400, 'Missing mode on pqc-handshake must return 400');

      // 3. emergency acknowledge requires valid outcome
      const noOutcome = await call('POST', '/api/v1/alerts/emergency/fake-token/acknowledge', {}, userState);
      assert.equal(noOutcome.status, 400, 'Missing outcome must return 400');
      const badOutcome = await call('POST', '/api/v1/alerts/emergency/fake-token/acknowledge', { outcome: 'wrong' }, userState);
      assert.equal(badOutcome.status, 400, 'Invalid outcome must return 400');

      // Login as demo user
      const login = await call('POST', '/api/v1/auth/login', { email: 'asha@saferoam.app', password: 'SafeRoam2026!' }, userState);
      assert.equal(login.status, 200, 'Demo user login must succeed');

      // 4. Evidence requires valid type & pqcEnvelope.v === 1
      const badEvType = await call('POST', '/api/v1/evidence', { type: 'video', content: 'x' }, userState);
      assert.equal(badEvType.status, 400, 'Unsupported evidence type video must return 400');
      const badEnvV = await call('POST', '/api/v1/evidence', { type: 'text', pqcEnvelope: { alg: 'ML-KEM-768+AES-256-GCM', keyId: 'k', iv: 'a', ct: 'b' } }, userState);
      assert.equal(badEnvV.status, 400, 'pqcEnvelope missing v: 1 must return 400');

      // 5. Batch ping cap: 0 or 101 pings rejected with 400
      const start = await call('POST', '/api/v1/sessions/start', { expectedDurationS: 1800, originLat: 12.97, originLng: 77.59 }, userState);
      assert.equal(start.status, 201);
      const sessionId = start.data.data.sessionId;
      const zeroPings = await call('POST', '/api/v1/sessions/' + sessionId + '/pings/batch', { pings: [] }, userState);
      assert.equal(zeroPings.status, 400, 'Empty ping batch must return 400');
      const tooManyPings = Array.from({ length: 101 }, () => ({ lat: 12.97, lng: 77.59 }));
      const overCap = await call('POST', '/api/v1/sessions/' + sessionId + '/pings/batch', { pings: tooManyPings }, userState);
      assert.equal(overCap.status, 400, '101-ping batch must return 400');

      // 6. Zone vote de-duplication per user
      const zoneRes = await call('POST', '/api/v1/zones', { lat: 12.97, lng: 77.59, category: 'poor_lighting', title: 'Contract test zone' }, userState);
      assert.equal(zoneRes.status, 201);
      const zoneId = zoneRes.data.data.id;
      const vote1 = await call('POST', '/api/v1/zones/' + zoneId + '/vote', {}, userState);
      assert.equal(vote1.status, 200);
      assert.equal(vote1.data.data.voteCount, 1);
      assert.equal(vote1.data.meta.alreadyVoted, false);
      const vote2 = await call('POST', '/api/v1/zones/' + zoneId + '/vote', {}, userState);
      assert.equal(vote2.status, 200);
      assert.equal(vote2.data.data.voteCount, 1, 'Duplicate zone vote must not increment voteCount');
      assert.equal(vote2.data.meta.alreadyVoted, true);

      // 7. Unknown /admin/* returns 404 (not 200 [])
      const adminState = { cookie: '', csrf: '' };
      const adminCsrf = await call('GET', '/api/v1/auth/csrf', undefined, adminState);
      adminState.csrf = adminCsrf.data.data.csrfToken;
      const adminLogin = await call('POST', '/api/v1/admin/login', { email: 'admin@saferoam.com', password: 'SafeRoamAdmin2026!' }, adminState);
      assert.equal(adminLogin.status, 200, 'Admin login must succeed');
      const unknownAdmin = await call('GET', '/api/v1/admin/does-not-exist', undefined, adminState);
      assert.equal(unknownAdmin.status, 404, 'Unknown /admin/* route must return 404');
      assert.equal(unknownAdmin.data.success, false);
    } finally {
      server.close();
    }
  `;

  execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
    cwd: ROOT,
    stdio: 'pipe',
    encoding: 'utf8',
  });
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
    'npm run check:api-types',
    'npm run validate:k8s',
    'npm run audit:deps',
    './mvnw -B test',
    'gradle testDebugUnitTest lintDebug bundleRelease',
  ]) {
    assert.equal(ciYml.includes(requiredCmd), true, `ci.yml missing required CI command: ${requiredCmd}`);
  }

  const microCiYml = fs.readFileSync(path.join(ROOT, '.github/workflows/microservices-ci.yml'), 'utf8');
  assert.equal(microCiYml.includes("'docs/openapi/**'"), true, 'microservices-ci.yml must trigger on docs/openapi/**');
  assert.equal(microCiYml.includes('npm run check:api-types'), true, 'microservices-ci.yml must run check:api-types');

  const securityOpsTpl = fs.readFileSync(
    path.join(ROOT, 'deploy/k8s/charts/saferoam-service/templates/security-and-ops.yaml'),
    'utf8'
  );
  assert.equal(securityOpsTpl.includes('"helm.sh/hook": pre-install,pre-upgrade'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-weight": "-10"'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-weight": "-5"'), true);
  assert.equal(securityOpsTpl.includes('"helm.sh/hook-delete-policy": before-hook-creation,hook-succeeded'), true);
});
