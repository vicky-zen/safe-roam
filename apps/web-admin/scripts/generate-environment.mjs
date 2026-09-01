import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];

if (!['local', 'production'].includes(mode)) {
  throw new Error('Environment must be either "local" or "production".');
}

const envPath = resolve(appRoot, `.env.${mode}`);
const values = Object.create(null);

for (const sourceLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const line = sourceLine.trim();
  if (!line || line.startsWith('#')) continue;
  const separator = line.indexOf('=');
  if (separator < 1) throw new Error(`Invalid environment line in ${envPath}: ${sourceLine}`);
  const key = line.slice(0, separator).trim();
  const rawValue = line.slice(separator + 1).trim();
  values[key] = rawValue.replace(/^(["'])(.*)\1$/, '$2');
}

const configured = (key) => Object.hasOwn(process.env, key) ? process.env[key] : values[key];
const apiOrigin = configured('SAFEROAM_API_ORIGIN');
const proxyTarget = configured('SAFEROAM_API_PROXY_TARGET');

if (apiOrigin === undefined) throw new Error(`SAFEROAM_API_ORIGIN is required in ${envPath}`);
if (mode === 'production' && !/^https:\/\//.test(apiOrigin)) {
  throw new Error('Production SAFEROAM_API_ORIGIN must be an HTTPS origin.');
}
if (!proxyTarget || !/^https?:\/\//.test(proxyTarget)) {
  throw new Error(`SAFEROAM_API_PROXY_TARGET must be an HTTP(S) origin in ${envPath}`);
}

const environmentOutput = resolve(appRoot, `src/environments/environment.${mode}.generated.ts`);
mkdirSync(dirname(environmentOutput), { recursive: true });
writeFileSync(
  environmentOutput,
  `// Generated from .env.${mode}; do not edit.\nexport const environment = ${JSON.stringify({ name: mode, apiOrigin }, null, 2)} as const;\n`,
);

if (mode === 'local') {
  const proxy = {
    '/api': { target: proxyTarget, secure: false, changeOrigin: true },
    '/socket.io': { target: proxyTarget, secure: false, changeOrigin: true, ws: true },
  };
  writeFileSync(resolve(appRoot, 'proxy.generated.json'), `${JSON.stringify(proxy, null, 2)}\n`);
}
