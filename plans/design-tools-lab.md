---
status: next
---

# Design tools on the M1: agents through MCP, with and without the pool

Written 2026-11-28. A hands-on test bench: free or trial design tools on the
teacher's M1 (16 GB), each driven by an agent through MCP, and each task run
by three kinds of model so that quality, time and energy can be compared. It
is built on `research/design-tools-mcp.md` (the connector survey) and
[mcp-hub](mcp-hub.md) (both directions, metering). First runs: see "Runs
2026-11-28" at the end.

## The four routes

| Route | The model | How it connects | Works today |
| --- | --- | --- | --- |
| **A. Local, no pool** | Ollama on the M1 (`qwen3.5:9b`; Bonsai 2.5 Q2_0 to try) | OpenCode → Ollama → the tool's MCP server | yes |
| **B. Cloud, measured** | a cloud model through the course gateway | OpenCode → gateway `/v1/chat/completions` (OpenAI-compatible, passes `tools`) → the tool's MCP | yes. Each call is a usage row |
| **C. Pool** | `pool/gemma4-26b` on the M2 or a lab PC | OpenCode → gateway → pool → worker's Ollama | **no**. The pool sends anything with `tools` to the cloud today. Needs `plans/local-coding.md` join A, steps 1–2 (about 1.5 days plus a signed app release) |
| **D. Pool jobs as tools** | none needed | any agent → Visualia MCP → pool jobs (cutout, depth, later mesh, repair, slice) | **no**. Needs `mcp-hub` steps 2–4 |

A and B can start today. C and D are the build work this bench makes
concrete. Every MCP server for a design tool runs on the M1 itself. The cloud
never reaches it (see mcp-hub §2).

## The tools to install on the M1

Free, open source, or a trial. Check versions at install.

| Tool | Install | MCP | Why it's on the bench |
| --- | --- | --- | --- |
| **Blender** 5.1+ | free, blender.org or `brew install --cask blender` | Blender Lab MCP (official, experimental), or `ahujasid/blender-mcp` | The 3D tool most students can get. The model must write `bpy` Python, which is the hard case for small models |
| **OpenSCAD** and/or **build123d** | free, `brew install --cask openscad`, `pip install build123d` | `jhacksman/OpenSCAD-MCP-Server` (MIT), `pzfreo/build123d-mcp` (Apache-2.0) | Code CAD runs headless, so it can become a pool job. The output is text the model can re-run and check. Most forgiving for small models |
| **OrcaSlicer** or **PrusaSlicer** | free, `brew install --cask orcaslicer` / `prusaslicer` | none needed: the command line slices (`--export-gcode`) | The step from mesh to printer. Load the lab's profiles once the labs say which printers |
| **FreeCAD** 1.x | free, `brew install --cask freecad` | `neka-nat/freecad-mcp` (MIT) | Parametric solid CAD, the free stand-in for SolidWorks and Fusion |
| **Figma** | already on the work Mac. Remote MCP at `mcp.figma.com/mcp` (sign in with your own account) | official | 2D and UI. 200 calls a day on Education. Writing (`use_figma`) is free in beta |
| **Penpot** | open source, the web app or self-hosted; `npx @penpot/mcp@stable` | official | The open, local control for Figma: the same task, no vendor account |
| **Rhino 8 for Mac** (90-day evaluation) | rhino3d.com download, 8.19+ | McNeel RhinoAI (official, MIT, lists local models) | EKA's shared 3D tool (accessories, fashion, architecture labs). Try it last, within the 90 days |

**Caution, from mcp-hub §2.** blender-mcp's local socket has no sign-in and
runs any Python the model writes. The Rhino and FreeCAD servers run scripts
too. Run them only while testing, under the user account, with nothing
private open. Never expose their ports.

## The five tasks (from `research/design-tools-mcp.md` §4)

1. **Code CAD → slicer.** A wall bracket for a 12 cm plant pot, printable
   without supports. Pass: the script runs, the STL is manifold, and the
   slicer reports no supports.
