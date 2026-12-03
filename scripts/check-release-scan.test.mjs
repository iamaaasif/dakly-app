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
