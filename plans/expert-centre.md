---
status: idea
---

# An AI, VR and 3D centre for all of EKA, on its own machines

Written 2026-11-28 from five research notes. Nothing here is decided, built or
agreed with EKA. The question is whether the lab could become an AI, VR and 3D
centre for the whole academy, not only for the course. Other schools are
asking for the same setup, and Visualia's pool is the part we own and can show
working.

Sources (private research repo):

- `research/ai-3d-centres.md`: EKA's labs and comparable centres
- `research/compute-pools-it.md`: what university IT deploys
- `research/scan-to-print.md`: the 3D pipeline and EKA's equipment
- `research/design-tools-mcp.md`: agents in professional design software
- `research/leads-2026-11-28.md`: models checked on 2026-11-28

The course side is in `schools/eka/docs/PROGRAMMES.md`, and the MCP side is in
[mcp-hub](mcp-hub.md).

## In short

- **EKA has the equipment but no AI service.** It has a 3D Lab, a VR Lab, the
  Protolab and the Kotzebue 10 lab building, but nothing for AI, and no
  shared compute.
- **Other art schools run central GPU servers.** UdK Berlin's GenKI Lab has 8
  staff and is grant-funded. KITeGG was five design schools on one server.
  Aalto ARTS has an AI Playground on two workstations.
- **Nobody pools school and student machines or measures energy per job.**
  That is what Visualia adds.
- **No IT-standard tool covers the pool's case.** GPUStack and vLLM need Linux
  workers. Ollama, LM Studio and Foundry Local serve one machine each. The
  close analogue is a render farm: lab PCs serve while idle, and the person
  at the machine comes first.
- **Recommendation.** Start with open hours and courses inside one booking
  desk for all the labs. Present the pool to IT as a render farm for AI
  jobs. Aim for a pool shared by several schools, and write the grant as a
  research group.

## What EKA has

Read from the April 2026 artun.ee crawl. Several lists look out of date, so
confirm each with the lab.

| Place | Equipment | Contact |
| --- | --- | --- |
| 3D Lab C404 (architecture) | Ultimaker 3 Extended, Stratasys Dimension SST 768, Formlabs Form 1 (2012), UR10 cobot with clay printing, Structure Sensor + Skanect, Agisoft Photoscan, floating CAD/BIM/Houdini licences, laser cutter | Martin Melioranski |
| VR Lab | Vive, Rift, Varjo Aero, Alienware machines (the 2018 list; the RTX 4080 workstations are not on it) | Markus Vernik |
| Protolab B204 | 2 Raise3D Pro 2, 1 Pro 2 Plus, 6 Wanhao i3 Mini, CNC, laser, electronics. Free for students, who pay for material. File drop at `protolab.artun.ee/files/` | Madis Kaasik, Anna Jõgi, Karl Kukk |
| MUKOLA (conservation) | Artec Leo scanner, the likeliest "3D scanner" | to find |
| Ceramics | 3 self-built clay printers | to find |
| Kotzebue 10 | VR studio, digital printing, 3D print and laser rooms (about €5.3M of EU regional money) | to find |

## What the centre would run

1. **AI jobs on EKA's own machines.** The pool app runs on the lab PCs (RTX
   4080, 64 GB), the Macs and student laptops.
   - It handles chat, page building, pictures, cutout, depth, photo to mesh,
     and transcription.
   - Energy is measured per job and published.
   - Paid models are a capped fallback through the gateway. The University
     of Tartu HPC API (`llm.hpc.ut.ee`) is the Estonian option: €0.17 and
     €0.50 per million tokens for Qwen 27B, with logs kept for 3 years.
2. **The 3D pipeline:** capture, cutout, mesh, repair, slice, print, with a
   person checking at repair and before printing (`research/scan-to-print.md`).
   - **Mesh models:** TripoSR (MIT) on any Mac, and SPAR3D or TRELLIS v1 on
     the 4080.
   - **From several photos:** RealityScan (free for education, Windows and
     NVIDIA), Meshroom, or LingBot-Map v1 (Apache-2.0) to get the camera
     positions from phone video. v2 is non-commercial.
   - **Repair:** trimesh and manifold3d. manifold3d also runs in a browser
     tab.
   - **Slice:** slicer command-line tools with the lab's printer profiles.
