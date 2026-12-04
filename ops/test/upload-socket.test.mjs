import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const composeFile = fileURLToPath(new URL('../../deploy/compose.yml', import.meta.url));

test('mounts the configured ClamAV socket read-only in the API and worker', (context) => {
  const project = mkdtempSync(join(tmpdir(), 'dakly-compose-'));
  context.after(() => rmSync(project, { recursive: true, force: true }));
  const config = join(project, 'compose.yml');
  copyFileSync(composeFile, config);
  writeFileSync(join(project, '.env'), '');
  const directory = '/fixture/clamscan';
  const socket = '/run/dakly-clamd/fixture.ctl';
  const rendered = execFileSync(
    'docker',
    ['compose', '-f', config, 'config', '--no-env-resolution', '--format', 'json'],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        DAKLY_REGISTRY: 'registry.test',
        DAKLY_TAG: 'fixture',
        DAKLY_CLAMD_SOCKET_DIR: directory,
        CLAMD_SOCKET_PATH: socket,
      },
    },
  );
  const { services } = JSON.parse(rendered);
  for (const name of ['api', 'worker']) {
    const service = services[name];
    assert.equal(service.environment?.CLAMD_SOCKET_PATH, socket, name);
    const mount = service.volumes?.find(({ target }) => target === '/run/dakly-clamd');
    assert.ok(mount, name);
    assert.equal(mount.type, 'bind', name);
    assert.equal(mount.source, directory, name);
    assert.equal(mount.read_only, true, name);
  }
});
