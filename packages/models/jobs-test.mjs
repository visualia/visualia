// node packages/models/jobs-test.mjs   (also `npm test -w apps/gateway`)
//
// Checks the job kinds in models.json against the code that serves them:
// every served kind has a route the gateway answers, every model a kind names
// exists where it says it runs (the pool's model list, the gateway's own
// lists, the local model catalog), and every measurement points at a line
// that exists. Needs no network.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WHERE, STATUS, jobs, job, modelsFor, kindsOf, registry } from './jobs.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const table = JSON.parse(read('packages/models/models.json'));
const gateway = read('apps/gateway/src/index.js');
// Where model names are written down: the gateway, and the studio's page agent and its settings.
const sources = [gateway, read('apps/gateway/wrangler.jsonc'), read('apps/studio/src/agent.js'), read('apps/studio/wrangler.jsonc')].join('\n');

// The pool's model list lives in the other repository (visualia/pool).
const poolFile = [
  process.env.POOL_MODELS,
  join(root, 'apps/pool/src/models.json'),
  join(root, '..', 'visualia-pool', 'worker', 'src', 'models.json'),
  join(homedir(), 'personal', 'visualia-pool', 'worker', 'src', 'models.json'),
].find((p) => p && existsSync(p));
const POOL = poolFile ? JSON.parse(readFileSync(poolFile, 'utf8')).models : null;
const TAB_MODELS = JSON.parse((gateway.match(/const TAB_MODELS = (\[[^\]]*\])/)?.[1] ?? '[]').replaceAll("'", '"'));
assert.ok(TAB_MODELS.length, 'TAB_MODELS found in the gateway');

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// The old shape still holds: the probe reads `models` and `updated`.
ok(Array.isArray(table.models) && table.models.length && typeof table.updated === 'string', 'models and updated are still there');
const catalog = new Set(table.models.map((m) => m.id));

// What a pool model must be to serve a kind (worker/src/models.json fields).
const FITS = {
  chat: (m) => m.work === 'chat',
  page: (m) => m.work === 'chat',
  decide: (m) => m.work === 'decide',
  picture: (m) => m.work === 'image' && m.app?.image,
  cutout: (m) => m.work === 'cutout',
  depth: (m) => m.work === 'depth',
  upscale: (m) => m.work === 'upscale',
};

// A pool model has one name on every page: the one on the pool's list, which the Join page and the app show.
if (POOL) {
  const words = JSON.parse(read('apps/studio/public/text.json'));
  for (const m of POOL) ok(words[`task-model-${m.name}`] === m.label, `${m.name}: the studio calls it "${words[`task-model-${m.name}`]}", the pool's list "${m.label}"`);
}

const ids = new Set();
for (const k of jobs()) {
  ok(/^[a-z]+$/.test(k.id) && !ids.has(k.id), `${k.id}: a unique lower-case id`);
  ids.add(k.id);
  ok(typeof k.label === 'string' && k.label.length > 0 && k.label.length <= 30, `${k.id}: a short label`);
  ok(!/[—;·]/.test(k.label), `${k.id}: no em dash, semicolon or middot in the label (visualia-writing)`);
  ok(STATUS.includes(k.status), `${k.id}: status is one of ${STATUS}`);
  for (const side of ['inputs', 'outputs']) {
    ok(Array.isArray(k[side]) && k[side].length, `${k.id}: has ${side}`);
    for (const x of k[side]) ok(typeof x.name === 'string' && typeof x.type === 'string', `${k.id}: every ${side} entry has a name and a type`);
  }
  ok(Array.isArray(k.models), `${k.id}: has a models list`);

  if (k.status === 'served') {
    ok(k.method === 'POST' && typeof k.route === 'string', `${k.id}: a served kind has a POST route`);
    ok(gateway.includes(`url.pathname === '${k.route}' && request.method === 'POST'`), `${k.id}: the gateway answers POST ${k.route}`);
    ok(modelsFor(k.id, { status: 'served' }).length > 0, `${k.id}: at least one model serves it today`);
    ok(k.models.filter((m) => m.default).length === 1, `${k.id}: exactly one default model`);
  } else {
    ok(k.route === null && k.models.length === 0, `${k.id}: a planned kind has no route and no models yet`);
  }

  for (const m of k.models) {
    const what = `${k.id}: ${m.model} (${m.where})`;
    ok(WHERE.includes(m.where), `${what}: where is one of ${WHERE}`);
    ok(m.status === undefined || STATUS.includes(m.status), `${what}: status`);
    if (m.catalog !== undefined) ok(catalog.has(m.catalog), `${what}: catalog ${m.catalog} is in models.json`);
    if (m.where === 'mine') {
      ok(catalog.has(m.model), `${what}: is in the local model catalog`);
    } else if (m.where === 'pool' || m.where === 'tab') {
      ok(m.model.startsWith('pool/'), `${what}: a pool model is named pool/<name>`);
      const name = m.model.slice('pool/'.length);
      if (TAB_MODELS.includes(m.model)) ok(k.id === 'chat', `${what}: tab models in the pool only chat`);
      else if (POOL) {
        const entry = POOL.find((p) => p.name === name);
        ok(entry, `${what}: is on the pool's model list (${poolFile})`);
        ok(FITS[k.id]?.(entry), `${what}: the pool's entry fits the kind`);
      }
    } else {
      ok(sources.includes(`'${m.model}'`) || sources.includes(`"${m.model}"`), `${what}: named in the gateway or the studio`);
    }
    if (m.measured) {
      const [file, line] = String(m.measured.source ?? '').split(':');
      ok(file && existsSync(join(root, file)), `${what}: measured cites a file that exists (${m.measured.source})`);
      if (line) ok(read(file).split('\n').length >= Number(line), `${what}: the cited line exists`);
    }
  }
}

// Every kind surfaces.md names is here.
for (const id of ['chat', 'page', 'picture', 'cutout', 'depth', 'upscale', 'mesh', 'transcribe', 'translate', 'repair', 'slice']) ok(job(id), `kind ${id} is declared`);
// Every model route in the gateway is a kind (a new route needs an entry).
for (const [, route] of gateway.matchAll(/url\.pathname === '(\/v1\/[a-z/]+)' && request\.method === 'POST'/g)) {
  ok(jobs({ status: 'served' }).some((k) => k.route === route || (k.dialects && route in k.dialects)), `POST ${route} is a served kind, or one in another dialect`);
}

// The accessor.
assert.equal(modelsFor('chat')[0].default, true);
assert.deepEqual(modelsFor('nothing'), []);
assert.ok(modelsFor('chat', { where: 'pool' }).every((m) => m.where === 'pool'));
assert.ok(modelsFor('mesh').length === 0 && job('mesh').status === 'planned');
assert.ok(kindsOf('pool/qwen3.5-9b').includes('chat'));
assert.equal(registry().jobs.length, jobs().length);
assert.equal(typeof registry().updated, 'string');

console.log(`jobs: ${jobs().length} kinds (${jobs({ status: 'served' }).length} served), ${checks} checks passed${POOL ? '' : ' (pool model list not found: pool names not checked)'}`);
