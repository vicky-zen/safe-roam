import crypto from 'node:crypto';
import {
  generateTotpCode,
  generateTotpSecret,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import {
  derivePasswordHash,
  MfaSecretCipher,
} from '../services/identity-service/dist/domain/models.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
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

const identityRepo = new InMemoryIdentityRepository();
const mfaCipher = new MfaSecretCipher(localDataKey);

// Seed ephemeral local-only dev accounts (random passwords unless supplied via env).
const nowIso = new Date().toISOString();
const localUserEmail = (process.env.LOCAL_USER_EMAIL || 'asha@saferoam.app').toLowerCase();
const localUserPassword =
  process.env.LOCAL_USER_PASSWORD || `User-${crypto.randomBytes(6).toString('base64url')}!1`;
const userSalt = crypto.randomBytes(16).toString('hex');
await identityRepo.createUser({
  id: crypto.randomUUID(),
  name: 'Asha Rao',
  email: localUserEmail,
  phone: '+919876543210',
  role: 'user',
  emailVerified: true,
  phoneVerified: true,
  isSuspended: false,
  suspensionReason: null,
  salt: userSalt,
  passwordHash: derivePasswordHash(localUserPassword, userSalt).toString('hex'),
  duressSalt: null,
  duressHash: null,
  mfaEnabled: false,
  mfaSecret: null,
  mfaRecoveryCodeHashes: [],
  fcmToken: null,
  createdAt: nowIso,
  updatedAt: nowIso,
});

const localAdminEmail = (process.env.LOCAL_ADMIN_EMAIL || 'admin@saferoam.com').toLowerCase();
const localAdminPassword =
  process.env.LOCAL_ADMIN_PASSWORD || `Admin-${crypto.randomBytes(6).toString('base64url')}!1`;
const adminId = crypto.randomUUID();
const adminSalt = crypto.randomBytes(16).toString('hex');
const adminTotpSecret = generateTotpSecret();
await identityRepo.createUser({
  id: adminId,
  name: 'Local Admin',
  email: localAdminEmail,
  phone: '+919876543211',
  role: 'super_admin',
  emailVerified: true,
  phoneVerified: true,
  isSuspended: false,
  suspensionReason: null,
  salt: adminSalt,
  passwordHash: derivePasswordHash(localAdminPassword, adminSalt).toString('hex'),
  duressSalt: null,
  duressHash: null,
  mfaEnabled: true,
  mfaSecret: mfaCipher.encrypt(adminTotpSecret, adminId),
  mfaRecoveryCodeHashes: [],
  fcmToken: null,
  createdAt: nowIso,
  updatedAt: nowIso,
});

const identity = createIdentityApp({
  port: idPort,
  signingSecret,
  internalAuthSecret,
  mfaEncryptionKey: localDataKey,
  repository: identityRepo,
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
console.log('');
console.log('Local-only seeded accounts (in-memory, regenerate each restart):');
console.log(`  User:  ${localUserEmail} / ${localUserPassword}`);
console.log(`  Admin: ${localAdminEmail} / ${localAdminPassword}`);
console.log(`  Admin TOTP secret: ${adminTotpSecret}`);
console.log(`  Admin current 6-digit code: ${generateTotpCode(adminTotpSecret)}`);
console.log('');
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
