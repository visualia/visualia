// Overview's sums (src/overview.js): the column list against the migrations,
// the kind and place of a usage row, the sums, and the export.
//   node apps/studio/test/overview-test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { COLUMNS, ESTIMATE, kindOf, whereOf, summarise, csv } from '../src/overview.js';

// 1. COLUMNS is every column of the usage table, as the migrations leave it.
const dir = new URL('../../gateway/migrations/', import.meta.url);
const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
const table = sql.match(/CREATE TABLE usage \(([\s\S]*?)\n\);/)[1];
const cols = new Set(table.split('\n').map((l) => l.trim().match(/^(\w+)\s+[A-Z]/)?.[1]).filter(Boolean));
for (const m of sql.matchAll(/ALTER TABLE usage ADD COLUMN (\w+)/g)) cols.add(m[1]);
for (const m of sql.matchAll(/ALTER TABLE usage DROP COLUMN (\w+)/g)) cols.delete(m[1]);
assert.deepEqual([...COLUMNS].sort(), [...cols].sort(), 'COLUMNS matches the usage table');

// 2. Kind and place, from the registry.
assert.equal(kindOf('@cf/deepseek-ai/deepseek-v4.1-flash-1017'), 'chat');
assert.equal(kindOf('@cf/deepseek-ai/deepseek-v4.1-flash-1017', true), 'page');
assert.equal(kindOf('pool/qwen3.5-9b'), 'chat');
assert.equal(kindOf('pool/clef-flash'), 'decide');
assert.equal(kindOf('@cf/black-forest-labs/flux-2-klein-4b'), 'picture upscale');
assert.equal(kindOf('@cf/black-forest-labs/flux-2-dev'), 'picture');
assert.equal(kindOf('pool/birefnet-lite'), 'cutout');
assert.equal(kindOf('pool/depth-anything-v2-small'), 'depth');
assert.equal(kindOf('something/else'), 'other');
assert.equal(whereOf('pool/qwen3.5-9b'), 'pool');
assert.equal(whereOf('@cf/deepseek-ai/deepseek-v4.1-flash-1017'), 'paid');

// 3. Sums: failed apart, measured never mixed with estimated.
const s = summarise([
  { model: 'pool/qwen3.5-9b', in_project: 0, jobs: 4, failed: 1, cost: 0, unpriced: 0, energy_j: 3600, energy_net_j: 1800, measured: 2 },
  { model: '@cf/deepseek-ai/deepseek-v4.1-flash-1017', in_project: 1, jobs: 2, failed: 0, cost: 0.02, unpriced: 0, energy_j: null, energy_net_j: null, measured: 0 },
  { model: '@cf/black-forest-labs/flux-2-klein-4b', in_project: 0, jobs: 1, failed: 0, cost: null, unpriced: 1, energy_j: null, energy_net_j: null, measured: 0 },
  { model: 'something/else', in_project: 0, jobs: 1, failed: 0, cost: 0.5, unpriced: 0, energy_j: null, energy_net_j: null, measured: 0 },
]);
assert.equal(s.jobs, 7);
assert.equal(s.failed, 1);
assert.equal(s.pool, 3);
assert.equal(s.paid, 4);
assert.equal(s.measured, 2);
assert.equal(s.unmeasured, 1); // the third pool job: done, no energy
assert.equal(s.energy_j, 3600);
assert.equal(s.estimated, 3);
assert.equal(s.unestimated, 1);
assert.equal(s.unpriced, 1);
assert.ok(Math.abs(s.low - (2 * ESTIMATE.text[0] + ESTIMATE.picture[0])) < 1e-9); // picture or upscale: both estimated as a picture
assert.ok(Math.abs(s.high - (2 * ESTIMATE.text[1] + ESTIMATE.picture[1])) < 1e-9);
assert.ok(Math.abs(s.cost - 0.52) < 1e-9);
assert.deepEqual(s.kinds.map((k) => k.kind), ['chat', 'page', 'picture upscale', 'other']);

// 4. The export: the teacher gets the school, anyone else their own rows, quoted, no formulas.
const asked = [];
const db = {
  prepare: (q) => ({ bind: (...b) => ({ all: async () => { asked.push({ q, b }); return { results: [{ id: 1, model: 'm', error: '=cmd, "x"' }] }; } }) }),
};
const out = await csv(db, { person: 'eka-001', school: 'eka', role: 'student' });
assert.ok(asked[0].q.includes('person_id = ?') && asked[0].b.includes('eka-001'));
assert.equal(out.split('\r\n')[0], COLUMNS.join(','));
assert.ok(out.includes(`"'=cmd, ""x"""`));
await csv(db, { person: 'eka-teacher', school: 'eka', role: 'teacher' });
assert.ok(!asked[1].q.includes('person_id = ?') && asked[1].b.length === 1);

console.log('overview: columns, kinds, sums and export ok');
