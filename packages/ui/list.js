// The model list, one for every place (tried out on /ui): a table that folds by the width of its own
// box, not of the window. The page gives the rows with their words; this only draws them.
//
//   modelList(rows, { columns, work, state, pick, picked, name, onPick, action, short, label })
//
// rows     { id, name, line, more, work, facts: { <column>: text }, unknown: [<column>], state, why, off }
//          name: the model. line: why this one. more: a second quiet line. work: what it does (rows of
//          the same work stand together). state: can it be used now. why: under it. off: it can't be used.
// columns  [{ key, head, named }] the facts between the model and the state; named: when folded, the
//          heading goes before the value ("Download 7.6 GB")
// work, state, model   headings; without `work` there is no such column
// pick     'one' | 'several' | none; picked(row) -> boolean; onPick(row, on)
// action(row) -> an element (a workButton, a link) or null
// short    names and states only
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function modelList(rows, { columns = [], model, work, state, pick, picked = () => false, name = 'model', onPick, action, short, label }) {
  const box = el('div', 'list-box');
  const table = el('table', `list${short ? ' short' : ''}${pick ? ' picks' : ''}`);
  if (label) table.setAttribute('aria-label', label);
  const head = table.createTHead().insertRow();
  const th = (cls, text) => { const c = el('th', cls, text); c.scope = 'col'; head.append(c); };
  if (work) th('work', work);
  if (pick) head.append(el('td', 'pick'));
  th('model', model);
  for (const c of columns) th(`fact ${c.key}`, c.head);
  if (state) th('state', state);
  if (action) head.append(el('td', 'action'));

  let last = null, body = null;
  for (const r of rows) {
    if (!body || r.work !== last) body = table.createTBody();
    const tr = body.insertRow();
    tr.dataset.id = r.id;
    if (r.off) tr.className = 'off';
    if (work) { const c = el('th', 'work', r.work !== last ? r.work : ''); if (r.work !== last) c.scope = 'rowgroup'; tr.append(c); }
    last = r.work;
    const id = `${name}-${r.id}`.replace(/[^\w-]/g, '-');
    if (pick) {
      const input = Object.assign(document.createElement('input'), { type: pick === 'one' ? 'radio' : 'checkbox', name, value: r.id, id, disabled: !!r.off, checked: !!picked(r) });
      input.onchange = () => onPick?.(r, input.checked);
      const c = el('td', 'pick'); c.append(input); tr.append(c);
      tr.onclick = (e) => { if (!input.disabled && !e.target.closest('input, label, button, a')) input.click(); };
    }
    const cell = el('td', 'model');
    const title = el(pick ? 'label' : 'span', 'name', r.name);
    if (pick) title.htmlFor = id;
    cell.append(title);
    if (!short) for (const text of [r.line, r.more]) if (text) cell.append(el('span', 'line', text));
    tr.append(cell);
    for (const c of columns) {
      const text = r.facts?.[c.key] ?? '';
      const d = el('td', `fact ${c.key}${text ? '' : ' empty'}${r.unknown?.includes(c.key) ? ' unknown' : ''}`, text);
      if (c.named) d.dataset.head = c.head;
      tr.append(d);
    }
    if (state) { const c = el('td', 'state', r.state); if (r.why && !short) c.append(el('span', 'why', r.why)); tr.append(c); }
    if (action) { const c = el('td', 'action'), a = action(r); if (a) c.append(a); tr.append(c); }
  }
  box.append(table);
  return box;
}
