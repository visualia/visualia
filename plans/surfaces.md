---
status: idea
---

# Surfaces: what people see, and one job list behind it

Written 2026-11-28, after "I'm lost: boards, studios, chats". It sorts
Visualia's pages by what people do, and puts one job registry and one job
record behind all of them, so that tools stop appearing as one-off pages.
Nothing is built yet. Step 1 (the registry and the pool status) has started
on a branch.

## What exists (2026-11-28)

| Unit | Address | Interface | Who |
| --- | --- | --- | --- |
| Gateway | gw.visualia.space | none (API). Every model call, one usage row each | everything |
| Pool broker (`visualia/pool`) | pool.visualia.space | `/join` (a tab joins) | people sharing their computer |
| Pool app (Tauri) | on the machine | this machine's models and jobs | the person lending the computer |
| Studio | visualia.space | projects and the page agent (`index`, `project`), board (`board`, `visuals`), tool pages (`generate`, `cutout`, `upscale`), `usage`, `prompts`, `login` | students, teacher |
| Probe | probe.visualia.space | "What can my computer run?" | anyone |
| MCP | mcp.visualia.space | none (outside agents) | outside agents |

**What's missing:**

- **No place to try** any job with any model. The tool pages are one-offs,
  and text, depth, 3D, transcription and translation have none.
- **No place to see the whole system.** `usage` is a log after the fact, the
  app sees one machine, and the broker shows nothing.

## Five units

1. **Make:** studio projects and the board.
2. **Task** (`/task`): pick a task, pick a model, run it. Every job kind
   and every model in one standard interface.
3. **Overview** (`/overview`): what is running, who serves it, what it
   cost, in views for me, the teacher and the auditor.
4. **Pool:** the pool app and the join tab, where people share their computer. Small and auditable.
5. **Connect:** MCP and the gateway API (OpenAI Chat, OpenAI Responses,
   Anthropic Messages), so the tools students already use reach the same
   jobs.

## One job registry

Grow `packages/models/models.json` into a list of **job kinds**: chat, page,
picture, cutout, depth, upscale, mesh, transcribe, translate, later repair
and slice. Each kind declares:

- its inputs and outputs, with their types and limits;
- the models that can serve it;
- where each model runs: tab, my computer, pool, or paid.

The gateway routes, the MCP tools and the Task page's forms are all generated
from this list. A new kind then appears everywhere at once.

## One job record

A job has one record across its whole life:

- **What it is:** kind, model, route (tab, mine, pool, paid), who, and the
  budget source.
- **Where it is:** status (queued, running, done, failed, fell back), served
  by, start and end.
- **What it cost:** joules, € and bytes.

While a job is running, it lives in the pool's Durable Object. Once it is
finished, it is the usage row in D1. Overview joins the two. Task, the studio's
agent, MCP calls and the pool app all write the same record.

## Task: three panes

```
┌ Task ─────────┬ Model ────────────────┬ Workspace ───────────────────────────┐
│ Text & chat   │ ● qwen3.5 9B          │ [prompt / drop a file]               │
│ Page          │   this tab · 4 GB     │ [Run]          est. 12 s · 0.05 Wh   │
│ Picture       │ ● gemma4 26B          │──────────────────────────────────────│
│ Cutout        │   pool · 2 online     │ output (text / image / 3D / audio)   │
│ Depth         │ ○ FLUX klein 4B       │ receipt: ran on eka-teacher (M2),    │
│ Photo → 3D    │   pool · none online  │ 9.3 s, 0.04 Wh, $0, kept: nothing    │
│ Transcribe …  │ ● DeepSeek V4.1 Flash │ ── earlier runs · compare A/B ──     │
│               │   paid · €0.002/run   │                                      │
└───────────────┴───────────────────────┴──────────────────────────────────────┘
```

- **The model column** shows where each model runs, whether a computer that
  can serve it is online now, and expected time, energy and cost. It also
  shows the probe's answer for this machine, so the probe becomes part of
  Task.
- **The workspace** has a form generated from the job kind and an output
  view by type.
- **Every run ends with a receipt:** where it ran, seconds, Wh, € and what
  was kept.
- **Output stays in the third pane.** History is listed underneath, and two
  runs side by side is a toggle, not a fourth column.

Task replaces `generate`, `cutout` and `upscale`.

## Overview

- **Now:**
  - the computers in the pool, with their models, and whether each is idle
    or busy;
  - jobs queued and running;
  - jobs that fell back to a paid model.

  No names of the people asking.
- **Totals:** jobs, Wh, €, and the share run locally against paid, by model
  and kind, for today, this week and the course.
- **Me:** my jobs and my budget.
- **Teacher:**
  - totals for the class and for each student (never prompt text);
  - caps;
  - pausing a computer;
  - which models the class may use.
- **Auditor:**
  - what is stored and where;
  - the data rules;
  - an export.

Overview replaces `usage`.

## Where it lives

- **Task and Overview are studio pages** (`/task`, `/overview`). They read live state
  from the pool and finished jobs from the gateway, and use the same login.
- **The pool broker stays minimal and data-free**, the way school IT audited
  it: it keeps `/join` and adds a **read-only status endpoint** with no
  content, plus a small admin API for pausing a computer and setting the
  allowed models.
- **No separate "pool management Worker".** Management is a view over the
  pool and the gateway, not a third store of state.

## Steps

1. **Start (branch `jobs-registry`):** the job-kind registry from
   models.json, and the pool's read-only status endpoint.
2. **Overview:** replaces `usage`, and joins the live and finished job records.
3. **Task:** replaces the tool pages, with the probe folded in.
   *2026-11-29, first version built, not deployed:* `/task` (`task.html`,
   `src/task.js`, `test/task-test.mjs`). The kinds and models come from the
   registry (page and decide stay elsewhere), pool models show how many
   computers offer them now (Overview's Now), each model shows what the repo
   measured. A run goes to `POST /api/task/<kind>`, forwarded to the gateway
   route the registry names. The receipt is read back from the usage rows
   written since the run started (`/api/task/receipt?after=<id>`): where it
   ran, seconds, measured energy, cost; a chat the pool started and a paid
   model finished shows both parts. Earlier runs stay in the tab's memory, one
   can be shown beside the current one. Not yet: the probe, reference
   pictures, a conversation (chat is one turn), redirecting generate, cutout
   and upscale (kept until Task is checked live).
4. **Generate** the gateway routes and MCP tools from the registry
   (`mcp-hub`).
5. **The teacher's admin actions:** pause a computer, the allowed models,
   caps.

## Open

- Names settled 2026-11-28: **Task** (`/task`) and **Overview** (`/overview`).
- The other parts the owner will bring next (boards, chats, decks) need to
  be placed in these five units.
