---
status: idea
---

# MCP hub: other people's agents use Visualia, Visualia's agent uses other tools, both measured

Asked 2026-11-28: *"build in MCP end-to-end, so different tools can work together"*. Money comes from students'
subscriptions, other departments' credits, later EKA's own account. Agents paid by others may use Visualia's tools,
**"but still measured"**. Visualia's agent should drive Figma, Blender and CAD through their MCP servers.

Nothing here is built. It extends `mcp.md` (step 1 built), `agent-coders.md` and `local-coding.md` joins B, C, D.
**VERIFIED (code)** = checked in this repository or `visualia-pool` today. **READ** = read on the linked page
("secondary" when only a third-party article said it). **INFERRED** = reasoned from those.

## In short

- **One server, more scopes.** `mcp.visualia.space/mcp` stays the only Visualia MCP server; new tool groups come behind
  new OAuth scopes, asked for when a tool needs them (the spec's step-up flow).
- **Two meters.** Every tool call is recorded (no arguments, no results), and every model call or pool job it causes
  (as today). The caller's own model tokens are counted only where the caller's tool reports them (OpenTelemetry);
  everywhere else they show as **not measured**.
- **A budget source on every paid row**: free/local, student subscription, department credit, EKA account. A
  subscription pays only for its owner's thinking in their own tool, never for anything Visualia runs.
- **Outward: remote first.** Figma's remote server through the Agents SDK's MCP client, each person signed in as
  themselves. Blender and Rhino stay on the student's machine under the student's own harness.

## 0. What is there

- `apps/mcp`: `createMcpHandler` (`agents` 0.29.0, `@modelcontextprotocol/server` 2.3.1) behind
  `@cloudflare/workers-oauth-provider` 1.2.4; scope `read`; four read-only tools; token props `{ person, school }`;
  resource `https://mcp.visualia.space/mcp`; DCR and Client ID Metadata Documents on; one binding, the studio's
  `ForMcp` (GET only). VERIFIED (code).
- Gateway `Trusted` entrypoint (person from `x-visualia-person`) serves chat, decide, images, upscale, cutout, depth;
  `record()` writes one `usage` row with tokens, cost, joules, `served_by`. No column says which channel a call came
  through. VERIFIED (code).
- **No budgets anywhere**: no table, no check before a paid call. VERIFIED (code).
- Pool job kinds: chat, `decide`, `upscale`, `image`, `cutout`, `depth` (`protocol/frames.md`); mesh and splats are
  `pool-3d.md` plans. The pool app opens no port. VERIFIED (code).
- Telemetry for Claude Code and Codex: designed (`INFRA.md` section 10), not built. VERIFIED (plans).

## 1. Inward: other agents use Visualia

### Tools, by scope

| Scope | Tools | Behind them | Paid by |
| --- | --- | --- | --- |
| `read` (built) | `list_work`, `get_project`, `read_chat`, `usage_summary` | studio `ForMcp` | nothing |
| `jobs` | `depth`, `cutout`, `upscale`, `make_image`; later `mesh`, `splats` | gateway `Trusted` | pool $0 + joules; cloud images a budget |
| `check` | `check_page` (join C) | Browser Rendering, Clef-flash | a budget (cents) |
| `make` | `hand_in`, `new_project`, `post_chat` (MCP step 2, join B) | studio pipeline | nothing, or the checker |
| `board` | place, group, note (`board-sight.md`) | Class DO | nothing |
| all | `my_usage`: own rows, tool calls, budget left | D1 | nothing |

- `apps/mcp` gets a `GATEWAY` binding with `entrypoint: "Trusted"`, as the studio has. The person comes from the
  token, never from arguments; the OAuth token goes no further (the spec forbids passing it on). INFERRED.
- A `jobs` tool called with a `read` token answers 403 `insufficient_scope`, `scope="jobs"`, and the client asks the
  person again (READ, spec). Which clients do this: unknown; fallback, reconnect with all scopes.
- **Long jobs**: 2026-07-28 made MCP stateless and moved tasks into an extension, polled with `tasks/get` (READ).
  Client support unknown, so `mesh` answers a handle and `get_job { handle }` polls. INFERRED.
- **Small answers**: every byte returned enters the caller's context and costs the caller tokens. Pictures come back
  as an R2 link and a thumbnail, never full-size base64. INFERRED.

### Identity

Course key on our `/authorize` now (built); EKA login as the upstream sign-in on the same page if EKA offers OIDC
(`INFRA.md` question 6); a colleague from another department gets a `people` row with role `guest`. Our Worker stays
the authorization server, because the token must carry person, school and budgets. Cloudflare's MCP server portals
(Access sign-in, one URL for many servers, logs; open beta, READ) fit later for staff fronting *outside* servers.

Spec points (READ, 2026-07-28): tokens bound to our canonical URI (RFC 8707); protected resource metadata (RFC 9728,
built); Client ID Metadata Documents preferred, DCR deprecated but kept for old clients; `iss` in authorization
responses (RFC 9207). Whether 1.2.4 rejects a token minted for another resource, and whether SDK 2.3.1 speaks
2026-07-28 or only 2025-11-25: step 1 tests both.

### Which clients connect

| Client | Custom remote MCP | Notes |
| --- | --- | --- |
| Claude apps | Free (one connector), Pro, Max, Team, Enterprise | READ (official help) |
| Claude Code | `claude mcp add --transport http` | VERIFIED: worked 2026-10-23 (HANDOFF) |
| ChatGPT Plus/Pro | from the Plugins page | READ (secondary): **personal plans run read/fetch tools only**; write tools need Business/Enterprise/Edu |
| Gemini app | custom apps for AI Pro/Ultra | READ: **US, 18+, personal accounts only**: not for EKA students. Gemini CLI is |
| Copilot in VS Code | OAuth remote servers | READ: org policy binds Business/Enterprise only; the cloud agent takes no OAuth servers |
| OpenCode, Cline, Codex, Cursor, T3 Code | yes | `local-coding.md` |

### Metering

| Record | Where | Sure |
| --- | --- | --- |
| Tool call: tool, client name, scope, ms, ok, bytes out | new D1 `tool_calls` | measured |
| Model call or pool job it caused | `usage` plus `channel` (`studio`, `mcp`, `api`, `otel`), `tool_call_id`, `budget_id` | money exact; joules measured on pool machines, ranges for cloud |
| Caller's own tokens | OpenTelemetry (Claude Code, Codex, T3 Code) into the `agent-coders.md` Worker | measured when sent; **not measured** in the chat apps |

- **A floor for the unmeasured**: `bytes_out` is a lower bound on what we put into the caller's context (~4 characters
  a token), shown as "at least", estimated. INFERRED.
