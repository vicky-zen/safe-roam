import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'apps', 'web-client');

test('Architecture: App.tsx and mock-api.ts are decomposed into feature modules', () => {
  const appPath = path.join(CLIENT_DIR, 'src/App.tsx');
  const appCode = fs.readFileSync(appPath, 'utf8');
  assert.ok(appCode.split('\n').length < 100, 'App.tsx should be a thin shell (< 100 lines)');
  assert.match(appCode, /\blazy\(/);
  assert.match(appCode, /<Suspense\b/);
  assert.match(appCode, /<ErrorBoundary\b/);

  const requiredClientModules = [
    'src/types/app.ts',
    'src/lib/ui.tsx',
    'src/hooks/useResources.ts',
    'src/components/ErrorBoundary.tsx',
    'src/components/ui/FeatureLoader.tsx',
    'src/app/AuthenticatedApp.tsx',
    'src/features/auth/AuthView.tsx',
    'src/features/journey/HomeView.tsx',
    'src/features/journey/JourneysView.tsx',
    'src/features/contacts/ContactsView.tsx',
    'src/features/checkins/CheckinsView.tsx',
    'src/features/community/UnsafeZonesView.tsx',
    'src/features/alerts/AlertsView.tsx',
    'src/features/vault/ToolsView.tsx',
    'src/features/settings/SettingsView.tsx',
    'src/features/tracking/PublicTrackingView.tsx',
    'src/features/tracking/ContactResponseView.tsx',
  ];
  for (const rel of requiredClientModules) {
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, rel)), `Missing client module: ${rel}`);
  }

  const mockFacade = fs.readFileSync(path.join(CLIENT_DIR, 'mock-api.ts'), 'utf8');
  assert.ok(mockFacade.split('\n').length < 80, 'mock-api.ts should be a thin facade (< 80 lines)');
  assert.match(mockFacade, /export function createMockApiMiddleware/);

  const requiredMockModules = [
    'mock-api/types.ts',
    'mock-api/store.ts',
    'mock-api/http.ts',
    'mock-api/routes/pqc.ts',
    'mock-api/routes/auth.ts',
    'mock-api/routes/public.ts',
    'mock-api/routes/core.ts',
    'mock-api/routes/admin.ts',
  ];
  for (const rel of requiredMockModules) {
    assert.ok(fs.existsSync(path.join(CLIENT_DIR, rel)), `Missing mock-api module: ${rel}`);
  }
});

test('Architecture: ErrorBoundary supports section and page recovery around lazy routes', () => {
  const eb = fs.readFileSync(path.join(CLIENT_DIR, 'src/components/ErrorBoundary.tsx'), 'utf8');
  assert.match(eb, /variant\?:\s*'page'\s*\|\s*'section'/);
  assert.match(eb, /resetKey\?:/);
  assert.match(eb, /componentDidUpdate/);
  assert.match(eb, /href="tel:112"/);

  const authApp = fs.readFileSync(path.join(CLIENT_DIR, 'src/app/AuthenticatedApp.tsx'), 'utf8');
  assert.match(authApp, /<ErrorBoundary[\s\S]*variant="section"[\s\S]*resetKey=\{view\}/);
  assert.match(authApp, /<Suspense\b/);
  for (const viewName of [
    'AuthView',
    'HomeView',
    'JourneysView',
    'ContactsView',
    'CheckinsView',
    'UnsafeZonesView',
    'AlertsView',
    'ToolsView',
    'SettingsView',
  ]) {
    assert.match(authApp, new RegExp(`lazy\\(\\(\\) => import\\('\\.\\.\\/features\\/[^']+\\/${viewName}'\\)\\)`));
  }
});

test('Production safety: vite.config.ts blocks mock code and built dist has zero mock artifacts', () => {
  const viteCfg = fs.readFileSync(path.join(CLIENT_DIR, 'vite.config.ts'), 'utf8');
  assert.doesNotMatch(viteCfg, /^import .*mock-api/m, 'vite.config.ts must not statically import mock-api');
  assert.match(viteCfg, /command === 'serve' && !isProd && !hasProxy/);
  assert.match(viteCfg, /blockMockInProductionPlugin\(\)/);
  assert.match(viteCfg, /__SAFEROAM_DEMO_MODE__/);

  const assetsDir = path.join(CLIENT_DIR, 'dist/assets');
  assert.ok(fs.existsSync(assetsDir), 'Production dist/assets must exist');
  const files = fs.readdirSync(assetsDir);
  const jsFiles = files.filter((f) => f.endsWith('.js'));

  // Confirm lazy-loaded feature chunks were emitted separately
  for (const prefix of ['AuthView-', 'HomeView-', 'JourneysView-', 'ContactsView-', 'AlertsView-', 'ToolsView-', 'SettingsView-', 'PublicTrackingView-', 'ContactResponseView-']) {
    assert.ok(jsFiles.some((f) => f.startsWith(prefix)), `Expected lazy-loaded chunk starting with ${prefix}`);
  }

  // Confirm zero mock code, demo UI, or demo credentials shipped in production JS chunks
  const forbidden = [
    'createMockApiMiddleware',
    'saferoam-mock-api',
    'mock-api',
    'Explore Demo Workspace',
    'enterDemo',
    'SafeRoamAdmin2026!',
    'SafeRoam2026!',
    'asha@saferoam.app',
  ];
  for (const file of jsFiles) {
    const code = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    for (const marker of forbidden) {
      assert.equal(code.includes(marker), false, `Production chunk ${file} must not contain "${marker}"`);
    }
  }
});

test('Image optimization: login hero uses lightweight light/dark SVG backgrounds with explicit dimensions', () => {
  const lightSvgPath = path.join(CLIENT_DIR, 'src/assets/login-bg-pwa-light.svg');
  const darkSvgPath = path.join(CLIENT_DIR, 'src/assets/login-bg-pwa-dark.svg');

  assert.ok(fs.existsSync(lightSvgPath), 'Light SVG login background must exist');
  assert.ok(fs.existsSync(darkSvgPath), 'Dark SVG login background must exist');

  const lightSize = fs.statSync(lightSvgPath).size;
  const darkSize = fs.statSync(darkSvgPath).size;
  assert.ok(lightSize < 10_000, `Light SVG login background must be < 10 KB (got ${lightSize} bytes)`);
  assert.ok(darkSize < 10_000, `Dark SVG login background must be < 10 KB (got ${darkSize} bytes)`);

  const authView = fs.readFileSync(path.join(CLIENT_DIR, 'src/features/auth/AuthView.tsx'), 'utf8');
  assert.match(authView, /login-bg-pwa-light\.svg/);
  assert.match(authView, /login-bg-pwa-dark\.svg/);
  assert.match(authView, /width=\{1200\}/);
  assert.match(authView, /height=\{900\}/);
  assert.match(authView, /decoding="async"/);
  assert.doesNotMatch(authView, /pwa_login_twilight/);

  const uiTsx = fs.readFileSync(path.join(CLIENT_DIR, 'src/lib/ui.tsx'), 'utf8');
  assert.match(uiTsx, /width=\{px\}/);
  assert.match(uiTsx, /height=\{px\}/);
  assert.match(uiTsx, /decoding="async"/);
});
