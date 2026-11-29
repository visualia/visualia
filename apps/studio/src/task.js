// Task (plans/surfaces.md, step 3): pick a task, pick a model, run it, and
// get a receipt. The kinds and their models come from the registry
// (packages/models/models.json); this file only chooses which kinds the page
// offers, forwards a run to the gateway route the registry names, and reads
// the receipt back from the usage rows the gateway wrote. No Cloudflare
// imports, so node tests read it too (apps/studio/test/task-test.mjs).
//
//   tasks()                   the kinds on the page, served first, with their models
//   routeOf(kind)             the gateway route a run of that kind goes to, or null
//   receipt(db, who, after)   the caller's usage rows newer than `after` (an id)
//   lastId(db, who)           the newest of them, so the page knows where to start
//
// `who` = { person, school, role }.

import { jobs, job } from '../../../packages/models/jobs.js';

// Pages are made in a project (the studio's agent), and decisions are asked
// by programs with typed questions: neither is a form on this page.
const ELSEWHERE = new Set(['page', 'decide']);

export function tasks() {
  return jobs()
    .filter((j) => !ELSEWHERE.has(j.id))
    .map((j) => ({
      id: j.id, status: j.status, inputs: j.inputs, outputs: j.outputs,
      // Defaults first, as modelsFor sorts them; a planned kind's models are all planned.
      models: [...j.models]
        .map((m) => ({ ...m, status: j.status === 'planned' ? 'planned' : (m.status ?? 'served') }))
        .sort((a, b) => Number(Boolean(b.default)) - Number(Boolean(a.default))),
    }))
    .sort((a, b) => Number(a.status === 'planned') - Number(b.status === 'planned'));
}

export function routeOf(kind) {
  const j = job(kind);
  if (!j || ELSEWHERE.has(j.id) || j.status !== 'served' || !j.route) return null;
  return j.route;
}

// A run can leave more than one row: a chat that the pool starts and a paid
// model finishes writes one for each part (apps/gateway poolChat).
export async function receipt(db, who, after) {
  const { results } = await db.prepare(
    `SELECT id, ts, model, served_by, served_kind, latency_ms, cost_usd, ok, error, energy_j
       FROM usage WHERE school_id = ? AND person_id = ? AND id > ? ORDER BY id`,
  ).bind(who.school, who.person, Number(after) || 0).all();
  return results;
}

export async function lastId(db, who) {
  const row = await db.prepare('SELECT max(id) AS id FROM usage WHERE school_id = ? AND person_id = ?')
    .bind(who.school, who.person).first();
  return row?.id ?? 0;
}
