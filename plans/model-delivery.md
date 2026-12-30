---
status: building
---

# Model delivery: one list, one place

Goal: a person clicks Get and the model works. An administrator allows one address. We add a model by editing one entry.
Written 2026-12-30 from the code. Nothing here is built.

## Today: every way to get a model

| Model | In | Comes from | Checked by |
|---|---|---|---|
| Qwen 3.5 9B, Gemma 4 26B | app | Ollama's library | Ollama |
| Clef-flash | app | hf.co through Ollama, then remade with a context length | Ollama |
| Upscalers, Remove background | app | our R2, `/app/files/` | SHA-256 |
| ChilloutMix | app | our R2, **but the file is not there (404)**, and it needs `sd-cli` installed by hand | SHA-256 |
| Qwen 3.5 9B, Qwen 3 4B, Qwen 2.5 1.5B | browser | huggingface.co, plus graphics code from raw.githubusercontent.com | nothing of ours |
| Depth, upscaler | browser | our R2, `/app/files/` | SHA-256 |

Model facts are written in five places: `worker/src/models.js`, a built-in copy in `app/pool-core/src/core.rs`, a second
list in `worker/public/join.html`, `packages/models/models.json` here, and names in each `text.json`. Files go up in two
ways: `publish-weights.mjs`, or by hand when they are over about 300 MB.

## Proposal

1. **One list.** `models.json` in the pool repo: name, work, files with SHA-256, size, memory, licence, and what can run it
   (app, browser). The server, the app, the Join page and the studio all read it. The app's built-in copy is generated.
2. **One address.** Every file at `pool.visualia.space/models/`, from R2, named by its SHA-256. No Hugging Face, no GitHub,
   no Ollama library at download time.
3. **One command.** `node publish-model.mjs <name>`: fetches from the source named in the list, checks the SHA-256, uploads
   any size, and refuses to publish the list while a file on it is missing.
4. **One button.** Get, with progress, Stop and Remove, the same in the app and the browser.

Ollama stays as the engine for chat. Replacing it with an engine inside the app would remove the last separate install,
but it is a much larger job and is not part of this plan.

## Order

| Step | What | Done when |
|---|---|---|
| 1 | Take ChilloutMix off the list, or upload its file and drop the hand-installed helper | every model on the list can be downloaded |
| 2 | A test in CI that asks for every file on the live list | a missing file fails the build |
| 3 | One `models.json`, the other lists generated from it | adding a model changes one file |
| 4 | Browser models and their graphics code from our address (WebLLM takes its own URLs) | Join connects to `pool.visualia.space` only |
| 5 | Try Ollama pulling from our address: it can pull from other registries by host name. If that fails, download the file in the app and give it to Ollama | the app and Ollama need one address |
| 6 | Shorten the READMEs and the administrators' table to that one address | |

Steps 1 to 3 change no download for anyone. Step 5 is the uncertain one, so test it alone, on the smallest model.

## To check first

- **Licences.** Serving a model from our address is redistribution. Check each one, and keep the licence file beside it.
- **Cost.** Roughly 40 GB in R2 for today's list. Look up storage and request prices before step 4.
- **Models people already have** must keep working and not be downloaded twice.

## To decide

- ChilloutMix: remove it (recommended: its file is missing, it needs a second program, and its licence is unchecked), or finish it?
- May we host copies of the large chat models, or should those two stay on Ollama's library?

## Decided and built, 2026-12-30

- **One list** (`visualia-pool`, `worker/src/models.json`) for the server, the app and the Join page, and
  `check-models.mjs`, which asks the server for every file on it. CI runs it on every push.
- **ChilloutMix stays** (teacher: "I want that model"). Its file was missing from the server and is there since
  today. Licence read: a modified CreativeML OpenRAIL-M, redistribution allowed with the same terms, no commercial
  use of the model or its images, published images must name it (`NOTICE.md` in the pool repository). It still needs
  `sd-cli` installed by hand.
- **Copying the chat models to our server is off** until a school network needs it: 72.5 GB, and it needs a second
  address, because Ollama 0.40.26 refuses a file redirect to the same host name. The code is there and tested with one
  46 MB model (`publish-model.mjs`, `src/files.js`, `test/delivery-test.mjs`).
