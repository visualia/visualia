// One model list for every place: the caller picks the columns, how much to say, and whether rows
// are picked. It is a table that folds by the width of its own box, not of the window (ui.html).
import { words as w } from './ui-words.js';
import { workButton } from './ui-work.js';

const fill = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);
export const size = (gb) => (gb == null ? 'Not known' : gb < 1 ? `${Math.round(gb * 1000)} MB` : `${gb} GB`);
export const diskNeed = (gb) => Math.ceil(gb * 1.1 + 10); // as the app counts: room for the file, and 10 GB left over

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// What state is this row in on this computer? `off`: can't be used.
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
  const percent = m.percent ?? env.busy?.percent;
  return {
    id, percent, off: ['memory', 'graphics', 'disk', 'ollama', 'none'].includes(id),
    word: fill(w.states[id], { percent, need, n: m.pool }), why: w.why[id] && fill(w.why[id], { need, have }),
  };
}

// opts: columns ['work','download','memory','graphics','where','energy','state','action'], say 'short' | 'line' | 'full',
//       pick 'one' | 'several', name (of the group of radios), picked (Set of ids), shape 'table' | 'blocks',
//       group (rows of the same work together), label, on(action, model)
export function modelList(rows, env, opts) {
  const { columns, say = 'line', pick, shape = 'table' } = opts;
  const has = (c) => columns.includes(c);
  const button = (action, m) => {
    const b = el('button', '', w.actions[action]);
    b.type = 'button';
    b.setAttribute('aria-label', `${w.actions[action]}: ${m.name}`);
    b.onclick = () => opts.on?.(action, m);
    return b;
  };
  const link = (action, m) => { const b = button(action, m); b.className = 'link'; return b; };
  const table = el('table', `list ${shape} say-${say}${pick ? ' picks' : ''}`);
  if (opts.label) table.setAttribute('aria-label', opts.label);
  const head = table.createTHead().insertRow();
  const th = (cls, text) => { const c = el('th', cls, text); c.scope = 'col'; head.append(c); };
  if (has('work')) th('work', w.heads.work);
  if (pick) head.append(el('td', 'pick'));
  th('model', w.heads.model);
  for (const c of columns) if (w.heads[c] && c !== 'work') th(c, w.heads[c]);
  if (has('action')) head.append(el('td', 'action'));

  let last = null, body = null;
  for (const m of rows) {
    const s = stateOf(m, env);
    if (!body || m.work !== last) body = table.createTBody();
    const tr = body.insertRow();
    tr.className = `state-${s.id}${s.off ? ' off' : ''}`;
    if (has('work')) { const c = el('th', 'work', m.work !== last || shape === 'blocks' ? m.work : ''); if (m.work !== last) c.scope = 'rowgroup'; tr.append(c); }
    last = m.work;
    const id = `${opts.name ?? 'list'}-${m.id ?? rows.indexOf(m)}`;
    if (pick) {
      const input = el('input');
      Object.assign(input, { type: pick === 'one' ? 'radio' : 'checkbox', name: opts.name, id, disabled: s.off, checked: !s.off && !!opts.picked?.has(m.id) });
      const c = el('td', 'pick'); c.append(input); tr.append(c);
    }
    const model = el('td', 'model');
    const name = el(pick ? 'label' : 'span', 'name', m.name);
    if (pick) name.htmlFor = id;
    model.append(name);
    if (say !== 'short' && m.line) model.append(el('span', 'line', m.line));
    tr.append(model);
    const fact = (cls, text) => { const c = el('td', `${cls} fact`, text); c.dataset.head = w.heads[cls]; tr.append(c); };
    for (const c of columns) {
      if (c === 'download') { fact(c, size(m.gb)); if (m.gb == null) tr.lastChild.classList.add('unknown'); }
      if (c === 'memory') fact(c, `${m.need} GB`);
      if (c === 'graphics') fact(c, m.vram ? `${m.vram} GB` : 'Very little');
      if (c === 'where') fact(c, w.where[m.where]);
      if (c === 'energy') { fact(c, m.energy ?? 'Not measured'); if (!m.energy) tr.lastChild.classList.add('unknown'); }
      if (c === 'state') {
        const cell = el('td', 'state', s.word);
        if (say === 'full' && s.why) cell.append(el('span', 'why', s.why));
        tr.append(cell);
      }
    }
    if (has('action')) {
      const cell = el('td', 'action');
      if (s.id === 'ready') cell.append(link('remove', m));
      if (['get', 'wait', 'failed', 'busy'].includes(s.id)) {
        const b = workButton({ label: w.actions.get, name: m.name, onRun: () => opts.on?.('get', m), onStop: () => opts.on?.('stop', m) },
          s.id === 'busy' ? { state: 'running', percent: s.percent } : { state: s.id === 'wait' ? 'off' : 'idle' });
        cell.append(b);
      }
      tr.append(cell);
    }
    if (pick) tr.onclick = (e) => { const i = tr.querySelector('input'); if (!i.disabled && !e.target.closest('input, label, button')) i.click(); };
  }
  return table;
}
