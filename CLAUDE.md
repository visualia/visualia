# visualia

The Visualia platform: a shared canvas and studio for learning and making with
AI, run per school. EKA's course (ekai) is the first school. Start with
`HANDOFF.md` (current state), then `plans/README.md`.

# Docs contract

- `plans/` = one file per initiative, flat. Frontmatter `status: idea | next |
  building | shipped | dropped | standing` is the only lifecycle; a file never
  moves, only its status changes. `plans/README.md` is the board.
- `worklog/YYYY-MM.md` = the only journal: append-only, newest entries at the
  bottom of the current month's file.
- `schools/<slug>/docs/` = a school's course material (EKA: `schools/eka/docs/`,
  start with `PLAN.md`). Course decisions live there, platform decisions in
  `plans/`.
- `research/` = general material, not tied to one school: reading lists,
  references, notes on other people's work (start with `reading.md`). It lives in
  the private `visualia/research` repo since 2026-11-22, with the studies in
  `evals/` (all but `multi-file`), the early image engines and `m1-worker`.
- This file = runbook. Keep it short; put detail in plans.

# Three repos (plans/repo-split.md)

- `~/personal/visualia` (this one, public): gateway, studio, mcp, probe, packages,
  D1 migrations, skills, schools, plans.
- `~/personal/visualia-pool` (`visualia/pool`, public): the app and CLI, the pool
  Worker, `protocol/frames.md`. School IT audits it. It keeps no data: sign-in goes
  to the gateway (`ForPool`), and the gateway gets the pool's model list from
  `ForGateway.models()`. A change to a frame changes `protocol/frames.md` in the same
  commit.
- `~/personal/visualia-research` (`visualia/research`, private).
- Talk material is in `~/personal/talks` (`kristjanjansen/talks`, private).
- `npm run setup` links `apps/pool`, `apps/pool-app`, `apps/m1-worker`, `research`
  and the moved `evals/*` back here (git-ignored), so old paths still open.
  `npm run dev` runs gateway, studio and pool locally (`RUN.md`).

## positron or visualia: where a thing lives

Decided 2026-11-14 (*"should it live in positron or visualia. i am lost"*). The test is what comes out, and when:
**if a model makes the final pixels, clip, sound file or mesh, it is visualia; if a device makes the pixels or sound live
from a description, it is positron.** A model may feed positron, but what positron receives is data (a shader, an emitter
description, parameters, a seed), never finished media. positron's music analysis (tempo, key, slow envelope) is
positron's and visualia imports it. Examples: distributed visual synthesis, rule-built geometry and VFX in the headset are
positron (`plans/plan-visual-worlds.md`); text or image to 3D (TRELLIS, TripoSR; Hunyuan3D excludes the EU), sound to
prompt to picture or video, Stable Audio loops on the pool are visualia (`research/music-to-prompt.md`,
`research/local-multimodal.md`). The other repository is `~/personal/positron`.

# Conventions

- Vanilla JS, one HTML file per page, no framework unless a plan says why.
- Every page uses `packages/style/visualia.css` (see `plans/style.md`).
- UI text in English only; no Estonian translation (decided 2026-10-23).
- Load the `visualia-writing` skill before writing any text people read (UI
  copy, status lines, errors, notes for students, teachers or IT).
- Cloudflare Workers, Durable Objects, D1, R2. One gateway for every model call.
- Dependencies pinned exactly (`.npmrc` has `save-exact`). Upgrades are a
  deliberate commit, never a side effect, and never during a school's sessions.
- A school's deploy is pinned to a tag (`<school>-<n>`).
- **esbuild is overridden to 0.28.1** (`package.json` `overrides`). Wrangler
  4.149+ asks for 0.28.2, whose macOS binary is killed on this machine
  (exit 137 at install, checked 2026-10-21); 0.28.1 runs. Re-test before
  removing the override: `node_modules/esbuild/bin/esbuild --version` after a
  clean install. Other local projects used `npm:esbuild-wasm@latest` instead;
  that works too but is slower and unpinned.
- **workerd is overridden to 1.20260701.1** (the version `../trip` runs):
  newer builds (1.20261006+, 1.20261019) are killed here (exit 137), which
  breaks every local wrangler command (`d1 --local`, `r2 --local`, `dev`).
  It supports compatibility dates up to 2026-07-08, so local dev needs
  `--compatibility-date 2026-07-08`. Deploys are unaffected (they don't run
  workerd). Re-test as for esbuild: `node_modules/workerd/bin/workerd --version`.
- Student work and secrets never go in git.

# Pushing

Origin is `https://github.com/visualia/visualia.git`, in the `visualia` org
owned by the personal GitHub account (`kristjanjansen`). The work account
(`Kristjan-Jansen_enefit`) is usually active and gets a 404 here. Switch,
push, switch back:

```sh
gh auth switch -u kristjanjansen
git push origin main     # and the same in visualia-pool, visualia-research
gh auth switch -u Kristjan-Jansen_enefit
```
