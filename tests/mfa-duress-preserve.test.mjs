import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import { generateTotpCode } from '../packages/contracts/dist/index.js';
import {
  MfaSecretCipher,
  verifySignedSessionToken,
} from '../services/identity-service/dist/domain/models.js';
import { IdentityApplicationService } from '../services/identity-service/dist/application/identity.service.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';

function createTestIdentityService() {
  const signingSecret = 'duress-mfa-test-signing-secret-32c!';
  const mfaKey = crypto.randomBytes(32);
  const repo = new InMemoryIdentityRepository();
  const outbox = {
    enqueue: async () => ({ id: 'outbox-1' }),
    listPending: async () => [],
    markPublished: async () => undefined,
    markFailed: async () => undefined,
  };
  const cipher = new MfaSecretCipher(mfaKey);
  const service = new IdentityApplicationService(repo, outbox, signingSecret, cipher);
  return { service, repo, signingSecret };
}

test('disableMfa preserves isDuress=true from the current duress session token', async () => {
  const { service, repo, signingSecret } = createTestIdentityService();

  await service.register({
    name: 'Asha Rao',
    email: 'asha.duress@example.com',
    phone: '+919876543210',
    password: 'PrimaryPassword1!',
    duressPassword: 'DuressPassword1!',
    termsAccepted: true,
    privacyAccepted: true,
  });

  // Normal login to enroll MFA
  const normalLogin = await service.login({
    email: 'asha.duress@example.com',
    password: 'PrimaryPassword1!',
  });
  const enroll = await service.enrollMfa(normalLogin.user.id);
  const totp = generateTotpCode(enroll.secret);
  await service.confirmMfa(normalLogin.user.id, totp, normalLogin.token);

  // Duress login issues a token with isDuress: true (bypasses MFA prompt)
  const duressLogin = await service.login({
    email: 'asha.duress@example.com',
    password: 'DuressPassword1!',
  });
  const duressClaims = verifySignedSessionToken(duressLogin.token, signingSecret);
  assert.ok(duressClaims);
  assert.equal(duressClaims.isDuress, true);

  // Disabling MFA with the duress session token must keep isDuress: true on the replacement token
  const disableTotp = generateTotpCode(enroll.secret);
  const result = await service.disableMfa(
    duressLogin.user.id,
    'PrimaryPassword1!',
    { totpCode: disableTotp },
    duressLogin.token
  );
  assert.equal(result.mfaEnabled, false);

  const replacementClaims = verifySignedSessionToken(result.token, signingSecret);
  assert.ok(replacementClaims);
  assert.equal(replacementClaims.isDuress, true, 'disableMfa must preserve isDuress=true');
  assert.equal(await repo.isSessionRevoked(duressClaims.jti), true, 'old duress token must be revoked');
});

test('disableMfa keeps isDuress=false for a normal session token', async () => {
  const { service, signingSecret } = createTestIdentityService();

  await service.register({
    name: 'Meera Nair',
    email: 'meera.normal@example.com',
    phone: '+919876543211',
    password: 'PrimaryPassword1!',
    termsAccepted: true,
    privacyAccepted: true,
  });

  const normalLogin = await service.login({
    email: 'meera.normal@example.com',
    password: 'PrimaryPassword1!',
  });
  const enroll = await service.enrollMfa(normalLogin.user.id);
  const confirm = await service.confirmMfa(
    normalLogin.user.id,
    generateTotpCode(enroll.secret),
    normalLogin.token
  );

  const result = await service.disableMfa(
    normalLogin.user.id,
    'PrimaryPassword1!',
    { totpCode: generateTotpCode(enroll.secret) },
    confirm.token
  );
  assert.equal(result.mfaEnabled, false);

  const replacementClaims = verifySignedSessionToken(result.token, signingSecret);
  assert.ok(replacementClaims);
  assert.equal(replacementClaims.isDuress, false);
});
