// Overview (plans/surfaces.md, step 2): the pool now, and the usage rows the
// gateway wrote, summed by where the work ran, by model and by kind. It
// replaces the usage page. No Cloudflare imports, so node tests read it too
// (apps/studio/test/overview-test.mjs).
//
//   overview(db, who, period)  totals for the school and for the person, the
//                              person's latest jobs, and per-person totals
//                              when `who` is a teacher. Never prompt text:
//                              the usage table has none.
//   csv(db, who)               the usage rows the caller may see: a teacher
//                              the school's, anyone else their own.
//
// `who` = { person, school, role }.

import { jobs } from '../../../packages/models/jobs.js';

// Every column of the usage table (apps/gateway/migrations 0001, 0002, 0003,
// 0004, 0005, 0008, 0010), in the export's order. The test checks it against
// the migrations, so the page's "What is stored" cannot drift from the table.
export const COLUMNS = [
  'id', 'ts', 'school_id', 'person_id', 'project_id', 'model', 'served_by', 'served_kind',
  'tokens_in', 'tokens_cache_read', 'tokens_cache_write', 'tokens_out', 'tokens_reasoning', 'neurons',
  'latency_ms', 'first_token_ms', 'streamed', 'cost_usd', 'ok', 'error',
  'energy_j', 'energy_net_j', 'sys_energy_j', 'energy_source',
];

export const PERIODS = { today: "date('now')", week: "date('now', '-6 days')", course: null };

// Paid services report no energy, so a paid job is estimated, as a range per
// job from published figures (evals/estonian-visuals/costs.mjs uses the same
// sources for the talk's cost slide). Wh per job, [low, high]:
//   text: Google 2025, "Measuring the environmental impact of delivering AI at
//         Google scale", median Gemini Apps text prompt 0.24 Wh; OpenAI
//         (S. Altman, "The Gentle Singularity", June 2025), average ChatGPT
//         query 0.34 Wh. Long answers such as whole pages use more.
//   picture: low 0.53 Wh, our own measurement of a small model (ChilloutMix,
//         512 px, 1,900 J on the M1, HANDOFF.md, models.json); high 2.907 Wh,
//         Luccioni, Jernite, Strubell 2024, "Power Hungry Processing", image
//         generation averaged over the models of 2023.
// Pool jobs are never estimated: measured, or counted as not measured.
export const ESTIMATE = { text: [0.24, 0.34], picture: [0.53, 2.907] };
const ESTIMATED_AS = { chat: 'text', page: 'text', decide: 'text', picture: 'picture', upscale: 'picture' };

// The job kinds a model serves, from the registry (packages/models/models.json).
// Usage rows keep the full model id ('@cf/black-forest-labs/flux-2-klein-4b');
// the registry names some by their short name ('flux-2-klein-4b').
const BY_MODEL = new Map();
const BY_SHORT = new Map();
for (const j of jobs()) {
  for (const m of j.models) {
    for (const [map, key] of [[BY_MODEL, m.model], [BY_SHORT, m.model.split('/').pop()]]) {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(j.id);
    }
  }
}

// The kind of a usage row: the registry's kind for its model. A model that
// serves chat and pages is a page when the row belongs to a project (the
// studio's agent names the project), else chat. Two kinds left over (FLUX.2
// klein draws and redraws for upscaling, and the row does not say which)
// come back as 'picture upscale': both, shown as "Picture or upscale".
export function kindOf(model, inProject = false) {
  // Both lookups: the registry has klein 4B as 'flux-2-klein-4b' (picture) and in full (upscale).
  const kinds = new Set([...(BY_MODEL.get(model) ?? []), ...(BY_SHORT.get(String(model).split('/').pop()) ?? [])]);
  if (kinds.has('chat') && kinds.has('page')) kinds.delete(inProject ? 'chat' : 'page');
  if (!kinds.size) return 'other';
  return [...kinds].sort().join(' ');
}

// Where a row ran: in the pool (a computer or a browser tab lent to the pool)
// or a paid service. The gateway names pool models `pool/<name>`.
export const whereOf = (model) => (String(model).startsWith('pool/') ? 'pool' : 'paid');

function estimateFor(kind) {
  const as = kind.split(' ').map((k) => ESTIMATED_AS[k]);
  if (as.some((a) => !a)) return null;
  // Both kinds: the wider range of the two.
  return [Math.min(...as.map((a) => ESTIMATE[a][0])), Math.max(...as.map((a) => ESTIMATE[a][1]))];
}

