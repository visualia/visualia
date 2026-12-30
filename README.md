<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/logo-dark.svg">
  <img src=".github/logo.svg" alt="Visualia" width="96">
</picture>

# Visualia

A web studio for making web pages and images with AI models, alone or together. Some models are paid services. Others
run on shared computers in [Visualia Pool](https://github.com/visualia/pool).

<img src=".github/task.png" alt="One prompt run on two image models, with the results side by side" width="800">

Every run shows where it ran, how long it took, the energy where it is known, and what it cost.

## What is here

| Folder | What |
|---|---|
| `apps/studio/` | the site: page projects, chat, boards, Task |
| `apps/gateway/` | every model call goes through it: keys, routing, usage |
| `apps/mcp/` | read-only access for your own AI tool, `mcp.visualia.space` |
| `apps/probe/` | what can my computer run, `probe.visualia.space` |
| `packages/` | the style sheet, shared buttons and lists, texts, the model table |
| `schools/` | course material and settings |
| `plans/`, `worklog/` | plans ([board](plans/README.md)) and a monthly journal |

Vanilla JavaScript and HTML on Cloudflare Workers, with D1 and R2 for data. No framework.

## Run it on your computer

You need Node 22 or newer.

```sh
npm install
npm run setup     # clones visualia-pool (and visualia-research, if you have access) beside this checkout
npm run dev       # the gateway, the studio and the pool, each its own wrangler dev
```

| | Address |
|---|---|
| studio | http://127.0.0.1:8790 |
| gateway | http://127.0.0.1:8791 |
| pool | http://127.0.0.1:8788/join |

The three find each other through wrangler's dev registry (the service bindings in each `wrangler.jsonc`) and share
one local D1 and R2 in `.wrangler/state`. `npm run dev` applies the D1 migrations first. Model calls still go to
Workers AI, so they need a Cloudflare login and cost the same as deployed ones.

A course key for local use: `node add-key.mjs <person> eka` in `apps/gateway`, then run the command it prints with
`--local --persist-to ../../.wrangler/state` instead of `--remote`.

Put a computer in the local pool: build `visualia-pool-cli` in the pool checkout (its README), then
`POOL=http://127.0.0.1:8788 VISUALIA_KEY=<key> target/release/visualia-pool-cli`. The pool needs
`apps/pool/.dev.vars` with `SESSION_SECRET=<any long random text>` and `ORIGIN=http://pool.visualia.space` (wrangler dev
rewrites the Origin header to the route's host).

Deploy one part: `npm run deploy -w apps/<name>` (the pool: `npm run deploy -w worker` in visualia-pool).

History, private: visualia_original and visualia_history (2020 to 2022), visualia_canvas (June 2026).
