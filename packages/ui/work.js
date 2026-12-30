// One button for everything that takes time: a download, a picture, an answer, joining the pool
// (tried out on /ui). It keeps its label and place and fills from the left. Beside it, in this
// order: the number, Stop, a few words. Copied into each app at build, next to text.js.
//
//   const go = workButton({ t, label: 'Make larger' });         // no onRun: a form's submit button
//   go.set({ state: 'running', percent: 42 });                // progress known: a percent
//   const answer = await go.run(8, (signal) => fetch(url, { signal }));  // not known: seconds
//
// Update it in place with set(): never redraw it while it runs, or Stop is replaced under the pointer.
// s: { state: 'idle' | 'off' | 'running' | 'stopping' | 'stopped' | 'failed' | 'done',
//      percent, or seconds and usual; note: words beside it; fixed: true when it can't be stopped }

export class Stopped extends Error { constructor() { super('stopped'); this.name = 'Stopped'; } }

export function workButton({ t, label, name, onRun, onStop }, s = { state: 'idle' }) {
  const root = document.createElement('span'), go = document.createElement('button');
  const number = document.createElement('span'), stop = document.createElement('button'), note = document.createElement('span');
  root.className = 'work-button';
  go.type = onRun ? 'button' : 'submit';
  go.textContent = label;
  number.className = 'number';
  stop.type = 'button'; stop.className = 'link'; stop.textContent = t('work-stop');
  stop.setAttribute('aria-label', `${t('work-stop')}: ${name ?? label}`);
  note.className = 'note'; note.setAttribute('role', 'status');
  if (name) go.setAttribute('aria-label', `${label}: ${name}`);
  root.append(go, number, stop, note);
  let halt = onStop;
  if (onRun) go.onclick = () => onRun();
  stop.onclick = () => halt?.();

  root.button = go;
  root.label = (text) => { if (go.textContent !== text) go.textContent = text; };
  root.set = (s) => {
    const running = s.state === 'running', busy = running || s.state === 'stopping';
    const usual = s.usual ?? 10;
    // No progress known: fill towards the usual time, slower and slower, never full before it is done.
    const fill = s.percent ?? (s.seconds != null ? 95 * (1 - Math.exp(-s.seconds / usual)) : 0);
    go.classList.toggle('progress', busy);
    if (busy) go.style.setProperty('--progress', `${fill}%`); else go.style.removeProperty('--progress');
    go.disabled = s.state === 'off' || busy;
    number.hidden = !running || (s.percent == null && s.seconds == null);
    if (running) number.textContent = s.percent != null ? t('work-percent', { percent: Math.floor(s.percent) }) : t('work-seconds', { s: Math.floor(s.seconds ?? 0) });
    const late = running && s.percent == null && s.seconds > Math.max(2 * usual, 10);
    const say = s.note ?? (late ? t('work-late') : s.state === 'stopping' ? t('work-stopping') : s.state === 'stopped' ? t('work-stopped') : '');
    if (note.textContent !== say) note.textContent = say;
    note.hidden = !say;
    stop.hidden = !running || !halt || !!s.fixed;
    return root;
  };

  // Runs work(signal), counting seconds towards `usual`. Stop aborts the signal and throws Stopped.
  root.run = async (usual, work) => {
    const control = new AbortController(), t0 = performance.now();
    const tick = () => root.set({ state: 'running', seconds: (performance.now() - t0) / 1000, usual });
    halt = () => control.abort();
    tick();
    const timer = setInterval(tick, 200);
    try {
      const stopped = new Promise((_, no) => control.signal.addEventListener('abort', () => no(new Stopped())));
      const answer = await Promise.race([work(control.signal), stopped]);
      root.set({ state: 'idle' });
      return answer;
    } catch (err) {
      root.set({ state: control.signal.aborted ? 'stopped' : 'idle' });
      throw control.signal.aborted ? new Stopped() : err;
    } finally {
      clearInterval(timer);
      halt = onStop;
    }
  };
  return root.set(s);
}