- **Joining the meters**: 2026-07-28 documents OTel trace context in `_meta` (`traceparent`). If a client sends it,
  a tool call joins its session exactly; else by person and time. INFERRED.
- **Sampling is deprecated** (READ), so Visualia never borrows the caller's model for its own steps: the caller's
  model thinks, Visualia's compute does the jobs.
- **Privacy** (`backstage.md`): `tool_calls` keeps no arguments, results or prompt text. The person sees their rows,
  the school's totals; the teacher also each person's totals by pseudonym (never what was asked; settled 2026-11-28 with the Overview page, `surfaces.md`). AI Gateway payload logging is on (the teacher's call,
  2026-10-22), so a cloud image prompt from a tool is logged there; the sign-in page says so. Pool jobs store nothing.
- **Pool fairness**: an outside loop can call `depth` hundreds of times: per-person hourly limits on `jobs` and a daily
  joule figure in `my_usage`. INFERRED.

## 2. Outward: Visualia's agent uses other tools

**Remote (Figma first).** The studio agent is a Durable Object; the Agents SDK's MCP client (`addMcpServer`, OAuth,
tokens in the DO's SQLite, READ) connects to `https://mcp.figma.com/mcp`. Each person signs into Figma as themselves;
a "Disconnect" removes the token. Figma's limits sit on the person's seat: Education 200 calls a day, 10 a minute;
View/Collab 20 a month; canvas writes free in beta, paid later, a Full seat to write outside drafts (READ). Each
outside call gets a `tool_calls` row with `server = 'figma'`, no content; its cost is the person's seat.

