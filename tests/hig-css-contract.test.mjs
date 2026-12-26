import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'apps', 'web-client');
const ADMIN_DIR = path.join(ROOT, 'apps', 'web-admin');
const ANDROID_DIR = path.join(ROOT, 'apps', 'mobile-android', 'app', 'src', 'main', 'java', 'com', 'saferoam', 'app');

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test('PWA HTML & manifest preserve safe-area viewport, interactive-widget, standalone meta, and theme-color sync', () => {
  const html = fs.readFileSync(path.join(CLIENT_DIR, 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /interactive-widget=resizes-content/);
  assert.match(html, /name="theme-color" content="#FAF9F7" media="\(prefers-color-scheme: light\)"/);
  assert.match(html, /name="theme-color" content="#0A0A0B" media="\(prefers-color-scheme: dark\)"/);
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-status-bar-style" content="black-translucent"/);
  assert.match(html, /localStorage\.getItem\('sr_client_theme'\)/);
});

test('Approved font stack restores bundled Atkinson Hyperlegible and IBM Plex Mono and emits font files in dist', () => {
  const clientPkg = JSON.parse(fs.readFileSync(path.join(CLIENT_DIR, 'package.json'), 'utf8'));
  const allDeps = { ...clientPkg.dependencies, ...clientPkg.devDependencies };
  assert.equal('@fontsource/atkinson-hyperlegible' in allDeps, true);
  assert.equal('@fontsource/ibm-plex-mono' in allDeps, true);

  const mainTsx = fs.readFileSync(path.join(CLIENT_DIR, 'src/main.tsx'), 'utf8');
  assert.match(mainTsx, /@fontsource\/atkinson-hyperlegible\/latin-400\.css/);
  assert.match(mainTsx, /@fontsource\/atkinson-hyperlegible\/latin-700\.css/);
  assert.match(mainTsx, /@fontsource\/ibm-plex-mono\/latin-400\.css/);
  assert.match(mainTsx, /@fontsource\/ibm-plex-mono\/latin-600\.css/);

  const css = fs.readFileSync(path.join(CLIENT_DIR, 'src/tailwind.css'), 'utf8');
  assert.match(
    css,
    /--font-sans:\s*-apple-system,\s*BlinkMacSystemFont,\s*"Atkinson Hyperlegible",\s*"Noto Sans Tamil",\s*"Noto Sans Devanagari",\s*system-ui/
  );
  assert.match(css, /--font-mono:\s*"IBM Plex Mono",\s*ui-monospace/);

  const distAssetsDir = path.join(CLIENT_DIR, 'dist', 'assets');
  assert.equal(fs.existsSync(distAssetsDir), true, 'Expected apps/web-client/dist/assets to exist — run build:client first');
  const distFiles = fs.readdirSync(distAssetsDir);
  assert.ok(
    distFiles.some((f) => /atkinson-hyperlegible.*\.woff2$/i.test(f)),
    'Expected bundled atkinson-hyperlegible .woff2 font file in dist/assets'
  );
  assert.ok(
    distFiles.some((f) => /ibm-plex-mono.*\.woff2$/i.test(f)),
    'Expected bundled ibm-plex-mono .woff2 font file in dist/assets'
  );

  const adminHtml = fs.readFileSync(path.join(ADMIN_DIR, 'src/index.html'), 'utf8');
  assert.doesNotMatch(adminHtml, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
});

test('PWA CSS covers Dynamic-Type rem scale, Tamil/Hindi line-height, overscroll, tap highlight, >=0.92 nav glass, #FF6B85 dark brand text, and fallbacks', () => {
  const css = fs.readFileSync(path.join(CLIENT_DIR, 'src/tailwind.css'), 'utf8');
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /overscroll-behavior-y:\s*none/);
  assert.match(css, /-webkit-tap-highlight-color:\s*transparent/);
  assert.match(css, /:lang\(ta\)[\s\S]*:lang\(hi\)[\s\S]*line-height:\s*1\.68/);
  assert.match(css, /\.text-caption-1\s*\{[^}]*font-size:\s*0\.75rem/);
  assert.match(css, /--sr-nav-glass:\s*rgba\(255,\s*255,\s*255,\s*0\.92\)/);
  assert.match(css, /--sr-nav-glass:\s*rgba\(20,\s*20,\s*22,\s*0\.92\)/);
  assert.match(css, /--sr-brand-text:\s*#FF6B85/);
  assert.match(css, /@supports not \(\(backdrop-filter:\s*blur\(12px\)\)/);
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /env\(safe-area-inset-left/);
  assert.match(css, /env\(safe-area-inset-right/);
  assert.match(css, /overscroll-behavior-y:\s*contain/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /@media\s*\(prefers-reduced-transparency:\s*reduce\)[\s\S]*backdrop-filter:\s*none\s*!important/);
  assert.match(css, /@media\s*\(prefers-contrast:\s*more\)/);
  assert.match(css, /\.sr-skip-link/);

  const authApp = fs.readFileSync(path.join(CLIENT_DIR, 'src/app/AuthenticatedApp.tsx'), 'utf8');
  const bottomNav = authApp.match(/<nav\s+aria-label="Primary navigation"[^>]*>/);
  assert.ok(bottomNav, 'Expected bottom tab bar nav');
  assert.doesNotMatch(bottomNav[0], /sr-material-bar/, 'Bottom tab bar must be solid with no blur');
  assert.match(bottomNav[0], /bg-sr-surface/);

  const settingsView = fs.readFileSync(path.join(CLIENT_DIR, 'src/features/settings/SettingsView.tsx'), 'utf8');
  const passwordInputs = [...settingsView.matchAll(/<input[^>]*type="password"[^>]*>/g)];
  assert.ok(passwordInputs.length >= 5, 'Expected password inputs in SettingsView');
  for (const match of passwordInputs) {
    assert.match(match[0], /autoComplete="(current-password|new-password)"/, `Missing autoComplete on: ${match[0]}`);
  }
});

test('Glass/blur materials are strictly limited to PWA nav bars and non-emergency sheets', () => {
  const adminFiles = walkFiles(path.join(ADMIN_DIR, 'src'), ['.scss', '.css', '.ts', '.html']);
  for (const file of adminFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /backdrop-filter|backdrop-blur/, `Unexpected blur in Admin file: ${file}`);
  }

  const clientFiles = walkFiles(path.join(CLIENT_DIR, 'src'), ['.tsx', '.ts', '.css']);
  for (const file of clientFiles) {
    const content = fs.readFileSync(file, 'utf8');
    if (/backdrop-filter|backdrop-blur/.test(content)) {
      assert.equal(
        path.normalize(file),
        path.normalize(path.join(CLIENT_DIR, 'src/tailwind.css')),
        `Unexpected blur outside tailwind.css: ${file}`
      );
    }
  }
});

test('Angular Admin enforces sr_theme, prefers-contrast: more, plain destructive button, and 44px shell targets', () => {
  const themeSvc = fs.readFileSync(path.join(ADMIN_DIR, 'src/app/services/theme.service.ts'), 'utf8');
  assert.match(themeSvc, /sessionStorage\.getItem\('sr_theme'\)/);
  assert.match(themeSvc, /startViewTransition/);

  const premium = fs.readFileSync(path.join(ADMIN_DIR, 'src/styles/_premium.scss'), 'utf8');
  assert.match(premium, /@media\s*\(prefers-contrast:\s*more\)/);
  assert.match(premium, /\.mobile-toggle-btn\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);

  const primitives = fs.readFileSync(path.join(ADMIN_DIR, 'src/styles/_primitives.scss'), 'utf8');
  const dangerBlock = primitives.match(/&\.sr-btn-danger\s*\{[^}]*\}/);
  assert.ok(dangerBlock, 'Expected &.sr-btn-danger rule in _primitives.scss');
  assert.doesNotMatch(dangerBlock[0], /#D92D4B/i, 'Admin destructive button must not use filled SOS red');
  assert.match(dangerBlock[0], /background-color:\s*transparent/);

  const navScss = fs.readFileSync(path.join(ADMIN_DIR, 'src/app/components/nav/nav.component.scss'), 'utf8');
  assert.match(navScss, /\.menu-link\s*\{[^}]*min-height:\s*44px;/);
  assert.match(navScss, /\.collapse-toggle\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
});

test('Android Material 3 tokens, 48dp touch target, instant SOS/error color, and tab semantics', () => {
  const tokens = fs.readFileSync(path.join(ANDROID_DIR, 'core/ui/DesignTokens.kt'), 'utf8');
  assert.match(tokens, /val Minimum:\s*Dp\s*=\s*48\.dp/);

  const typeKt = fs.readFileSync(path.join(ANDROID_DIR, 'theme/Type.kt'), 'utf8');
  assert.match(typeKt, /bodyLarge\s*=\s*TextStyle\([^)]*fontSize\s*=\s*16\.sp/);
  assert.match(typeKt, /bodyMedium\s*=\s*TextStyle\([^)]*fontSize\s*=\s*14\.sp/);
  assert.match(typeKt, /labelLarge\s*=\s*TextStyle\([^)]*fontSize\s*=\s*14\.sp/);

  const themeKt = fs.readFileSync(path.join(ANDROID_DIR, 'theme/Theme.kt'), 'utf8');
  assert.match(themeKt, /surfaceContainerHigh\s*=\s*Color\(0xFF1D1D21\)/);
  assert.match(themeKt, /error\s*=\s*target\.error/);
  assert.match(themeKt, /onError\s*=\s*target\.onError/);

  const navKt = fs.readFileSync(path.join(ANDROID_DIR, 'core/ui/BottomNavBar.kt'), 'utf8');
  assert.match(navKt, /role\s*=\s*Role\.Tab/);
  assert.match(navKt, /selected\s*=\s*active/);
  assert.match(navKt, /contentDescription\s*=\s*null/);
  assert.match(navKt, /size\(width\s*=\s*56\.dp,\s*height\s*=\s*32\.dp\)/);
});

test('Safety: no invented Bengaluru fallbacks, null alert delivery wording, and instant SOS Location unknown flag', () => {
  const forbidden = /12\.9716|77\.5946|12\.9784|77\.6408|77\.5715/;
  const srcFiles = walkFiles(path.join(CLIENT_DIR, 'src'), ['.ts', '.tsx']);
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, forbidden, `Unexpected hardcoded coordinate in ${file}`);
  }
  const coreRoute = fs.readFileSync(path.join(CLIENT_DIR, 'mock-api/routes/core.ts'), 'utf8');
  assert.doesNotMatch(coreRoute, forbidden, 'Unexpected hardcoded coordinate in mock-api/routes/core.ts');
  assert.match(coreRoute, /Location coordinates are required to report an unsafe zone\./);
  assert.match(coreRoute, /lastPingAt:\s*hasOrigin \? startedAt : null/);

  const deliverySrc = fs.readFileSync(
    path.join(ROOT, 'services/alerting-service/src/application/delivery.service.ts'),
    'utf8'
  );
  assert.match(deliverySrc, /Number\.isFinite\(Number\(alert\.lastLat\)\)/);
  assert.match(deliverySrc, /Location unknown \(not shared\)\./);

  const authApp = fs.readFileSync(path.join(CLIENT_DIR, 'src/app/AuthenticatedApp.tsx'), 'utf8');
  const triggerMatch = authApp.match(/async function triggerSos[\s\S]*?\n  \}/);
  assert.ok(triggerMatch, 'Expected triggerSos function in AuthenticatedApp.tsx');
  assert.match(triggerMatch[0], /Location unknown\./);
  assert.doesNotMatch(triggerMatch[0], /geolocation|getLocationWithRetry/);

  const scannerJava = fs.readFileSync(
    path.join(ROOT, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/engine/rules/LossOfSignalScanner.java'),
    'utf8'
  );
  assert.doesNotMatch(scannerJava, /\.lastLat\([^)]*:\s*0\.0\)/);
  assert.doesNotMatch(scannerJava, /\.lastLng\([^)]*:\s*0\.0\)/);
  assert.match(scannerJava, /\.lastLat\(context\.getLastPing\(\) != null \? context\.getLastPing\(\)\.getLat\(\) : null\)/);
  assert.match(scannerJava, /\.lastLng\(context\.getLastPing\(\) != null \? context\.getLastPing\(\)\.getLng\(\) : null\)/);
});

