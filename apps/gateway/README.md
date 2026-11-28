# gateway

The course AI gateway: a Worker in front of Cloudflare AI Gateway with
per-student identity, budgets and routing (Clef-flash), writing every call to
the usage record (D1), plus the dashboard. See `schools/eka/docs/INFRA.md` (The shape, Measuring).

## Agent tools: OpenCode, Codex, Claude Code and others

Coding agents can use the course models through the gateway with a course key.
Every call they make is one usage row, like any other call, so it counts for
the person whose key it is. Three formats, all on `https://gw.visualia.space`:

| Endpoint | Format | For |
| --- | --- | --- |
| `POST /v1/chat/completions` | OpenAI chat | OpenCode, Cursor, Copilot (bring your own key), anything OpenAI-compatible |
| `POST /v1/responses` | OpenAI Responses | Codex CLI |
| `POST /v1/messages` | Anthropic Messages | Claude Code |
| `POST /v1/messages/count_tokens` | Anthropic | Claude Code's context count (an estimate, no model call, no row) |
| `GET /v1/models` | OpenAI list | model pickers: the default model and the pool's chat models |

The key goes in `Authorization: Bearer <key>` or `x-api-key: <key>`. Model
names are the course's: `@cf/deepseek-ai/deepseek-v4.1-flash-1017` (the
default), or `pool/<name>` for a computer in the pool (`pool/gemma4-26b`). A
turn with tools on a pool model goes only to a computer whose app takes tools.
The translation is in `src/dialects.js`, the tests in `test/dialects-test.mjs`.

### OpenCode

`opencode.json` in the project (or `~/.config/opencode/opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "visualia": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Visualia",
      "options": { "baseURL": "https://gw.visualia.space/v1", "apiKey": "{env:VISUALIA_KEY}" },
      "models": {
        "@cf/deepseek-ai/deepseek-v4.1-flash-1017": { "name": "DeepSeek V4.1 Flash" },
        "pool/gemma4-26b": { "name": "Gemma 4 26B (pool)" }
      }
    }
  },
  "model": "visualia/@cf/deepseek-ai/deepseek-v4.1-flash-1017"
}
```

Cursor and Copilot take the same base URL and key as an OpenAI-compatible
provider. Cursor sends the requests from its own servers (not tried here), so it can only
reach the public gateway, not a local one.

### Codex CLI

`~/.codex/config.toml` (Codex 0.172 speaks only the Responses format, `wire_api = "chat"` was removed):

```toml
model = "@cf/deepseek-ai/deepseek-v4.1-flash-1017"
model_provider = "visualia"

[model_providers.visualia]
name = "Visualia"
base_url = "https://gw.visualia.space/v1"
env_key = "VISUALIA_KEY"
wire_api = "responses"
```

Then `export VISUALIA_KEY=ABCD-EFGH` and `codex`. Codex sends the whole
conversation each turn, so nothing is kept between calls here
(`previous_response_id` is refused). Codex warns that it has no metadata for
the model name, which is expected. Its `web_search` tool is dropped (the
gateway can't search), its grouped tools (`namespace`) and freeform tools
(`custom`, such as `apply_patch`) are passed on as plain functions.

### Claude Code

```sh
export ANTHROPIC_BASE_URL=https://gw.visualia.space
export ANTHROPIC_AUTH_TOKEN=ABCD-EFGH        # the course key
export ANTHROPIC_MODEL=@cf/deepseek-ai/deepseek-v4.1-flash-1017
export ANTHROPIC_DEFAULT_HAIKU_MODEL=@cf/deepseek-ai/deepseek-v4.1-flash-1017
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
export CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1
export CLAUDE_CODE_ATTRIBUTION_HEADER=0     # keeps the system prompt the same each turn, so the model's cache hits
claude
```

A `claude-*` name (Claude Code's own defaults and the opus, sonnet and haiku
aliases) becomes a course model: the first key of the `CLAUDE_MODELS` var (JSON,
for example `{"haiku": "pool/gemma4-26b", "default": "@cf/..."}`) found in the
name, else `default`, else `DEFAULT_MODEL`. Any other name is used as it is.
Claude Code prints `[claude-code:unrecognized_model]` for a course model name
and carries on. Anthropic doesn't support Claude Code with other companies'
models: it works, but the prompts are written for Claude.

Checked 2026-11-28: the AI SDK (`@ai-sdk/openai-compatible`, what OpenCode
uses, `@ai-sdk/openai` Responses, `@ai-sdk/anthropic`), the `openai` and
`@anthropic-ai/sdk` libraries and Claude Code 2.1.280 against `wrangler dev`
with the default model, each through a tool call and its answer. Codex 0.172 on
the M1 against the gateway code with a stand-in model.
