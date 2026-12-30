// The workbench's rows: what state a sample model is in on the sample computer, in words.
import { words as w } from './ui-words.js';

const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
export const t = (key, v) => fill(w.work[key], v);
const size = (gb) => (gb == null ? 'Not known' : gb < 1 ? `${Math.round(gb * 1000)} MB` : `${gb} GB`);
const diskNeed = (gb) => Math.ceil(gb * 1.1 + 10); // as the app counts: room for the file, and 10 GB left over

export function stateOf(m, env) {
  let id = m.fix;
  if (!id && m.where) id = m.where === 'paid' ? 'paid' : !env.pool || !m.pool ? 'none' : m.pool === 1 ? 'alone' : 'online';
  if (!id && m.need > env.memory) id = 'memory';
  if (!id && m.vram > env.graphics) id = 'graphics';
  if (!id && env.here?.has(m.id)) id = 'ready';
  if (!id && env.busy?.id === m.id) id = 'busy';
  if (!id && m.gb && env.disk != null && diskNeed(m.gb) > env.disk) id = 'disk';
  if (!id) id = env.busy ? 'wait' : 'get';
  const need = id === 'disk' ? diskNeed(m.gb) : id === 'graphics' ? m.vram : m.need;
  const have = id === 'disk' ? env.disk : id === 'graphics' ? env.graphics : env.memory;
  return {
    id, percent: m.percent ?? env.busy?.percent, off: ['memory', 'graphics', 'disk', 'ollama', 'none'].includes(id),
    word: fill(w.states[id], { need, n: m.pool }), why: w.why[id] && fill(w.why[id], { need, have }),
  };
}

export function rowOf(m, i, env, say) {
  const s = stateOf(m, env);
  return {
    id: m.id ?? String(i), name: m.name, line: m.line, work: m.work, model: m, is: s.id, percent: s.percent, off: s.off,
    state: s.word, why: say === 'full' ? s.why : '',
    facts: { download: size(m.gb), memory: `${m.need} GB`, graphics: m.vram ? `${m.vram} GB` : '', where: w.where[m.where], energy: m.energy ?? 'Not measured' },
    unknown: [m.gb == null && 'download', !m.energy && 'energy'].filter(Boolean),
  };
}

export const columnsOf = (keys) => ({
  work: keys.includes('work') ? w.heads.work : undefined, model: w.heads.model, state: w.heads.state,
  columns: keys.filter((k) => ['download', 'memory', 'graphics', 'where', 'energy'].includes(k)).map((key) => ({ key, head: w.heads[key], named: key !== 'where' })),
});
