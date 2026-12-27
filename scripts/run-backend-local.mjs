import crypto from 'node:crypto';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createCommunityApp } from '../services/community-service/dist/app.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import { createOperationsApp } from '../services/operations-service/dist/app.js';

const gatewayPort = Number(process.env.GATEWAY_PORT || 4000);
const idPort = Number(process.env.IDENTITY_PORT || 4001);
const jPort = Number(process.env.JOURNEY_PORT || 4002);
const alPort = Number(process.env.ALERTING_PORT || 4003);
const comPort = Number(process.env.COMMUNITY_PORT || 4004);
const evPort = Number(process.env.EVIDENCE_PORT || 4005);
const opPort = Number(process.env.OPERATIONS_PORT || 4006);

const upstreams = {
  identity: `http://127.0.0.1:${idPort}`,
  journey: `http://127.0.0.1:${jPort}`,
  alerting: `http://127.0.0.1:${alPort}`,
  community: `http://127.0.0.1:${comPort}`,
  evidence: `http://127.0.0.1:${evPort}`,
  operations: `http://127.0.0.1:${opPort}`,
};

// Provide upstream URLs for services that read them from env.
process.env.IDENTITY_SERVICE_URL ??= upstreams.identity;
process.env.JOURNEY_SERVICE_URL ??= upstreams.journey;
process.env.ALERTING_SERVICE_URL ??= upstreams.alerting;
process.env.COMMUNITY_SERVICE_URL ??= upstreams.community;
process.env.EVIDENCE_SERVICE_URL ??= upstreams.evidence;
process.env.OPERATIONS_SERVICE_URL ??= upstreams.operations;

const signingSecret =
  process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const internalAuthSecret =
  process.env.INTERNAL_SERVICE_SECRET || crypto.randomBytes(32).toString('hex');
const localDataKey = crypto.randomBytes(32);

const identity = createIdentityApp({
  port: idPort,
  signingSecret,
  internalAuthSecret,
  mfaEncryptionKey: localDataKey,
});
const journey = createJourneyApp({
  port: jPort,
  internalAuthSecret,
  encryptionKey: localDataKey,
});
const alerting = createAlertingApp({
  port: alPort,
  internalAuthSecret,
});
const community = createCommunityApp({
  port: comPort,
  internalAuthSecret,
});
const evidence = createEvidenceApp({
  port: evPort,
  internalAuthSecret,
  vaultKey: localDataKey,
});
const operations = createOperationsApp({
  port: opPort,
  internalAuthSecret,
  upstreams: {
    identity: upstreams.identity,
    journey: upstreams.journey,
    alerting: upstreams.alerting,
    community: upstreams.community,
    evidence: upstreams.evidence,
  },
});

await Promise.all([
  identity.listen(idPort),
  journey.listen(jPort),
  alerting.listen(alPort),
  community.listen(comPort),
  evidence.listen(evPort),
  operations.listen(opPort),
]);

const gateway = createApiGatewayApp({
  port: gatewayPort,
  signingSecret,
  internalAuthSecret,
  allowedOrigins: [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:4200',
    'http://127.0.0.1:4200',
  ],
  upstreams,
});

const actualGwPort = await gateway.listen(gatewayPort);

console.log('');
console.log('SafeRoam local 7-service backend (in-memory) is running:');
console.log(`  API Gateway: http://127.0.0.1:${actualGwPort}/api/v1`);
console.log(`  Identity:    ${upstreams.identity}`);
console.log(`  Journey:     ${upstreams.journey}`);
console.log(`  Alerting:    ${upstreams.alerting}`);
console.log(`  Community:   ${upstreams.community}`);
console.log(`  Evidence:    ${upstreams.evidence}`);
console.log(`  Operations:  ${upstreams.operations}`);
console.log('  Note: data is in-memory only; stops when this window closes.');
console.log('  Press Ctrl+C to stop.');
console.log('');

const shutdown = async () => {
  await Promise.all([
    gateway.stop(),
    identity.stop(),
    journey.stop(),
    alerting.stop(),
    community.stop(),
    evidence.stop(),
    operations.stop(),
  ]);
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