3. **Agents in design software** (`research/design-tools-mcp.md`, [mcp-hub](mcp-hub.md)).
   - **Lab PC tools:** Rhino + Grasshopper (RhinoAI, official), Blender,
     Figma, Adobe, and code CAD to the slicer.
   - **CLO3D:** our own small connector, since fashion uses it most.
   - The connectors run on a lab PC under a lab account, not on the
     students' laptops.
4. **Local language tools.** Interviews are transcribed with TalTech's
   Estonian Voxtral (Apache-2.0, 6.8% word error rate on TalTech's
   benchmark). Translation uses Hy-MT3 (Apache-2.0, includes Estonian). Both
   need measuring before they are recommended.
5. **Open hours, an induction, and one course for all faculties:** AI, then
   3D, then print, then VR. ekai and PROGRAMMES.md are the first version.

## Models for each machine (as of 2026-11-28)

| Machine | Coding and pages | Status |
| --- | --- | --- |
| 16 GB Mac | 9B for chat. Ternary Bonsai 2.5 27B (Q2_0, 7.49 GB, Ollama) fits, but as a dense 27B it is probably slow and hot | not measured |
| 32 GB Mac | Gemma 4 26B (4 of 5 page tasks). Inkling 2 Mini (needs about 20 GB and 32 GB of RAM) is the challenger | Gemma measured, Inkling not |
| RTX 4080 PC | Bonsai fits entirely on the card. 27–35B MoE models | not measured, and the worker app is not built for Windows yet |

Social posts got two claims wrong. Bonsai is 5 points *below* its base on
SWE-bench (75.6 against 80.6), not 15 above. Inkling does not run in 16 GB.

## How to put it to IT

- **A render farm for AI jobs.** Machines serve when idle, the user at the
  machine pauses them, and the class job list is the farm monitor. The pool
  needs a new idle rule like HTCondor's for this.
- **A signed per-user package through Intune,** and sign-in with EKA's
  Entra or AD login over OIDC.
- **Outbound only:** one long-lived connection to one domain, nothing
  inbound, no prompts stored.
- **A licence on the repos.** Neither visualia nor visualia-pool has a
  LICENSE file yet, and IT will ask.

## A first year (from `research/ai-3d-centres.md`)

1. **Q1.** One booking desk for all the labs. Update the equipment lists. Lab
   PCs join the pool, with energy per job published.
2. **Q2.** Weekly open hours, an induction, the course for all faculties, and
   an EKA rule on which tools may be used with which data.
3. **Q3.** One or two partner schools join the pool. A jam with the
   University of Tartu's CGVR lab or TalTech's Mektory.
4. **Q4.** A report with numbers, and a consortium proposal.

**Partners:**

- **In Estonia:** EMTA (the Estonian Academy of Music and Theatre),
  Tallinn University's BFM, Mektory, the University of Tartu's computer
  science institute, the AI Leap programme with the Education and Youth
  Board, and ETAIS for overflow.
- **Abroad:** UdK, the KITeGG schools, Aalto ARTS, ELIA.

## Steps, smallest first

1. **Ask the labs** (Vernik, Melioranski, Kaasik, MUKOLA) the eight questions
   at the end of `research/scan-to-print.md`. Confirm the RTX 4080 count and
   the 64 GB.
2. **Ask EKA IT** the questions in `research/compute-pools-it.md`:
   - per-user app or Intune;
   - one outbound connection;
   - when the PCs are idle;
   - Entra or AD;
   - whether EKA already runs a render farm.
3. **Build the worker app on Windows.** Measure on a 4080: one page job, one
   picture, one mesh (TripoSR, SPAR3D), and Bonsai Q2_0 on the five Run 1
   tasks.
4. **Add the idle rule** to the pool (the person at the machine comes first).
5. **Measure transcription:** one Estonian interview through TalTech Voxtral,
   TalTech Whisper and Parakeet on the M1, with word error rate, minutes and
   Wh.
6. **Add `repair` and `slice` as pool jobs** with the lab's profiles. Print
   one test piece per printer.
7. **Choose a licence** and add it to both repos.
8. **Write a one-page proposal** for the dean and the vice-rector for
   research, with model C (open hours and courses inside one booking desk)
   as the start.

## Needs the owner's approval

- the licence;
- talking to the labs and IT in the centre's name;
- partner schools in the pool;
- any paid route;
- grant applications.

## Open

- Who heads the 3D Lab now, and what the VR Lab's current kit is.
- Whether the Kotzebue 10 VR studio is the VR Lab.
- Budgets at UdK, Aalto and Mektory, for comparison.
- Whether any art school runs HAWKI, a self-hosted AI chat built at another
  German university.
