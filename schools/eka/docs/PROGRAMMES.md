# What we offer each design MA programme

Draft 2026-11-28. This turns [MA-DESIGN.md](MA-DESIGN.md) and
[MA-DESIGN-DEEP.md](MA-DESIGN-DEEP.md) into an offer for each programme:
coaching, support and sample projects for theses and studio work. It is
**local first**. Paid credits are scarce, so the work runs on machines EKA
and its students already have, and the paid models are kept for the one step
that needs them.

## The machines, and what each can do

| Tier | What it does | Evidence |
| --- | --- | --- |
| **16 GB laptop** (most students) | Chat and tagging with Qwen 3.5 9B (about 20 tok/s), reading images (Qwen3-VL, Gemma 4), pictures with FLUX.2 klein 4B (12.7 s at 512², 42 s at 1024²), photo to 3D with TripoSR (about 9 s, a closed GLB), sound with Stable Audio 3 small (about 1 s per 10 s on an M1 8 GB) | Measured on the M1 (`research/local-runners.md`, `research/triposr-node.md`); the sound figure is read, not measured (`research/local-multimodal.md`) |
| **32 GB Mac** (M2 Pro) | All of the above, plus a coding agent building pages: Gemma 4 26B passed 4 of 5 page tasks in 6–43 s and 0.1–0.8 kJ each. Qwen 27B was 4–7× slower and ran too hot | Measured 2026-11-22 (`plans/local-coding.md`, Run 1) |
| **EKA lab PC**: RTX 4080 16 GB, 64 GB RAM | 27–35B models for pages and code, faster pictures, everything in `plans/pool-3d.md`, the likeliest place for local video and for training a small model | Not tried yet. The worker app has never been built on Windows (`plans/pool.md`) |
| **Lab equipment** | Scanners: Artec Leo (MUKOLA), Structure Sensor + Skanect and Agisoft (3D Lab). Printers: Ultimaker 3, Stratasys, Formlabs Form 1 and a UR10 clay printer (3D Lab C404); Raise3D and Wanhao (Protolab B204, free for students); 3 clay printers (ceramics) | From the April 2026 crawl; some lists look out of date, confirm with the labs (`plans/expert-centre.md`) |

**The pool joins the tiers.** A student on a 16 GB laptop sends a job to a
32 GB Mac or a lab PC. The usage record keeps model, time and energy, not what
was asked. A pool job is $0 on the bill, but it uses someone's machine and
energy.

**What still needs paid models:** long agent sessions on hard pages, and the
best Estonian. Each student gets a small capped budget for that one step,
through the course gateway.

## Why local first helps a thesis

- **Privacy.** Interviews, children and patients stay on EKA machines. That
  fixes the two weakest points in the 2026 theses: Pogoretski's transcripts
  went through ChatGPT, and Careboks was stopped by patient-data rules.
- **Numbers.** Every run has its joules and seconds. No 2026 thesis measured
  cost or energy.
- **Estonian made visible.** Small models handle Estonian badly. The student
  sees and documents the bias instead of hiding it.
- **Easy to allow.** No paid account and no outside service, so the
  supervisor can permit it under the study regulations (§ 42).

## Support for every programme

1. **Thesis clinic, every two weeks** after the Tuesday session. Students
   bring a project, and we scope what can run locally, set up the checking
   and plan the AI-use statement.
2. **An AI-use statement drafted from the run log.** The usage record (model,
   time, energy, cost) becomes the thesis appendix. The student edits the
   draft rather than writing "reviewed and validated" from memory.
3. **Method kits from the 2026 theses:**
   - Cambieri's ladder (human only to delegate), for deciding how much to hand
     to AI.
   - Fua's seven green, yellow and red questions, for whether AI should touch
     the work at all.
   - Väli's bias cards, plus new cards for footprint and for Estonian.
