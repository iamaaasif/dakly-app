import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const gate = fileURLToPath(new URL('./check-release-scan.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/release-scan-high.json', import.meta.url));

test('rejects a scan report with a High finding', () => {
  const result = spawnSync(process.execPath, [gate, fixture], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FIXTURE-HIGH/);
});

test('allows an empty report and rejects an invalid report', () => {
  const folder = mkdtempSync(join(tmpdir(), 'dakly-release-scan-'));
  try {
    const path = join(folder, 'scan.json');
    writeFileSync(path, '{"matches":[]}');
    assert.equal(spawnSync(process.execPath, [gate, path]).status, 0);
    writeFileSync(path, '{}');
    assert.equal(spawnSync(process.execPath, [gate, path]).status, 2);
    writeFileSync(path, '{"matches":[{"vulnerability":{"id":5,"severity":"Low"}}]}');
    assert.equal(spawnSync(process.execPath, [gate, path]).status, 2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('reports findings for every image and still fails when a report is invalid', () => {
  const folder = mkdtempSync(join(tmpdir(), 'dakly-release-scan-'));
  try {
    const broken = join(folder, 'web.json');
    const critical = join(folder, 'worker.json');
    writeFileSync(broken, '{}');
    writeFileSync(
      critical,
      JSON.stringify({
        matches: [{ vulnerability: { id: 'FIXTURE-CRITICAL', severity: 'Critical' } }],
      }),
    );
    const findings = spawnSync(process.execPath, [gate, fixture, critical], { encoding: 'utf8' });
    assert.equal(findings.status, 1);
    assert.match(findings.stderr, /FIXTURE-HIGH/);
    assert.match(findings.stderr, /FIXTURE-CRITICAL/);
    const partial = spawnSync(process.execPath, [gate, fixture, broken, critical], {
      encoding: 'utf8',
    });
    assert.equal(partial.status, 2);
    assert.match(partial.stderr, /web\.json/);
    assert.match(partial.stderr, /FIXTURE-HIGH/);
    assert.match(partial.stderr, /FIXTURE-CRITICAL/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
