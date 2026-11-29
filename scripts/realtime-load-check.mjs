// Opens thousands of staff sockets against a running API and checks that each one connects, hears
// a signal published for its shop, and stays up through a heartbeat sweep. It seeds its own shops,
// people and sessions, and removes them at the end. The API must list this machine as a trusted
// proxy (API_TRUSTED_PROXIES, as in .env.example), because every socket claims its own address
// through X-Forwarded-For so the per-address upgrade limit does not stop the run.
//
//   pnpm load:realtime -- --sockets 5000 --hold 30
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import { readFileSync, readlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const requireCore = createRequire(`${root}packages/core/package.json`);
const { WebSocket } = requireCore('ws');
const { Redis } = requireCore('ioredis');
const pg = requireCore('pg');

const arguments_ = new Map();
for (let index = 2; index < process.argv.length; index += 2)
  arguments_.set(process.argv[index].replace(/^--/, ''), process.argv[index + 1]);
const option = (name, fallback) => Number(arguments_.get(name) ?? fallback);
const total = option('sockets', 5000);
const holdSeconds = option('hold', 30);
// The gateway allows 20 sockets per person and 500 per shop in one API process.
const perPerson = 20;
const perShop = 400;
const apiUrl = (process.env.API_URL ?? 'http://127.0.0.1:4000').replace('http', 'ws');
const origin = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
const databaseUrl = process.env.DATABASE_ADMIN_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl || !redisUrl) throw new Error('DATABASE_ADMIN_URL and REDIS_URL are required');

const shopCount = Math.ceil(total / perShop);
const peoplePerShop = Math.ceil(total / shopCount / perPerson);
const db = new pg.Client({ connectionString: databaseUrl });
const redis = new Redis(redisUrl);
const created = { stores: [], users: [], sessions: [] };
const sockets = [];

// The API process, found by its working directory, so the memory it uses with all sockets open can
// be printed. Pass --api-pid when it runs somewhere else.
function apiProcessId() {
  const given = arguments_.get('api-pid');
  if (given) return Number(given);
  try {
    const found = execSync('pgrep -f "dist/main.js"').toString().trim().split('\n');
    return Number(
      found.find(
        (pid) =>
          readFileSync(`/proc/${pid}/comm`, 'utf8').trim() === 'node' &&
          readlinkSync(`/proc/${pid}/cwd`).endsWith('/apps/api'),
      ),
    );
  } catch {
    return undefined;
  }
}
function residentMegabytes(pid) {
  if (!pid) return undefined;
  try {
    const match = readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+) kB/);
    return match ? Math.round(Number(match[1]) / 1024) : undefined;
  } catch {
    return undefined;
  }
}
const percentile = (sorted, share) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];

async function seed() {
  const people = [];
  for (let shop = 0; shop < shopCount; shop++) {
    const storeId = randomUUID();
    created.stores.push(storeId);
    await db.query('insert into stores(id, name) values ($1, $2)', [
      storeId,
      `Load check shop ${shop}`,
    ]);
    for (let person = 0; person < peoplePerShop; person++) {
      const userId = randomUUID();
      const token = randomBytes(32).toString('base64url');
      const sessionId = randomUUID();
      created.users.push(userId);
      created.sessions.push(sessionId);
      await db.query('insert into users(id, name, email) values ($1, $2, $3)', [
        userId,
        'Load check',
        `${userId}@example.test`,
      ]);
      await db.query(
        "insert into memberships(id, store_id, user_id, built_in_role, status) values (gen_random_uuid(), $1, $2, 'support_agent', 'active')",
        [storeId, userId],
      );
      await db.query(
        "insert into sessions(id, token_hash, user_id, active_store_id, expires_at) values ($1, $2, $3, $4, now() + interval '1 hour')",
        [sessionId, createHash('sha256').update(token).digest(), userId, storeId],
      );
      people.push({ storeId, token });
    }
  }
  return people;
}

async function cleanup() {
  for (const socket of sockets) socket.terminate();
  await db.query('delete from sessions where id = any($1::uuid[])', [created.sessions]);
  await db.query('delete from memberships where store_id = any($1::uuid[])', [created.stores]);
  await db.query('delete from stores where id = any($1::uuid[])', [created.stores]);
  await db.query('delete from users where id = any($1::uuid[])', [created.users]);
}