**Local (Blender, Rhino).** blender-mcp's add-on opens a TCP socket with **no authentication** and
`execute_blender_code` runs any Python the model writes (READ: issues #207, #404); Rhino's servers run RhinoScript and
C# (READ). That is full control of the computer.

- First way, no code: the student's own harness runs blender-mcp or Rhino MCP locally, and Visualia's MCP for
  hand-in and jobs. The cloud never touches the local server. Instructions only (join D).
- Later, only if wanted: the pool app as a bridge. A job kind `tool` over the existing outbound WebSocket to a local
  server the person added in the app; only the machine's owner may send it (`only: 'mine'`); an allowlist of servers
  and tools; code-running tools off by default; each call shown in the app. It keeps "connect out, never open in" but
  changes what IT audits: `frames.md`, the Tauri capabilities, a signed release. INFERRED.

**Rules for both directions** (INFERRED): outside answers are data, never instructions; a turn that read outside
content cannot call `make` or an outside write tool without the person's click (breaks private data + untrusted
content + a way out); outside servers allowlisted one at a time, tool descriptions pinned by hash and re-shown if
they change; our tokens and Figma's are separate, each bound to its resource.

**Gateways considered** (READ vendor pages, verdicts INFERRED): Docker MCP Gateway (containers; a lab machine at
most), ToolHive and MetaMCP (registries to run; not needed for one server), LiteLLM's MCP gateway (closest, MCP beside
per-key budgets, but a Python proxy outside Workers and D1), Kong and Azure APIM (enterprise licences, Entra), x402
paid tools in the Agents SDK (USDC per call; not for a school). None replaces our Worker: the meter must sit beside
`usage`, the pool and the budgets.

## 3. Budget sources and routing

| Source | Pays for | Credential | Rule |
| --- | --- | --- | --- |
| **Free/local** | pool jobs, `mine/`, Workers AI free allocation | none | tried first |
| **Student subscription** (Claude Pro, ChatGPT Plus, Google AI Pro, Copilot) | the student's own model in their own client | the student's; **never Visualia's** | never carries anyone else's request |
| **Department credit** | paid steps for its members, its model list | gateway secret, department-owned | written OK; members listed |
| **EKA account** | paid steps, per-person cap | gateway secret, EKA-owned | default paid source once it exists |
| (today) the owner's account | everything paid | the owner | ask before students use it (`INFRA.md` section 9) |

D1: `budgets (id, school_id, kind, name, limit_usd, period, models)`, `budget_members (budget_id, person_id,
cap_usd)`, `usage.budget_id`; the gateway re-reads membership per call so a removal works at once. INFERRED.

**Routing**, for every step Visualia runs: (1) pool or the person's own machine if a worker is there; (2) a free
allocation; (3) the person's department budget if it allows the model and has money; (4) EKA within the cap; (5) a
cheaper model, or a plain refusal: "Your budget for this month is used up. Free jobs on the pool still work." Every
answer says what paid (`paid_by: pool · $0 · 41 J measured`). A person may pin a source they belong to, never another.

### Multi-subscription harnesses (T3 Code, Antigravity)

The lead: T3 Code signs into several providers (Settings → Providers) and orchestrates across them.