// Sums for one set of grouped rows: { model, in_project, jobs, failed, cost,
// unpriced, energy_j, energy_net_j, measured }.
export function summarise(groups) {
  const empty = () => ({
    jobs: 0, failed: 0, cost: 0, unpriced: 0, pool: 0, paid: 0,
    measured: 0, energy_j: 0, energy_net_j: 0, unmeasured: 0,
    estimated: 0, low: 0, high: 0, unestimated: 0,
  });
  const total = empty();
  const models = new Map();
  const kinds = new Map();
  for (const g of groups) {
    const kind = kindOf(g.model, !!g.in_project);
    const where = whereOf(g.model);
    const done = g.jobs - g.failed; // jobs that finished; failed ones are counted apart
    const range = where === 'paid' ? estimateFor(kind) : null;
    const add = (s) => {
      s.jobs += done;
      s.failed += g.failed;
      s.cost += g.cost ?? 0;
      s.unpriced += where === 'paid' ? g.unpriced : 0;
      s[where] += done;
      s.measured += g.measured;
      s.energy_j += g.energy_j ?? 0;
      s.energy_net_j += g.energy_net_j ?? 0;
      if (where === 'pool') s.unmeasured += Math.max(0, done - g.measured);
      else if (range) { s.estimated += done; s.low += done * range[0]; s.high += done * range[1]; }
      else s.unestimated += done;
    };
    add(total);
    if (!models.has(g.model)) models.set(g.model, { model: g.model, where, kinds: new Set(), ...empty() });
    const m = models.get(g.model);
    m.kinds.add(kind);
    add(m);
    if (!kinds.has(kind)) kinds.set(kind, { kind, ...empty() });
    add(kinds.get(kind));
  }
  const order = (a, b) => b.jobs - a.jobs || b.failed - a.failed;
  return {
    ...total,
    models: [...models.values()].map((m) => ({ ...m, kinds: [...m.kinds] })).sort(order),
    kinds: [...kinds.values()].sort(order),
  };
}

const GROUP = `SELECT model, project_id IS NOT NULL AS in_project, count(*) AS jobs, sum(ok = 0) AS failed,
  sum(cost_usd) AS cost, sum(cost_usd IS NULL AND ok = 1) AS unpriced,
  sum(energy_j) AS energy_j, sum(energy_net_j) AS energy_net_j, sum(energy_j IS NOT NULL AND ok = 1) AS measured`;

export async function overview(db, who, period) {
  if (!(period in PERIODS)) period = 'today';
  const since = PERIODS[period] ? `AND ts >= ${PERIODS[period]}` : '';
  const teacher = who.role === 'teacher';
  const statements = [
    db.prepare(`${GROUP} FROM usage WHERE school_id = ? ${since} GROUP BY model, in_project`).bind(who.school),
    db.prepare(`${GROUP} FROM usage WHERE school_id = ? AND person_id = ? ${since} GROUP BY model, in_project`).bind(who.school, who.person),
    db.prepare(`SELECT ts, model, project_id IS NOT NULL AS in_project, served_kind, latency_ms, cost_usd, ok, energy_j, energy_net_j
      FROM usage WHERE school_id = ? AND person_id = ? ORDER BY id DESC LIMIT 20`).bind(who.school, who.person),
  ];
  if (teacher) {
    statements.push(
      db.prepare(`${GROUP}, person_id FROM usage WHERE school_id = ? ${since} GROUP BY person_id, model, in_project`).bind(who.school),
      db.prepare('SELECT id, role FROM people WHERE school_id = ? ORDER BY id').bind(who.school),
    );
  }
  const [school, mine, recent, byPerson, people] = await db.batch(statements);
  const out = {
    me: { person: who.person, role: who.role },
    period,
    school: summarise(school.results),
    mine: summarise(mine.results),
    recent: recent.results.map((r) => ({ ...r, kind: kindOf(r.model, !!r.in_project), where: whereOf(r.model) })),
  };
  if (teacher) {
    const rows = new Map(people.results.map((p) => [p.id, []]));
    for (const r of byPerson.results) {
      if (!rows.has(r.person_id)) rows.set(r.person_id, []);
      rows.get(r.person_id).push(r);
    }
    const role = new Map(people.results.map((p) => [p.id, p.role]));
    out.people = [...rows].map(([person, groups]) => {
      const s = summarise(groups);
      delete s.models;
      delete s.kinds;
      return { person, role: role.get(person) ?? 'student', ...s };
    }).sort((a, b) => b.jobs - a.jobs || a.person.localeCompare(b.person));
  }
  return out;
}

export async function csv(db, who) {
  const teacher = who.role === 'teacher';
  const { results } = await (teacher
    ? db.prepare(`SELECT ${COLUMNS.join(', ')} FROM usage WHERE school_id = ? ORDER BY id`).bind(who.school)
    : db.prepare(`SELECT ${COLUMNS.join(', ')} FROM usage WHERE school_id = ? AND person_id = ? ORDER BY id`).bind(who.school, who.person)
  ).all();
  const cell = (v, c) => {
    if (v == null) return '';
    let s = String(v);
    // The one free-text column: never a formula in a spreadsheet. (Model ids start with '@'.)
    if (c === 'error' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  return [COLUMNS.join(','), ...results.map((r) => COLUMNS.map((c) => cell(r[c], c)).join(','))].join('\r\n') + '\r\n';
}