2. **Blender.** An 8-frame turntable render of a product model (start with
   TripoSR's chair GLB from `research/triposr/renders/`). Pass: 8 frames and
   a correct camera orbit.
3. **Figma, and the same task in Penpot.** A three-screen mobile sign-up flow
   built from the file's own components. Pass: it uses components, not loose
   rectangles.
4. **FreeCAD.** A parametric box with a lid: change one dimension and both
   parts follow. Pass: the parameter drives both.
5. **Rhino + Grasshopper** (within the evaluation). A parametric ring, 18 mm
   with 24 twisted ribs on sliders, exported as 3DM and STL.

## What each run records

- **Route** and **model**.
- **Outcome:** pass or fail, and whether it was checked by hand or by a
  script.
- **Effort:** steps, tool calls, and seconds.
- **Energy:** joules, from macmon net of idle for A and C, and the usage row
  for B and C.
- **Cost:** euros, for B.
- **How it failed:** invented API, a wrong unit, a non-manifold mesh, a loop,
  overheating.

One run per cell first, as in `plans/local-coding.md` Run 1. Then a second
run where a cell is close.

**Grid:** 5 tasks × routes A and B now, C once join A lands. Expected
(INFERRED): A passes code CAD and the slicer, struggles with `bpy` and the
Figma Plugin API. B passes most. C on Gemma 26B lands in between.

## Steps

1. **Install** OpenSCAD or build123d, OrcaSlicer, Blender and OpenCode on
   the M1. Pull `qwen3.5:9b` (it may already be there). Write
   `opencode.json` with the three providers: Ollama, the gateway, and later
   `pool/`.
2. **Task 1 on A and B.** It needs no GUI and is the fastest route to a
   result.
3. **Task 2 on A and B,** with Blender's MCP.
4. **Figma and Penpot (task 3) on B,** and on A for comparison.
5. **Join A (route C):** tools through the pool and the worker app. Rerun
   tasks 1–3 on `pool/gemma4-26b`.
6. **Code CAD, repair and slice as pool jobs (route D).** Any agent can then
   make a printable part without installing anything.
7. **FreeCAD and Rhino (tasks 4–5).** Then write up a table of route × tool
   for the course and the centre (`expert-centre.md`).

## Needs the owner's approval

- Installs on the M1. The work Mac runs ThreatLocker, so it may refuse
  unsigned tools.
- Gateway calls on the course account for route B.
- The Rhino evaluation clock: it starts at install.
- Join A's signed app release.

## Runs 2026-11-28

On the M1 in `~/design-lab`. `run.sh` (OpenCode) and `run-codex.sh` (Codex
0.172, `--sandbox workspace-write`, approval `never`) take chip energy from
macmon, net of a 10 s idle baseline. Each run has one folder,
`runs/<label>/`, holding `result.json`, `agent.txt` and the outputs. Cost and
tokens come from the gateway's usage rows. The Visualia Pool app 0.5.0 was
serving the whole time and holds `qwen3.5:9b` in Ollama (7.7 GB, 64k
context), so a pool job can land inside a run's energy figure. The local
runs compete with it for the GPU and for memory.

### Task 1: the bracket (build123d MCP)

| Route | Agent and model | Result | Time | Energy (net) | Cost |
| --- | --- | --- | --- | --- | --- |
| A | OpenCode + `qwen3.5-9b-24k` | fail | 706 s | 2.59 Wh | — |
| A | Codex + `qwen3.5-9b-24k` | fail: `pip install build123d` refused by the sandbox, gave up | 869 s | 3.25 Wh | — |
| B | OpenCode + DeepSeek V4.1 Flash (gateway) | pass | 434 s | 0.05 Wh | $0.08 |
| B | Codex + DeepSeek V4.1 Flash (gateway) | pass | 1,077 s | 0.98 Wh (pool load included) | 251,503 tokens |

### Task 2: Blender turntable (Blender Lab MCP)

**Setup.** Blender 5.3.0 (`brew install --cask blender`, 953 MB). The
official **Blender Lab MCP** (`projects.blender.org/lab/blender_mcp`, commit
`dbbf836`, server 1.0.2) runs headless: the add-on is built and installed with
`blender --command extension build` / `install-file`, and
`blender -b --online-mode --command blender_mcp --host 127.0.0.1 --port 9876`
serves the bridge with no window. `blender-mcp` (installed with `uv tool
install`) is the stdio server. It has 26 tools: Python execution, data-block
summaries, API and manual search, renders, screenshots (only with the UI).
ahujasid/blender-mcp was not needed. `blender-run.sh` starts a fresh
background Blender in each run's folder, runs the agent and stops Blender,
so every run starts from the default scene and `./frames/` resolves to that
folder. EEVEE renders 800×600 in about 4 s without a GPU window.

Two settings are needed. Blender's add-on opens a socket, so the
background command needs `--online-mode`. And Codex with approval `never`
**refuses every MCP tool that is marked destructive**
(`execute_blender_code` is), with "MCP tool call requires approval". So
`[mcp_servers.blender]` needs `default_tools_approval_mode = "approve"`.

Task (`turntable.txt`): import the bracket STL from `runs/codex-cloud-ds-1`,
centre it, three-point light, ground plane, camera on an orbit, 8 frames at
800×600 to `./frames/`. Checked by hand from a contact sheet of the frames.

| Route | Agent and model | Result | Time | Energy (net) | Cost and tokens | Calls |
| --- | --- | --- | --- | --- | --- | --- |
| B | Codex + DeepSeek, before the approval fix | **frames pass, MCP not used**: the MCP call was refused, so the model wrote a script and ran `blender -b` from the shell | 167 s | 0.28 Wh | $0.031, 43,044 tokens | 3 MCP (1 refused), 13 shell |
| B | Codex + DeepSeek | **pass** | 296 s | 0.55 Wh | $0.044, 56,419 tokens | 23 MCP, 6 shell |
| A | Codex + `qwen3.5-9b-24k` | **fail**, no frames | 395 s | 2.19 Wh | 18,533 tokens | 7 MCP, 3 shell |
| B | OpenCode + DeepSeek | **pass** | 104 s | 0.03 Wh | $0.025, 41,330 tokens in, 12,290 out | 13 MCP |

What the frames show:

- **Codex + DeepSeek** (both runs): the bracket (wall plate with two screw
  holes and the ring) sits centred on a light ground. The camera goes 45°
  per frame through a full circle, and the plate faces the camera in frames 1
  and 8. Run 2 checked its own frames with a contact sheet made with ffmpeg.
- **OpenCode + DeepSeek**: the same orbit at 45° steps on a darker ground.
  It cannot see images, so it measured exposure and framing in numpy inside
  Blender, darkened the ground, and then rendered. It is the fastest and
  cheapest run of the four.
- **Codex + Qwen 9B**: it called `bpy.ops.import_mesh.stl`, which Blender
  removed in 4.2 (it is `bpy.ops.wm.stl_import` now). It decided that the
  import operators "aren't loaded", wrote a text file named `.blend` for
  `execute_blender_code_for_cli`, and never called `search_api_docs`, the
  tool that would have answered. Then it used Codex's web search, which
  through Ollama needs an Ollama account ("This model requires an Ollama
  account"). The stream dropped five times and the run ended. Loading the
  24k model also pushed the pool's `qwen3.5:9b` out of memory (10 GB plus
  7.7 GB does not fit in 16 GB). The pool has to load it again for its next
  job.

So far: the official Blender MCP works without a window, which makes it a
possible pool job. A cloud model through the gateway passes at about 3–4
cents. Qwen 9B fails on an outdated API name, as `bpy` was expected to be
hard (the grid's guess). For the next local run: turn Codex's web search
off for Ollama, and tell the model to call `search_api_docs` before it
writes `bpy`.

### DaVinci Resolve: not testable on the free version

- External scripting has always been Studio-only: on the free edition
  `scriptapp("Resolve")` refuses an outside process (samuelgursky/
  davinci-resolve-mcp README, "Free edition").
- The MCP's way round it was a script started from **Workspace ▸ Scripts**
  inside Resolve. **Resolve 21.1 (2026-09) moved Python scripting to
  Studio**: "Advanced scripting now requires DaVinci Resolve Studio", and
  free 21.1 no longer lists `.py` scripts. The bridge was measured only on
  free 21.0.3. The current download is 21.1.x, so it would mean an older
  build from Blackmagic's archive, behind the same registration form.
- Studio costs **$295, once**, no subscription (a $236 sale ended
  2026-11-20). Studio 21.1 also ships its **own MCP server** for AI
  assistants, so a Studio licence would make the community server optional.
- Nothing was downloaded or registered. The free macOS download is about
  2–3 GB. Blackmagic's site asks for a registration form, and the Mac App
  Store version needs none.

Sources: github.com/samuelgursky/davinci-resolve-mcp (README, `docs/SKILL.md`,
commit `98e7bcc`, 2026-11-28); newsshooter.com/2026/09/07/blackmagic-design-davinci-resolve-21-1/
(21.1 notes); agentcut.dev/blog/resolve-free-21-1-python-scripts-missing/.

### Left on the M1

Blender 5.3.0 stays installed. The `blender-mcp` uv tool is in
`~/.local/bin`, its source in `~/design-lab/src/blender_mcp`, and the add-on
is installed in Blender as the `mcp` extension (it does not start by itself).
The `blender` MCP entry is in both `~/.codex/config.toml` and
`~/.config/opencode/opencode.json` with `enabled = false`, and build123d is
enabled again (backups are `*.bak-pre-blender` in `~/design-lab`). No
Blender is running and nothing listens on 9876. Scripts: `blender-run.sh`,
`turntable.txt`, `mcp_smoke.py` (an MCP stdio check). `run-codex.sh` takes
an optional fourth argument, the provider.
