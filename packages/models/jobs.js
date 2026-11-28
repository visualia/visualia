// The job kinds (plans/surfaces.md): models.json `jobs`, read the same way by
// the gateway (GET /v1/jobs), and later the Try and Watch pages and the MCP
// tools. The list itself is data; this file only reads it.
//
//   import { jobs, job, modelsFor, kindsOf } from '../../packages/models/jobs.js';
//   jobs()                          every kind, served and planned
//   jobs({ status: 'served' })      only the ones a route takes today
//   job('cutout')                   one kind, or null
//   modelsFor('chat', { where: 'pool' })   the models that serve a kind (default first)
//   kindsOf('pool/qwen3.5-9b')      the kinds a model serves
//   registry()                      { updated, notes, jobs }, what GET /v1/jobs sends

import table from './models.json' with { type: 'json' };

export const WHERE = ['tab', 'mine', 'pool', 'paid'];
export const STATUS = ['served', 'planned'];

export function jobs({ status } = {}) {
  return table.jobs.filter((j) => !status || j.status === status);
}

export function job(id) {
  return table.jobs.find((j) => j.id === id) ?? null;
}

// A model entry is planned when its kind is, or when it says so itself.
export function modelsFor(id, { where, status } = {}) {
  const kind = job(id);
  if (!kind) return [];
  return kind.models
    .map((m) => ({ ...m, status: kind.status === 'planned' ? 'planned' : (m.status ?? 'served') }))
    .filter((m) => (!where || m.where === where) && (!status || m.status === status))
    .sort((a, b) => Number(Boolean(b.default)) - Number(Boolean(a.default)));
}

export function kindsOf(model) {
  return table.jobs.filter((j) => j.models.some((m) => m.model === model)).map((j) => j.id);
}

export function registry() {
  return { updated: table.jobsUpdated, notes: table.jobsNotes, jobs: table.jobs };
}
