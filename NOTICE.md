# What the MIT licence does not cover

`LICENSE` is MIT, held by "The Visualia authors". Copyright stays with each
author, and the git history shows who wrote what. The licence covers the code
and docs written for this repository. It does not cover everything in the
repository, and this file lists what it does not.

## A school's own material

`schools/<slug>/` holds a school's course material: plans, course texts in
`docs/sources/`, instructions and config. It belongs to the school and the
people who wrote it, and is published here so that the platform's choices can
be read next to the course they serve. Reusing it is a question for the
school. For EKA (`schools/eka/`), that is the Estonian Academy of Arts.

`schools/eka/docs/RIGHTS.md` is notes on what historical material students may
use. It is not legal advice and grants no rights.

## Pictures made by models

`apps/studio/public/visuals/` holds example pictures (`design/`, `estonia/`,
`germany/`), one folder per model that made them: dalle-mini, Stable
Diffusion 1.4 and 1.5, SD-Turbo, SDXL, SDXL-Lightning, DreamShaper 8,
Chilloutmix, FLUX.1 schnell, FLUX.2 dev, FLUX.2 klein 4B and 9B, Lucid Origin
and Phoenix 1.0. The prompts are in each `data.json`.

The pictures were made to compare models. They are not licensed under MIT.
Each model's licence or terms of use may set conditions on its output.
Check the model's own card before reusing a picture.

## Models

No model weights are in this repository. Models are fetched at run time, by
the pool app or a browser tab from their makers (Ollama, Hugging Face, a CDN),
or called through Cloudflare Workers AI and other providers. Each one stays
under its own licence and terms, as given on its model card. Some of them
limit commercial use, or exclude regions; Hunyuan3D, for example, excludes the
EU, which is why it is not used here. The model list is
`packages/models/models.json`.

## Third-party code

Libraries come from npm and crates.io and keep their own licences. They are
not copied into the repository: `node_modules/` and build output are
ignored.

## Student work

No student work is kept in git (`CLAUDE.md`). What students make in the studio
belongs to them.

## What was checked

On 2026-11-28 the tracked files were checked for fonts, model weights
(`.onnx`, `.gguf`), WebAssembly and vendored code. None were found, apart from
the pictures above. If something third-party is added later, give it a
`LICENSE-*` file beside it and a line here.