4. **Interviews transcribed on the student's own Mac** with TalTech's Estonian Voxtral (6.8% word error rate on TalTech's benchmark), once it is measured on the M1.
5. **A local kit.** Ollama plus three or four models, the pool connection and
   the usage page, ready on a student laptop in about 10 minutes.
6. **Prototype templates.** A gallery, an archive site, a workshop tool and a
   3D viewer. The teacher builds each once, and students change them with
   local models on the 32 GB Mac or a lab PC.
7. **The 3D pipeline:** scan or photo, then cutout, mesh or splat, repair,
   and a print-ready file at the printer. Details below.
8. **A one-page brief for supervisors.** It covers what EKA's rules allow,
   what a good statement looks like, and what the course offers.

## The 3D pipeline

Most of the steps exist as experiments from the talk and
`plans/pool-3d.md`. A person checks the mesh before it is printed.

| Step | What happens | Runs on | Status |
| --- | --- | --- | --- |
| Capture | Artec Leo or Structure Sensor, or photos and phone video (RealityScan on the lab PCs; LingBot-Map v1 for camera poses from video) | lab, phone, lab PC | to confirm with the labs |
| Remove background | One photo becomes a cut-out PNG | tab, any laptop | pool job `cutout` |
| Photo to mesh | TripoSR, about 9 s at grid 256 | tab or 16 GB laptop | measured (`research/triposr-node.md`) |
| Photo to splats | TripoSplat, Gaussian splats | tab with WebGPU | plan (`plans/pool-3d.md` §11) |
| Landscape depth | Depth Anything v2 small, about 3 s a picture | tab | pool job `depth`, live |
| Repair | Scale in mm, remesh, make it closed and manifold, thicken walls, flat base (trimesh, manifold3d, which also runs in a tab) | laptop or tab | to build as pool job `repair` |
| Print-ready file | 3MF (STL for the older printers), sliced with the slicer's command-line tool and the lab's profiles | laptop or lab PC | to build as pool job `slice` |
| Print | Protolab B204 (free for students), 3D Lab C404, ceramics clay printers | lab, the technician checks | in use |

Details, licences and the eight questions for the labs are in
`research/scan-to-print.md`. On the RTX 4080, SPAR3D and TRELLIS v1 could
replace TripoSR (not run yet). A one-photo model invents the back and has no
real scale, so it suits "the machine form as raw material", not copying an
object.

## Sample projects by programme

Each line lists the 2026 theses it builds on and the machines it needs.

### Interaction Design (IxD, head Tanel Kärp)

- **A talking object without the cloud.** Arduino plus a vision model on a lab
  PC, with its energy shown live on the object. Builds on Tangible Interaction
  and Pogoretski. Needs a lab PC.
- **How we check AI.** A study of how students check output, using
  Cambieri's failure types (sanitize, hallucination, orphan threads) and the
  course's run logs. Any machine.
- **Pogoretski's refusal test, local.** The same prompts across local and
  paid models, in Estonian and English, with refusals and energy logged. A
  16 GB laptop and the pool.
- **Designing for a slow, wrong model.** Interaction patterns for a 9B model:
  waiting, uncertainty, showing limits (after Fua: "prototypes should also
  show limits"). A 16 GB laptop.

### SDSI (Service Design Strategies and Innovation, Jörn Frenzel, Viktor Bedö)

- **Interview analysis that stays at EKA.** A 27–35B model tags the
  transcripts, and a human coding is compared against it, with agreement
  measured. This fixes what Roscher and Fua left unchecked. A lab PC or a
  32 GB Mac.
- **Fua's sheet with "runs locally" as a green condition,** applied to one
  real Tallinn service (Strategy Centre, as with Veelmaa). Any machine.
- **A service blueprint with a cost per use.** Every AI step gets its
  measured joules, seconds and euros, set against a paid model. The pool.

### Sotsiaalne disain (Social Design, Daniel Kotsjuba)

- **A community pool.** Workshops in Võrumaa or an apartment association where
  the participants' own computers do the work, as a shared resource. Builds on
  Eks and Pilvet-Petrov. The pool.
- **Estonian proofreading, tested.** What local models get wrong against a
  human editor, from the theses' own "Tehisaru kasutamine" (use of AI)
  sentences. A 16 GB laptop.
- **Welfare technology from the user's side.** A screen-free device in the
  style of Hint-Rääk's Ekko, with its model on a local machine. A lab PC.

### Graafiline disain MA (Graphic Design, Sean Yendrys)

- **Printing the model's mistakes.** A riso series from FLUX klein built from
  its errors and its weak Estonian lettering. A 16 GB laptop or a lab PC.
- **A small model trained on one's own archive.** Authorship through small
  data (`research/small-data.md`; a LoRA test is planned on one Mac and one
  GeForce). A lab PC.
- **A publication on what models do to Estonian visual culture.** AI as a
  subject, in line with how the programme works. Any machine.

### Ringdisain (Circular Design, Maria Pukk)

- **AI's footprint as a material flow.** One semester of the class's machines
  measured: joules, hours, hardware age. A Shelly plug on a lab PC.
- **Old laptops back into use.** Retired EKA machines join the pool, and
  their output and energy are measured. The pool.
- **A digital product passport that works.** Hendrikson's sole-wear check,
  built with a vision model on a phone or laptop. A 16 GB laptop.
- **Scanned waste to new form.** Offcuts (Ruukki steel, car textiles) are
  scanned and sorted with a vision model, then shapes are proposed for
  printing or cutting. The scanner and a lab PC.

### Taidestuudium (Craft Studies, Juss Heinsalu)

- **The machine form as raw material.** Photo to mesh (TripoSR), printed, then
  cast or reworked by hand. Builds on Chow's moulds and Hellman's slip casting.
  A 16 GB laptop and the printers.
- **Scan, change, return.** A found object is scanned, varied by a model, and
  printed as a mould. The scanner, a lab PC and the printers.
- **A making diary.** Hand hours against machine seconds and Wh, kept through
  one piece. Any machine.
- **A model trained only on one workshop's collection.** Small data from
  ceramics or jewellery. A lab PC.

### Strategic Design and Technology (EADM, with TalTech)

- **AI in a life-cycle assessment.** The same task on all three tiers and a
  data centre, comparing energy, time and quality inside the product's LCA
  (course EAV8300). All tiers.
- **An industrial AI product as service and interface,** paired with their AI
  in Industry course (EMT0250). A lab PC.

### Disain ja rakenduskunst (closing) and the remaining students

The same craft projects as Taidestuudium. Kohv's passage on AI's water and
energy is the reading for the footprint projects.

## Before this can be promised

1. **Ask EKA IT about the lab PCs:** how many there are, install rights,
   outbound connections, student access, WSL2. Also confirm whether the "64"
   means 64 GB of RAM.
2. **Ask the lab** which scanner and printers it has, the materials, who
   operates them, and how files are handed in.
3. **Build the worker app on Windows,** then measure one page job, one
   picture job and one mesh job on an RTX 4080.
4. **On the 32 GB Mac,** do second runs, try OpenCode as the coding tool, and
   test Estonian quality in interview tagging.
5. **Talk to the programme heads,** IxD and SDSI first, then Social Design.

## Wider: a centre for the whole academy

There is talk of making the lab an AI, VR and 3D centre for all of EKA, not
only the course, and other schools are interested in the same setup. That is
a platform question, so it lives in `plans/` once the research is back:

- how universities and their IT departments share GPUs and AI machines
  (`research/compute-pools-it.md`);
- AI, VR and 3D centres at other schools (`research/ai-3d-centres.md`);
- the scan-to-print pipeline (`research/scan-to-print.md`).
