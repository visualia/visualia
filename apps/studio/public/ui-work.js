// One button for everything that takes time: a download, a picture, an answer, joining the pool.
// The button keeps its label and its place and fills from the left. Beside it, in this order: the
// number, Stop, a few words. Update it in place with set(): never redraw it while it runs, or
// Stop is replaced under the pointer.
import { words } from './ui-words.js';
const w = words.work;

// s: { state: 'idle' | 'off' | 'running' | 'stopping' | 'stopped' | 'failed' | 'done',
//      percent (known progress) or seconds + usual (no progress known), note (words beside it) }
export function workButton({ label, name, onRun, onStop }, s = { state: 'idle' }) {
  const root = document.createElement('span');
  root.className = 'work-button';
  const go = document.createElement('button');
  const number = document.createElement('span'), note = document.createElement('span'), stop = document.createElement('button');
  go.type = stop.type = 'button';
  number.className = 'number';
  note.className = 'note'; note.setAttribute('role', 'status');
  stop.className = 'link'; stop.textContent = w.stop;
  stop.setAttribute('aria-label', name ? `${w.stop}: ${name}` : w.stop);
  go.textContent = label;
  if (name) go.setAttribute('aria-label', `${label}: ${name}`);
  root.append(go, number, ...(onStop ? [stop] : []), note);

  go.onclick = () => onRun?.();
  stop.onclick = () => onStop?.();

  root.set = (s) => {
    const busy = ['running', 'stopping'].includes(s.state);
    // no progress known: fill towards the usual time, slower and slower, never full before it is done
    const fill = s.percent ?? (s.seconds != null ? 95 * (1 - Math.exp(-s.seconds / (s.usual ?? 10))) : 0);
    go.classList.toggle('progress', busy);
    if (busy) go.style.setProperty('--progress', `${fill}%`); else go.style.removeProperty('--progress');
    go.disabled = s.state === 'off' || busy;
    const running = s.state === 'running';
    number.hidden = !running || (s.percent == null && s.seconds == null);
    if (running) number.textContent = s.percent != null ? `${Math.floor(s.percent)}%` : `${Math.floor(s.seconds)} s`;
    const late = running && s.percent == null && s.seconds > 2 * (s.usual ?? 10);
    const say = s.note ?? (late ? w.late : w[s.state]) ?? '';
    if (note.textContent !== say) note.textContent = say;
    note.hidden = !say;
    stop.hidden = !running || s.fixed;
    return root;
  };
  return root.set(s);
}
