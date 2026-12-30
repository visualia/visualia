// node apps/gateway/test/jobs-test.mjs
//
// GET /v1/jobs (the job kinds, no key) and GET /v1/pool/status (the caller's
// school pool, any course key): the real routes from src/index.js, run in Node
// with a stand-in for `cloudflare:workers`, a fake D1 and a fake pool. Needs no
// network and no wrangler.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { jobs } from '../../../packages/models/jobs.js';

const STUB = `export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export const waitUntil = () => {};`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: `data:text/javascript,${encodeURIComponent(STUB)}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const { default: gateway } = await import('../src/index.js');

const STATUS = { online: 1, busy: 0, computers: [{ tag: 'a1b2c3d4', kind: 'node', models: ['qwen3.5-9b'], busy: false, job: null }], running: [], queued: 0, not_served: [] };
const asked = [];
const env = (pool) => ({
  KEY_LIMIT: { limit: async () => ({ success: true }) },
  DB: { prepare: () => ({ bind: (hash) => ({ first: async () => (hash ? { person_id: 'p1', school_id: 'eka', role: 'student' } : null) }) }) },
  POOL: { status: async (school) => { asked.push(school); return pool(school); } },
});
const get = (path, e, key) => gateway.fetch(new Request(`https://gw.visualia.space${path}`, key ? { headers: { authorization: `Bearer ${key}` } } : {}), e, {});

// ---- the registry, no key ----
const res = await get('/v1/jobs', env(() => STATUS));
assert.equal(res.status, 200);
assert.equal(res.headers.get('access-control-allow-origin'), '*');
const body = await res.json();
assert.equal(body.jobs.length, jobs().length);
assert.deepEqual(body.jobs.map((j) => j.id), jobs().map((j) => j.id));
assert.equal(typeof body.updated, 'string');
assert.equal((await get('/v1/jobs', env(() => STATUS), 'KMRT-WABE')).status, 200);

// ---- the pool's status: a course key, the caller's own school ----
assert.equal((await get('/v1/pool/status', env(() => STATUS))).status, 401);
const ok = await get('/v1/pool/status', env(() => STATUS), 'KMRT-WABE');
assert.equal(ok.status, 200);
assert.deepEqual(await ok.json(), STATUS);
assert.deepEqual(asked, ['eka']);
const down = await get('/v1/pool/status', env(() => { throw new Error('no such method'); }), 'KMRT-WABE');
assert.equal(down.status, 502);
assert.equal((await down.json()).error, 'pool status unavailable');

console.log('gateway: GET /v1/jobs and GET /v1/pool/status: ok');