// Opens `count` sockets for one person, resolving with each socket once the server said ready.
function openSockets(person, count, state) {
  return Array.from({ length: count }, () => {
    const address = `10.${(state.next >> 16) & 255}.${(state.next >> 8) & 255}.${state.next++ & 255}`;
    return new Promise((resolve) => {
      const socket = new WebSocket(`${apiUrl}/realtime`, {
        headers: { cookie: `dakly_session=${person.token}`, origin, 'x-forwarded-for': address },
      });
      const record = {
        socket,
        storeId: person.storeId,
        signalAt: undefined,
        heartbeats: 0,
        closedWith: undefined,
      };
      socket.on('message', (data) => {
        const frame = JSON.parse(data.toString());
        if (frame.type === 'ready') resolve(record);
        else if (frame.type === 'inbox') record.signalAt = performance.now();
        else if (frame.type === 'heartbeat') record.heartbeats += 1;
      });
      socket.on('unexpected-response', (_request, response) => {
        state.refused.set(response.statusCode, (state.refused.get(response.statusCode) ?? 0) + 1);
        resolve(undefined);
      });
      socket.on('error', () => resolve(undefined));
      socket.on('close', (code) => (record.closedWith = code));
      socket.on('open', () => socket.send(JSON.stringify({ type: 'resume' })));
      sockets.push(socket);
    });
  });
}

async function main() {
  await db.connect();
  const pid = apiProcessId();
  const before = residentMegabytes(pid);
  console.log(`Seeding ${shopCount} shops with ${peoplePerShop} people each for ${total} sockets`);
  const people = await seed();
  const state = { next: 1, refused: new Map() };
  const started = performance.now();
  const ready = [];
  const queue = people
    .flatMap((person) => Array.from({ length: perPerson }, () => person))
    .slice(0, total);
  const workers = Array.from({ length: 200 }, async () => {
    for (let person = queue.shift(); person; person = queue.shift()) {
      const [record] = await Promise.all(openSockets(person, 1, state));
      if (record) ready.push(record);
    }
  });
  await Promise.all(workers);
  const connectSeconds = ((performance.now() - started) / 1000).toFixed(1);
  const afterConnect = residentMegabytes(pid);
  console.log(
    `${ready.length} of ${total} sockets ready in ${connectSeconds} s; refused: ${JSON.stringify([...state.refused])}`,
  );

  // One signal per shop, as the worker sends when a message arrives.
  const sentAt = performance.now();
  await Promise.all(
    created.stores.map((storeId) => redis.publish(`inbox:${storeId}`, randomUUID())),
  );
  await sleep(3000);
  const latencies = ready
    .filter((record) => record.signalAt)
    .map((record) => record.signalAt - sentAt)
    .sort((a, b) => a - b);
  console.log(
    `signal reached ${latencies.length} of ${ready.length} sockets; p50 ${Math.round(percentile(latencies, 0.5))} ms, p95 ${Math.round(percentile(latencies, 0.95))} ms, max ${Math.round(latencies.at(-1) ?? 0)} ms`,
  );

  console.log(`Holding for ${holdSeconds} s to cover a heartbeat sweep`);
  await sleep(holdSeconds * 1000);
  const dropped = ready.filter((record) => record.closedWith !== undefined).length;
  const withHeartbeat = ready.filter((record) => record.heartbeats > 0).length;
  const after = residentMegabytes(pid);
  console.log(`dropped ${dropped}; ${withHeartbeat} sockets got a heartbeat`);
  if (before !== undefined && afterConnect !== undefined)
    console.log(
      `API memory: ${before} MB before, ${afterConnect} MB with ${ready.length} sockets (${(((afterConnect - before) * 1024) / Math.max(1, ready.length)).toFixed(1)} KB each), ${after} MB after the hold`,
    );

  const failures = [];
  if (ready.length < total) failures.push(`only ${ready.length} of ${total} sockets opened`);
  if (latencies.length < ready.length) failures.push('a signal did not reach every socket');
  if (latencies.length && percentile(latencies, 0.99) > 2000)
    failures.push('signal p99 is over 2 seconds');
  if (dropped) failures.push(`${dropped} sockets were dropped`);
  if (holdSeconds >= 30 && withHeartbeat < ready.length)
    failures.push('some sockets got no heartbeat');
  if (failures.length) throw new Error(`Load check failed: ${failures.join('; ')}`);
  console.log('Load check passed');
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await cleanup().catch((error) => console.error(`Cleanup failed: ${error.message}`));
  redis.disconnect();
  await db.end().catch(() => undefined);
}
