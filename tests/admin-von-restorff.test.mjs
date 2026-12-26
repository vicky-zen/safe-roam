import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';

const COMPONENTS_DIR = resolve('apps/web-admin/src/app/components');

function listComponentFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...listComponentFiles(full));
    } else if (full.endsWith('.html') || (full.endsWith('.ts') && !full.endsWith('.spec.ts'))) {
      out.push(full);
    }
  }
  return out;
}

test('Admin Von Restorff: .sr-btn-danger-solid is restricted to final destructive confirmation dialogs', () => {
  const hits = [];

  for (const file of listComponentFiles(COMPONENTS_DIR)) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes('sr-btn-danger-solid')) {
        hits.push({ file: file.replace(COMPONENTS_DIR, ''), line: idx + 1, text: line.trim() });
      }
    });
  }

  assert.ok(hits.length > 0, 'Expected final confirmation dialogs to use .sr-btn-danger-solid');

  // Allowed final confirmation locations only:
  // 1. users.component.html -> confirmSuspension() dialog footer
  // 2. webhooks.component.ts -> confirmationService.confirm acceptButtonStyleClass
  // 3. governance.component.html -> submit decision modal confirm button (non-approve)
  const allowedPatterns = [
    /users\/users\.component\.html$/,
    /webhooks\/webhooks\.component\.ts$/,
    /governance\/governance\.component\.html$/,
  ];

  for (const hit of hits) {
    assert.ok(
      allowedPatterns.some((re) => re.test(hit.file)),
      `Unexpected solid danger button in ${hit.file}:${hit.line} -> ${hit.text}`
    );
  }
});

test('Admin Von Restorff: routine actions stay outlined/neutral, review actions amber, active SOS stays prominent red', () => {
  const dashboardHtml = readFileSync(join(COMPONENTS_DIR, 'dashboard/dashboard.component.html'), 'utf8');
  assert.ok(dashboardHtml.includes('class="sr-btn sr-btn-outline sr-btn-sm" routerLink="/alerts"'));
  assert.ok(dashboardHtml.includes('stats().activeSos > 0'));
  assert.ok(dashboardHtml.includes('class="live-threat-broadcast"'));
  assert.ok(dashboardHtml.includes('[class.sos-active]="stats().activeSos > 0"'));
  assert.ok(dashboardHtml.includes('[class.red-txt]="stats().activeSos > 0"'));

  const alertsHtml = readFileSync(join(COMPONENTS_DIR, 'alerts/alerts.component.html'), 'utf8');
  assert.ok(alertsHtml.includes("[class.live-distress]=\"a.status === 'active'\""));
  assert.ok(alertsHtml.includes("[class.crimson]=\"a.status === 'active'\""));
  assert.ok(!alertsHtml.includes('sr-btn-danger-solid'));

  const securityOpsHtml = readFileSync(
    join(COMPONENTS_DIR, 'security-ops/security-ops.component.html'),
    'utf8'
  );
  assert.ok(securityOpsHtml.includes('sr-btn sr-btn-warning-outline'));
  assert.ok(!securityOpsHtml.includes('sr-btn-danger-solid'));

  const governanceHtml = readFileSync(
    join(COMPONENTS_DIR, 'governance/governance.component.html'),
    'utf8'
  );
  assert.ok(governanceHtml.includes('sr-btn sr-btn-warning-outline'));
});
