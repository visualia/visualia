// The workbench: the controls, and each list in a wide and a narrow frame.
import { app, tab, tabExtras, task, cases, roles, work, words } from './ui-words.js';
import { workButton } from './work.js';
import { modelList } from './list.js';
import { stateOf, rowOf, columnsOf, t as say } from './ui-state.js';

const $ = (s) => document.querySelector(s);
const env = { memory: 16, disk: 60, graphics: 5, pool: true, here: new Set(['qwen35', 'general', 't15']), busy: null };
const look = { say: 'full', order: 'work' };
const picked = { one: new Set(['t15']), several: new Set(['x1']), run: new Set(['k1']), tight: new Set(['k1']) };

const controls = [
  ['This computer', 'memory', env, [[8, '8 GB memory'], [16, '16 GB'], [32, '32 GB']]],
  ['Free disk space', 'disk', env, [[12, '12 GB'], [60, '60 GB']]],
  ['The pool', 'pool', env, [[false, 'Empty'], [true, 'Some computers']]],
  ['How much to say', 'say', look, [['short', 'Name'], ['line', 'And a line'], ['full', 'And the reason']]],
  ['Order', 'order', look, [['work', 'By work'], ['usable', 'Usable first']]],
];
for (const [legend, key, target, options] of controls) {
  const f = document.createElement('fieldset');
  const l = document.createElement('legend'); l.textContent = legend; f.append(l);
  for (const [value, text] of options) {
    const label = document.createElement('label'), input = document.createElement('input'), span = document.createElement('span');
    Object.assign(input, { type: 'radio', name: key, checked: target[key] === value });
    input.onchange = () => { target[key] = value; env.graphics = env.memory === 8 ? 2 : env.memory === 16 ? 5 : 12; draw(); };
    span.textContent = text; label.append(input, span); f.append(label);
  }
  $('#controls').append(f);
}

let timer;
function act(action, m) {
  if (action === 'remove') env.here.delete(m.id);
  if (action === 'stop') { clearInterval(timer); env.busy = null; }
  if (action === 'get') {
    env.busy = { id: m.id, percent: 0 };
    timer = setInterval(() => {
      env.busy.percent += 4;
      if (env.busy.percent >= 100) { clearInterval(timer); env.here.add(m.id); env.busy = null; return draw(); }
      for (const b of document.querySelectorAll('#get .work-button:has(.progress)')) b.set({ state: 'running', percent: env.busy.percent }); // in place, no redraw
    }, 250);
  }
  draw();
}

const rank = (m) => { const s = stateOf(m, env); return s.off ? 2 : ['ready', 'online', 'alone', 'paid'].includes(s.id) ? 0 : 1; };
const sorted = (rows) => (look.order === 'work' ? rows : [...rows].sort((a, b) => rank(a) - rank(b)));

// One list in both frames; the frames stay, so a dragged width survives a redraw.
function put(id, rows, e, opts, frames = ['wide', 'narrow']) {
  const home = $(`#${id} .frames`);
  for (const f of frames) {
    let inner = home.querySelector(`.${f} .fold > div`);
    if (!inner) {
      const frame = document.createElement('div'), fold = document.createElement('div');
      inner = document.createElement('div');
      frame.className = `frame ${f}`; fold.className = 'fold'; fold.tabIndex = 0;
      fold.setAttribute('role', 'group'); fold.setAttribute('aria-label', `${home.previousElementSibling?.textContent ?? id}, ${f}`);
      fold.append(inner); frame.append(fold); home.append(frame);
    }
    const { columns, say: much = look.say, pick, on = act, label } = opts;
    const table = modelList(rows.map((m, i) => rowOf(m, i, e, much)), {
      ...columnsOf(columns), pick, label, name: `${id}-${f}`, short: much === 'short',
      picked: (r) => picked[id]?.has(r.id),
      onPick: (r, yes) => {
        if (pick === 'one') picked[id] = new Set([r.id]); else if (yes) picked[id].add(r.id); else picked[id].delete(r.id);
        draw(); document.getElementById(`${id}-${f}-${r.id}`)?.focus();
      },
      action: !columns.includes('action') ? undefined : (r) => {
        const s = r.is;
        if (s === 'ready') {
          const b = document.createElement('button');
          Object.assign(b, { type: 'button', className: 'link', textContent: words.actions.remove, onclick: () => on?.('remove', r.model) });
          b.setAttribute('aria-label', `${words.actions.remove}: ${r.name}`);
          return b;
        }
        if (!['get', 'wait', 'failed', 'busy'].includes(s)) return null;
        return workButton({ t: say, label: words.actions.get, name: r.name, onRun: () => on?.('get', r.model), onStop: () => on?.('stop', r.model) },
          s === 'busy' ? { state: 'running', percent: r.percent } : { state: s === 'wait' ? 'off' : 'idle' });
      },
    });
    inner.replaceChildren(table);
  }
}

