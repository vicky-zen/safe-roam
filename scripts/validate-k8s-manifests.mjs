#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SERVICES = [
  'api-gateway',
  'identity-service',
  'journey-service',
  'anomaly-service',
  'alerting-service',
  'community-service',
  'evidence-service',
  'operations-service',
];
const ENVS = ['dev', 'staging', 'prod'];
const ALLOWED_DOMAINS = new Set(['edge', 'core', 'safety', 'ops']);

const errors = [];

function assertFileExists(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing required manifest: ${relPath}`);
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

// 1. Validate Helm chart core files & schema
assertFileExists('deploy/k8s/charts/saferoam-service/Chart.yaml');
assertFileExists('deploy/k8s/charts/saferoam-service/values.yaml');
const schemaRaw = assertFileExists('deploy/k8s/charts/saferoam-service/values.schema.json');
if (schemaRaw) {
  try {
    const schema = JSON.parse(schemaRaw);
    if (!Array.isArray(schema.required) || !schema.required.includes('serviceName')) {
      errors.push('Helm values.schema.json missing required serviceName constraint');
    }
  } catch (err) {
    errors.push(`Invalid JSON in values.schema.json: ${err.message}`);
  }
}

// 2. Validate platform manifests & ArgoCD GitOps manifests
for (const platformFile of [
  'deploy/k8s/platform/namespaces.yaml',
  'deploy/k8s/platform/gateway-api.yaml',
  'deploy/k8s/platform/mtls-security.yaml',
  'deploy/k8s/platform/otel-collector.yaml',
  'deploy/k8s/platform/external-secrets-store.yaml',
  'deploy/k8s/gitops/root-app.yaml',
  'deploy/k8s/gitops/services-applicationset.yaml',
]) {
  assertFileExists(platformFile);
}

const STATEFUL_NODE_SERVICES = new Set([
  'identity-service',
  'journey-service',
  'alerting-service',
  'community-service',
  'evidence-service',
  'operations-service',
]);

// 1b. Validate Helm pre-install/pre-upgrade migration Job template & hardening
const securityOpsTpl = assertFileExists('deploy/k8s/charts/saferoam-service/templates/security-and-ops.yaml');
if (securityOpsTpl) {
  for (const requiredSnippet of [
    '"helm.sh/hook": pre-install,pre-upgrade',
    '"helm.sh/hook-delete-policy": before-hook-creation,hook-succeeded',
    'kind: Job',
    'automountServiceAccountToken: false',
    'readOnlyRootFilesystem:',
    'optional: false',
  ]) {
    if (!securityOpsTpl.includes(requiredSnippet)) {
      errors.push(`security-and-ops.yaml missing required migration Job directive: ${requiredSnippet}`);
    }
  }
}

// 3. Validate all 8 services base values.yaml + dev/staging/prod overlays
for (const svc of SERVICES) {
  const basePath = `deploy/k8s/services/${svc}/values.yaml`;
  const baseContent = assertFileExists(basePath);
  if (baseContent) {
    const nameMatch = baseContent.match(/^serviceName:\s*([a-z0-9-]+)\s*$/m);
    const domainMatch = baseContent.match(/^domain:\s*([a-z]+)\s*$/m);
    const portMatch = baseContent.match(/^\s+port:\s*(\d+)\s*$/m);
    if (!nameMatch || nameMatch[1] !== svc) {
      errors.push(`${basePath}: serviceName must equal '${svc}'`);
    }
    if (!domainMatch || !ALLOWED_DOMAINS.has(domainMatch[1])) {
      errors.push(`${basePath}: domain must be one of edge|core|safety|ops`);
    }
    if (!portMatch || Number(portMatch[1]) < 1 || Number(portMatch[1]) > 65535) {
      errors.push(`${basePath}: invalid service.port`);
    }
    if (STATEFUL_NODE_SERVICES.has(svc)) {
      if (!/migrations:\s*\n\s*enabled:\s*true\s*\n\s*command:\s*\["node",\s*"dist\/migrate\.js"\]/m.test(baseContent)) {
        errors.push(`${basePath}: stateful service must enable migrations with ["node", "dist/migrate.js"]`);
      }
    }
  }

  for (const env of ENVS) {
    const envPath = `deploy/k8s/services/${svc}/values-${env}.yaml`;
    const envContent = assertFileExists(envPath);
    if (envContent) {
      if (!/^replicaCount:\s*\d+/m.test(envContent)) {
        errors.push(`${envPath}: missing replicaCount`);
      }
      if (!/^\s*limits:/m.test(envContent) || !/^\s*requests:/m.test(envContent)) {
        errors.push(`${envPath}: missing resource requests/limits`);
      }
      if (env === 'prod' && !/podDisruptionBudget:\s*\n\s*enabled:\s*true/m.test(envContent)) {
        errors.push(`${envPath}: production overlay must enable podDisruptionBudget`);
      }
    }
  }
}

// 4. Validate OpenAPI contract exists
const openapi = assertFileExists('packages/contracts/openapi.yaml');
if (openapi && !openapi.startsWith('openapi: 3.1.0')) {
  errors.push('packages/contracts/openapi.yaml must declare openapi: 3.1.0');
}

if (errors.length > 0) {
  console.error('Kubernetes & contract validation failed:\n' + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(`Validated ${SERVICES.length} services × ${ENVS.length} environments, platform manifests, Helm migration hooks, and OpenAPI 3.1 contract successfully.`);
