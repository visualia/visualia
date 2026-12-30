// What the school's pool can do now (GET /api/overview/now), for the model lists on Task,
// Upscale and Generate: how many computers offer a model, and the word for it. Copied nowhere: studio only.
const short = (model) => String(model).split('/').pop();

// The pool's state, or null when it can't be reached.
export async function poolNow() {
  try {
    const res = await fetch('/api/overview/now', { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

// A computer is in the pool through the Pool app or through a web browser (the Join page), and not
// every model runs in both: visualia-pool worker/src/models.json (app) and worker/public/join.html (browser).
const BOTH = ['qwen3.5-9b', 'upscale-fast'], BROWSER = ['qwen3-4b', 'qwen3.5-4b', 'qwen2.5-1.5b', 'depth-anything-v2-small'];
const runsIn = (model) => (BOTH.includes(short(model)) ? 'both' : BROWSER.includes(short(model)) ? 'browser' : 'app');
export const poolWhere = (model) => t(`runs-${runsIn(model)}`);

// A pool model's state in words, whether it can't be used now, and why: how many computers offer it,
// in which way, or what someone would have to open. A pool that can't be reached says nothing about
// the model, so it stays usable.
export function poolState(pool, model) {
  if (!pool) return { state: t('state-unknown') };
  const on = pool.computers.filter((c) => c.models.some((x) => short(x) === short(model)));
  if (!on.length) return { state: t('state-none-online'), why: t(`none-${runsIn(model)}`), off: true };
  const app = on.filter((c) => c.kind === 'node').length, browser = on.length - app;
  const n = on.length;
  if (runsIn(model) !== 'both') return { state: t('state-online', { n }) };
  return { state: app && browser ? t('online-both', { n, app, browser }) : app ? t('online-app', { n }) : t('online-browser', { n }) };
}

// Runs redraw(pool) now and every 15 seconds while the page is looked at.
// The first answer is waited for, but not long: the page works without it.
export async function watchPool(redraw) {
  const look = async () => redraw(await poolNow());
  setInterval(() => { if (document.visibilityState === 'visible') look(); }, 15000);
  await Promise.race([look(), new Promise((r) => setTimeout(r, 1500))]);
}