function draw() {
  $('#computer').textContent = `This computer has ${env.memory} GB of memory and ${env.disk} GB of free disk space.`;
  $('#computer-tab').textContent = `This computer has ${env.graphics} GB of graphics memory. A model that is not downloaded yet downloads when you join.`;
  put('get', sorted(app), env, { columns: ['work', 'download', 'memory', 'state', 'action'], label: 'Models for the app' });
  const calm = { ...env, busy: null };
  put('one', sorted(tab), calm, { columns: ['download', 'graphics', 'state'], pick: 'one', label: 'Chat models for a tab' });
  put('several', sorted(tabExtras), calm, { columns: ['work', 'download', 'state'], pick: 'several', label: 'Extra work for a tab' });
  put('run', sorted(task), calm, { columns: ['where', 'energy', 'state'], pick: 'one', label: 'Models for a chat' });
  put('tight', sorted(task), calm, { columns: ['state'], pick: 'one', say: 'short', label: 'Models for a chat, short' }, ['narrow']);
  put('states', cases.map(([line, m], i) => ({ ...m, id: `c${i}`, line })), { memory: 16, disk: 12 }, { columns: ['download', 'memory', 'state', 'action'], on: null, say: 'full', label: 'Every state' });
}
draw();

// Live examples of the button: one with known progress, one filling towards its usual time.
function live(home, { label, takes, known, fails }) {
  let tick, start;
  const end = (s) => { clearInterval(tick); b.set(s); };
  const b = workButton({ t: say, label,
    onRun: () => {
      start = Date.now();
      tick = setInterval(() => {
        const s = (Date.now() - start) / 1000;
        if (s >= takes) return end(fails ? { state: 'failed', note: 'The computer left the pool. Try again.' } : { state: 'done', note: `Done in ${Math.round(s)} s` });
        b.set(known ? { state: 'running', percent: (100 * s) / takes } : { state: 'running', seconds: s, usual: takes * 0.7 });
      }, 100);
    },
    onStop: () => { end({ state: 'stopping', percent: 50 }); setTimeout(() => b.set({ state: 'stopped' }), 600); },
  });
  const line = document.createElement('div'); line.append(b); home.append(line);
}
const examples = [{ label: 'Get', takes: 12, known: true }, { label: 'Make larger', takes: 9 }, { label: 'Send', takes: 5, fails: true }];
for (const e of examples) live($('#live'), e);
for (const [line, button, state] of work) {
  const tr = $('#work-states').insertRow(), th = document.createElement('td');
  th.textContent = line; th.className = 'quiet'; tr.append(th);
  tr.insertCell().append(workButton({ t: say, ...button, onStop: () => {} }, state));
}

const t = document.createElement('table'); t.className = 'words';
const hr = t.createTHead().insertRow();
for (const h of ['Text', 'What it is for', 'Rule', 'Example']) { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; hr.append(th); }
const tb = t.createTBody();
for (const [name, ...rest] of roles) { const tr = tb.insertRow(); const th = document.createElement('th'); th.scope = 'row'; th.textContent = name; tr.append(th); for (const r of rest) tr.insertCell().textContent = r; }
$('#roles').append(t);
