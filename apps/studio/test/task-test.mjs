// Task's kinds and receipt (src/task.js), and the words task.html needs for
// them: every kind and every model on the page has a name in text.json.
//   node apps/studio/test/task-test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tasks, routeOf, receipt, lastId } from '../src/task.js';

const text = JSON.parse(readFileSync(new URL('../public/text.json', import.meta.url), 'utf8'));
const short = (model) => String(model).split('/').pop();

// 1. The kinds: from the registry, served first, without pages and decisions.
const list = tasks();
const ids = list.map((k) => k.id);
assert.ok(!ids.includes('page') && !ids.includes('decide'), 'pages and decisions are elsewhere');
for (const id of ['chat', 'picture', 'upscale', 'cutout', 'depth']) assert.ok(ids.includes(id), `${id} is on the page`);
const firstPlanned = list.findIndex((k) => k.status === 'planned');
assert.ok(list.slice(firstPlanned).every((k) => k.status === 'planned'), 'served kinds come first');
for (const k of list) {
  assert.ok(text[`task-kind-${k.id}`], `a name for the kind ${k.id}`);
  if (k.models.length) assert.equal(k.models[0].default ?? false, k.models.some((m) => m.default), `${k.id}: the default first`);
  for (const m of k.models) assert.ok(text[`task-model-${short(m.model)}`], `a name for ${m.model}`);
  for (const i of k.inputs.filter((i) => k.status === 'served' && !i.optional && ['messages', 'text'].includes(i.type))) assert.ok(text[`task-in-${i.name}`], `a label for ${k.id}'s ${i.name}`);
  for (const m of k.models) assert.ok(m.where === 'pool' || text[`runs-${m.where}`], `a word for ${m.where}`);
}

// 2. Routes: only served kinds that are forms here.
assert.equal(routeOf('chat'), '/v1/chat/completions');
assert.equal(routeOf('picture'), '/v1/images');
assert.equal(routeOf('depth'), '/v1/depth');
assert.equal(routeOf('page'), null);
assert.equal(routeOf('decide'), null);
assert.equal(routeOf('mesh'), null);
assert.equal(routeOf('receipt'), null);
assert.equal(routeOf('nothing'), null);

// 3. Receipt: the caller's rows after an id, bound in that order.
const calls = [];
const db = {
  prepare: (sql) => ({
    bind: (...args) => {
      calls.push({ sql, args });
      return { all: async () => ({ results: [{ id: 8 }, { id: 9 }] }), first: async () => ({ id: 9 }) };
    },
  }),
};
const who = { person: 'eka-001', school: 'eka', role: 'student' };
assert.deepEqual((await receipt(db, who, '7')).map((r) => r.id), [8, 9]);
assert.deepEqual(calls[0].args, ['eka', 'eka-001', 7]);
assert.match(calls[0].sql, /person_id = \? AND id > \?/);
await receipt(db, who, 'nonsense');
assert.equal(calls[1].args[2], 0, 'a bad id reads from the start');
assert.equal(await lastId(db, who), 9);

console.log(`task: ${list.length} kinds (${list.filter((k) => k.status === 'served').length} served), names, routes and receipt ok`);
