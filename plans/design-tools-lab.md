---
status: next
---

# Design tools on the M1: agents through MCP, with and without the pool

Written 2026-11-28. A hands-on test bench: free or trial design tools on the
teacher's M1 (16 GB), each driven by an agent through MCP, and each task run
by three kinds of model so that quality, time and energy can be compared. It
is built on `research/design-tools-mcp.md` (the connector survey) and
[mcp-hub](mcp-hub.md) (both directions, metering). Nothing is installed yet.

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
