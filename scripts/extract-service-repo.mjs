#!/usr/bin/env node
/**
 * SafeRoam Polyrepo Extraction Tool
 *
 * Exports any independently deployable microservice into a standalone repository
 * directory containing its source code, Dockerfile, standalone Helm chart, and
 * independent GitHub Actions workflow — ready to `git init && git push`.
 *
 * Usage:
 *   node scripts/extract-service-repo.mjs <service-name> <output-dir>
 */

import fs from 'node:fs';
import path from 'node:path';

const ALLOWED_SERVICES = new Set([
  'api-gateway',
  'identity-service',
  'journey-service',
  'alerting-service',
  'community-service',
  'evidence-service',
  'operations-service',
  'anomaly-service',
]);

const [, , serviceName, rawOutDir] = process.argv;

if (!serviceName || !ALLOWED_SERVICES.has(serviceName) || !rawOutDir) {
  console.error('Usage: node scripts/extract-service-repo.mjs <service-name> <output-dir>');
  console.error(`Valid services: ${[...ALLOWED_SERVICES].join(', ')}`);
  process.exit(1);
}

const repoRoot = process.cwd();
const serviceSrc = path.resolve(repoRoot, 'services', serviceName);
const chartSrc = path.resolve(repoRoot, 'deploy', 'k8s', 'charts', 'saferoam-service');
const valuesSrc = path.resolve(repoRoot, 'deploy', 'k8s', 'services', serviceName, 'values.yaml');
const outDir = path.resolve(repoRoot, rawOutDir);

fs.mkdirSync(outDir, { recursive: true });
fs.cpSync(serviceSrc, outDir, {
  recursive: true,
  filter: (src) => !src.includes(`${path.sep}node_modules`) && !src.includes(`${path.sep}dist`) && !src.includes(`${path.sep}target`),
});

// Bundle standalone Helm chart for this service repository
const chartDest = path.join(outDir, 'charts', serviceName);
fs.mkdirSync(chartDest, { recursive: true });
fs.cpSync(chartSrc, chartDest, { recursive: true });
if (fs.existsSync(valuesSrc)) {
  fs.copyFileSync(valuesSrc, path.join(chartDest, 'values.yaml'));
}

// Generate standalone per-repo CI workflow
const workflowDir = path.join(outDir, '.github', 'workflows');
fs.mkdirSync(workflowDir, { recursive: true });
const workflowYaml = `name: ${serviceName} CI/CD

on:
  push:
    branches: [main]
  pull_request:

jobs:
  build-and-publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: azure/setup-helm@v4
      - name: Lint Helm Chart
        run: helm lint charts/${serviceName}
      - name: Build Container Image
        uses: docker/build-push-action@v6
        with:
          context: .
          push: \${{ github.ref == 'refs/heads/main' }}
          tags: ghcr.io/saferoam/${serviceName}:\${{ github.sha }}
          provenance: true
          sbom: true
`;
fs.writeFileSync(path.join(workflowDir, 'ci.yml'), workflowYaml, 'utf8');

console.log(`Extracted standalone repository for ${serviceName} -> ${outDir}`);
console.log('Next steps:');
console.log(`  1. Publish @saferoam/contracts to your private registry (GitHub Packages / Artifact Registry)`);
console.log(`  2. Initialize Git inside ${outDir} and connect to your new remote repository`);
console.log(`  3. Update deploy/k8s/gitops/services-applicationset.yaml repoURL for ${serviceName}`);