- **What it is.** T3 Code is an open-source control plane that drives the official agents (`claude`, `codex`,
  Cursor's `agent`, OpenCode, Grok) with the person's own logins, and Google's official Antigravity ACP agent via
  "Sign in with Google". It resells no tokens. READ (T3 docs).
- **Terms.** Anthropic blocked Free/Pro/Max OAuth in third-party harnesses from 2026-04-04; the official Claude Code
  CLI keeps the plan, third-party use draws "extra usage" at API rates (READ, secondary). T3 Code runs the official CLI,
  so it is probably on the allowed side; not confirmed. Google bans third-party tools using Antigravity quotas
  (Antigravity terms; bans since 2026-02), and wrapping the agent in third-party loops is cited as grounds (READ,
  secondary). So: **Visualia does not recommend Antigravity through T3 Code**, nor any harness relaying a
  subscription, until the provider's own text allows it. Either way, a personal subscription serves only its owner.
- **Measuring.** T3 Code exports OpenTelemetry to an OTLP endpoint we give it (`OTEL_EXPORTER_OTLP_*` or its settings)
  and has token counts by type per turn (READ, T3 docs). Whether its OTLP traces carry those counts: to test. The
  wrapped Claude Code and Codex still send their own OTel if the variables are set; Antigravity's usage stays **not
  measured**. T3 Code also sends usage events, with token counts, to `ingest.t3.codes` by default; students turn that
  off (`T3CODE_TELEMETRY_ENABLED=false`) under our privacy rule. READ.

## 4. Steps, smallest first

| # | Step | Test | Effort (INFERRED) | Needs |
| --- | --- | --- | --- | --- |
| 1 | Connect from claude.ai, ChatGPT Plus, VS Code Copilot, OpenCode; check audience binding and protocol version | read tools answer in each; a token for another resource refused | half a day | nothing |
| 2 | `tool_calls`, written for the four read tools | `mcptest.mjs`: rows with tool, client, ms, bytes; no argument fields | half a day | migration deploy |
| 3 | `usage.channel`, `tool_call_id`; `GATEWAY` binding; `jobs` scope; `depth` first | from Claude Code: one tool row, one usage row, `mcp`, pool `served_by`, joules; `read` token gets 403 | one day | the teacher: pool for outside agents |
| 4 | `cutout`, `upscale`, `make_image`; links, thumbnails, hourly limits | answers under 20 kB; the 61st call in an hour refused | one day | same |
| 5 | Budgets, the check before a paid call, `paid_by` | a $0.01 cap refuses the second cloud image; pool jobs still work | one and a half days | the owner: caps |
| 6 | `check_page` (join C) | agrees with `evals/first-pages` | one and a half days | nothing |
| 7 | `make` (join B) | an OpenCode version lands unshown, credited, undoable | two days | **the class agrees** |
| 8 | OTel Worker (`agent-coders.md` step 1), Claude Code and T3 Code | a day against `ccusage`; T3 traces carry tokens or not | one day | the teacher's opt-in |
| 9 | One department budget with its key | members billed to it, others not | one day | the department in writing |
| 10 | Figma via the studio agent, read tools | a linked student's agent reads a frame; one outside row | two days | the teacher; seats |
| 11 | Local tools page: Blender, Rhino with one's own harness | a scene handed in as a version | half a day | nothing |
| 12 | (idea) pool-app bridge | — | a week plus a release | IT review, signed release |
| 13 | EKA OIDC behind `/authorize` | same props as a course key | one day | EKA IT |

## 5. Needs the owner's approval

D1 migrations and deploys (2, 3, 5); pool compute for outside agents (3); caps, model lists and who pays until EKA's
account exists (5); MCP `make` after the class agrees (7); a department's key with their written OK and their
provider's terms (9); Figma seats; the bridge (IT, a signed release).

## 6. Risks

- **Terms.** Anthropic's terms forbid serving others from a Free/Pro/Max account, enforced since early 2026
  (`INFRA.md` section 9, READ). A student's subscription serves only that student in their own tool; the shared agent
  and every Visualia step run on an API account billed to its owner. A key in the teacher's name serving students is
  close to the "intermediate usage" clause: ask Anthropic first. Google enforces the same for Antigravity (above);
  OpenAI assumed the same until read.
- **Uneven clients**: ChatGPT Plus may run read tools only; the Gemini app is closed to Estonian students. The studio
  page stays the full route.
- **Spec churn**: 2026-07-28 removed sessions and the handshake, deprecated DCR and sampling, moved tasks out. Pinned
  SDKs lag; upgrades are deliberate commits, never during sessions.
- **Unmeasured tokens** must read "not measured", never zero.
- **Local code execution** (Blender, Rhino) never relayed from the cloud without the bridge's rules.
- **Pool drain** by outside loops: limits in step 4.

## Sources

- MCP authorization and changelog, 2026-07-28: https://modelcontextprotocol.io/specification/latest/basic/authorization · https://modelcontextprotocol.io/specification/2026-07-28/changelog
- Claude connectors: https://claude.com/docs/connectors/custom/remote-mcp
- ChatGPT (secondary): https://dev.to/kinzarra/chatgpt-mcp-how-to-add-an-mcp-server-now-that-developer-mode-is-gone-4ia · https://coworker.ai/blog/chatgpt-mcp
- Gemini custom apps: https://support.google.com/gemini/answer/17209137
- Copilot MCP: https://docs.github.com/copilot/customizing-copilot/using-model-context-protocol/extending-copilot-chat-with-mcp
- Cloudflare: https://blog.cloudflare.com/zero-trust-mcp-server-portals/ · https://developers.cloudflare.com/agents/model-context-protocol/apis/client-api/ · https://developers.cloudflare.com/agents/model-context-protocol/guides/oauth-mcp-client/ · https://blog.cloudflare.com/x402/ · https://developers.cloudflare.com/ai-gateway/features/spend-limits/
- Gateways: https://github.com/ai-gateways/best-mcp-gateways · https://authsome.ai/blog/mcp-gateways-2026-compared
- Figma: https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/
- Blender, Rhino: https://github.com/ahujasid/blender-mcp/issues/207 · https://github.com/ahujasid/mcp-for-blender/issues/404 · https://github.com/mcneel/RhinoMCP
- T3 Code: https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-antigravity.md · https://github.com/pingdotgg/t3code/blob/main/docs/user/telemetry.md · https://t3code.org/agents
- Harness terms (secondary): https://winbuzzer.com/2026/02/19/anthropic-bans-claude-subscription-oauth-in-third-party-apps-xcxwbn/ · https://github.com/google-gemini/gemini-cli/discussions/20632 · https://www.layer3labs.io/guides/antigravity-third-party-tools-ban
- Anthropic terms: https://code.claude.com/docs/en/legal-and-compliance · https://www.anthropic.com/legal/consumer-terms

## Update 2026-11-28: files and long jobs

From `research/mcp-files-tasks.md` (private research repo). This replaces the guesses above about client
support.

- **Long jobs (mesh, transcribe, later repair and slice).** MCP Tasks has been generally available in Claude and
  Claude Code since 2026-11-24 (Claude Code 2.1.304+). No other client is listed as supporting it.
  - If the call declares tasks, return a task: about 1.5 h TTL and 5 s polling, with progress in `statusMessage`,
    since tasks have no progress notifications.
  - Otherwise return a handle polled by `get_job`.
  - Our SDK (2.3.1) speaks 2026-07-28 and passes the task result through. `tasks/get` and `tasks/cancel` we write
    ourselves. Job state goes in D1 or a Durable Object, under an unguessable id, with the person checked on every
    poll.
  - Short jobs (depth, cutout, upscale) answer directly.
- **Files into a tool.** Core MCP has no file input.
  - **Claude:** the experimental files extension (`upload_required` plus a signed PUT URL) works only for
    connectors in Anthropic's directory. A connector added by URL, like ours, gets no files and no error.
  - **ChatGPT:** passes dropped files through `_meta["openai/fileParams"]` (a download URL), so it can work now.
  - **Our tools:** take an R2 key, a studio file or an https URL (fetched with size and type checks), never base64.
    A `start_upload` tool returns a presigned R2 PUT URL, which Claude Code and Codex can `curl`.
- **Files out.**
  - One short text line, a `resource_link` per file (`image/png`, `model/gltf-binary`, `model/stl`, audio,
    `text/vtt`), at most one tiny thumbnail.
  - `structuredContent` with an `outputSchema`: the **receipt** `{job, status, files[], served_by, seconds, joules,
    joules_estimated, cost_usd, paid_by, budget_left}`, also given as text.
- **Spec 2026-07-28.** It drops sessions and `initialize` (`server/discover` instead), deprecates sampling, roots and
  logging, and asks list results for `ttlMs` and `cacheScope`. Keep 2025-11-25 alongside it. Step 1 now also tests
  `server/discover` and passing a task through `createMcpHandler`.
- **Owner decision:** whether to list the connector in Anthropic's directory. It's needed only for Claude's native
  file drops.
