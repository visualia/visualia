// visualia gateway: every model call goes through here.
// POST /v1/chat/completions  OpenAI-compatible; Bearer <course key> (or x-api-key); `stream: true` supported
// POST /v1/responses         OpenAI Responses API (Codex CLI), over the same chat call (dialects.js)
// POST /v1/messages          Anthropic Messages API (Claude Code), the same; /v1/messages/count_tokens an estimate
// GET  /v1/models            the chat models a key can name (OpenAI's list shape)
// POST /v1/decide            typed decisions (Clef-flash); images allowed
// POST /v1/images            { prompt, size, model?, references? } -> { data: [{ b64_json }] } (FLUX.2 klein 4B, else 9B, unless a model is named; pool/<name> on the pool)
// POST /v1/upscale           { image, model? } -> { data: [{ b64_json }] } (Real-ESRGAN on the pool, or FLUX.2 klein 9B redrawing)
// GET  /usage               last rows; Bearer <teacher key>
// GET  /v1/jobs             the job kinds and the models that serve them (packages/models), no key
// GET  /v1/pool/status      what the caller's school pool is doing now, no people or prompts; Bearer <course key>
// Models `pool/<name>` go to a classmate's computer through the pool
// (apps/pool, plans/pool.md), else to the cloud; see poolChat below.
// Trusted entrypoint (service bindings only, never the internet): `Trusted`
// takes the person and project from x-visualia-person / x-visualia-project;
// GET /v1/pool/status there too (the studio's Overview).
// See plans/walking-skeleton.md, plans/studio-core.md.

import { WorkerEntrypoint, waitUntil } from 'cloudflare:workers';
import { costUsd } from './prices.js';
import { KLEIN_UPSCALE } from '../../../packages/prompts/index.js';
import {
  normaliser, completionOf, translate, responsesToChat, responseOf, responsesStream,
  messagesToChat, messageOf, messagesStream, countTokens,
} from './dialects.js';
import { registry } from '../../../packages/models/jobs.js';

// The pool's sign-in (service binding GATEWAY, entrypoint ForPool): the pool keeps
// no data of its own, so it asks here who a course key belongs to.
export class ForPool extends WorkerEntrypoint {
  async signIn(key) {
    const who = await personByKey(this.env, String(key ?? ''));
    return who ? { person: who.person_id, school: who.school_id } : null;
  }
  // The person still holds a key that isn't revoked: revoking a key stops their worker at its next connect.
  async person(id) {
    const row = await this.env.DB.prepare(
      `SELECT p.id AS person, p.school_id AS school FROM people p
        WHERE p.id = ? AND EXISTS (SELECT 1 FROM keys k WHERE k.person_id = p.id AND k.revoked_at IS NULL)`,
    ).bind(String(id ?? '')).first();
    return row ?? null;
  }
}

// Reachable only through a service binding with `entrypoint: "Trusted"`, so the
// caller (the studio) has already authenticated the person.
export class Trusted extends WorkerEntrypoint {
  async fetch(request) {
    const person = request.headers.get('x-visualia-person');
    const who = person
      ? await this.env.DB.prepare('SELECT id AS person_id, school_id, role FROM people WHERE id = ?').bind(person).first()
      : null;
    if (!who) return json({ error: 'unknown person' }, 401);
    who.project_id = request.headers.get('x-visualia-project');
    const path = new URL(request.url).pathname;
    // The studio's Overview page polls this for the signed-in person's school.
    if (path === '/v1/pool/status' && request.method === 'GET') return poolStatusOf(this.env, who.school_id);
    if (path === '/v1/decide') return decide(request, this.env, who);
    if (path === '/v1/images') return lasting(images(request, this.env, who));
    if (path === '/v1/upscale') return lasting(upscale(request, this.env, who));
    if (path === '/v1/cutout') return lasting(cutout(request, this.env, who));
    if (path === '/v1/depth') return lasting(depth(request, this.env, who));
    return chat(request, this.env, this.ctx, who);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/v1/chat/completions' && request.method === 'POST') {
        return await chat(request, env, ctx);
      }
      if (url.pathname === '/v1/responses' && request.method === 'POST') {
        return await responses(request, env, ctx);
      }
      if (url.pathname === '/v1/messages' && request.method === 'POST') {
        return await messages(request, env, ctx);
      }
      if (url.pathname === '/v1/messages/count_tokens' && request.method === 'POST') {
        return await tokens(request, env);
      }
      if (url.pathname === '/v1/models' && request.method === 'GET') {
        return await models(request, env);
      }
      if (url.pathname === '/v1/decide' && request.method === 'POST') {
        return await decide(request, env);
      }
      if (url.pathname === '/v1/images' && request.method === 'POST') {
        return await lasting(images(request, env));
      }
      if (url.pathname === '/v1/upscale' && request.method === 'POST') {
        return await lasting(upscale(request, env));
      }
      if (url.pathname === '/v1/cutout' && request.method === 'POST') {
        return await lasting(cutout(request, env));
      }
      if (url.pathname === '/v1/depth' && request.method === 'POST') {
        return await lasting(depth(request, env));
      }
      if (url.pathname === '/usage' && request.method === 'GET') {
        return await usage(request, env);
      }
      if (url.pathname === '/v1/jobs' && request.method === 'GET') {
        return new Response(JSON.stringify(registry(), null, 2), {
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' },
        });
      }
      if (url.pathname === '/v1/pool/status' && request.method === 'GET') {
        return await poolStatus(request, env);
      }
      return json({ error: 'not found' }, 404);
    } catch (err) {
      return json({ error: 'gateway error', detail: String(err?.message ?? err) }, 500);
    }
  },
};

// Options passed through to the model; anything else in the body is ignored.
const PASS = [
  'max_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'stop', 'seed',
  'response_format', 'tools', 'tool_choice', 'parallel_tool_calls', 'reasoning_effort', 'chat_template_kwargs',
];

// The person behind the request's key, else a Response (401, or 429 after many failures).
async function authorise(request, env) {
  const who = await identify(request, env);
  if (who) return who;
  // Rate-limit failed keys per address, so keys can't be guessed by brute force.
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (!(await env.KEY_LIMIT.limit({ key: ip })).success) return json({ error: 'too many attempts' }, 429);
  return json({ error: 'invalid or missing course key' }, 401);
}

async function chat(request, env, ctx, trusted = null) {
  const who = trusted ?? (await authorise(request, env));
  if (who instanceof Response) return who;
  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.messages)) {
    return json({ error: 'body must be JSON with a messages array' }, 400);
  }
  return complete(env, ctx, who, body, request.signal);
}

// One chat call, recorded: the OpenAI chat body in, an OpenAI answer (JSON, or
// chat.completion.chunk events) out. The other dialects come through here too.
// `signal`: the caller stopped or left; the output stream alone doesn't always tell.
async function complete(env, ctx, who, body, signal) {
  const model = body.model || env.DEFAULT_MODEL;
  const input = { messages: body.messages };
  for (const k of PASS) if (body[k] !== undefined) input[k] = body[k];
  const stream = body.stream === true;
  if (stream) {
    input.stream = true;
    input.stream_options = { include_usage: true };
  }
  const gateway = {
    gateway: {
      id: env.AI_GATEWAY_ID,
      metadata: { school: who.school_id, person: who.person_id, ...(who.project_id ? { project: who.project_id } : {}) },
    },
  };

  if (model.startsWith('pool/')) {
    const { chat: allowed } = await poolModels(env);
    if (!allowed.has(model)) return json({ error: `unknown pool model; these exist: ${[...allowed].join(', ')}` }, 400);
    return poolChat(env, ctx, who, model, input, stream, gateway, signal);
  }

  // Other companies' models from Cloudflare's catalog (`<author>/<model>`, no
  // `@cf/`) bill the account's credits per call: only the judges in JUDGES,
  // without streaming (Claude streams in its own event shape).
  const judge = JUDGES[model];
  if (!judge && !model.startsWith('@') && model.includes('/')) {
    return json({ error: `catalog models here are only the judges: ${Object.keys(JUDGES).join(', ')}` }, 400);
  }
  if (judge && stream) return json({ error: 'the judge models answer without streaming' }, 400);

  const started = Date.now();
  let result;
  try {
    result = await lasting(env.AI.run(model, judge?.anthropic ? toAnthropic(input) : input, gateway));
  } catch (err) {
    const error = String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, error, streamed: stream });
    // A rate limit says so (429), so the studio can fall back to another model.
    return json({ error: 'model call failed', detail: error }, /\b429\b|rate.?limit|too many requests|capacity/i.test(error) ? 429 : 502);
  }

  if (!stream) {
    await lasting(record(env, who, model, readUsage(result), { latency: Date.now() - started, streamed: false }));
    return json(toOpenAI(model, result));
  }

  // Streaming: each event becomes an OpenAI chunk (normaliser, dialects.js);
  // watch them for the first token and the latest usage, and record the row
  // exactly once: when the stream ends, or when the client disconnects (cost so far is real).
  let firstToken = null;
  let usage = {};
  let buffer = '';
  let recorded = false;
  // Workers AI puts a small usage on every chunk and the totals only on the
  // last one; a stream cut before it would be logged as ~1 token. Count the
  // pieces as a floor and mark a stream without its end as an error.
  let pieces = 0, ended = false;
  const decoder = new TextDecoder();
  const shape = normaliser(model);
  const finish = (error) => {
    if (recorded) return;
    recorded = true;
    if (!ended) usage = { ...usage, tokens_out: Math.max(usage.tokens_out ?? 0, pieces) };
    ctx.waitUntil(record(env, who, model, usage, {
      latency: Date.now() - started, firstToken, streamed: true,
      error: error ?? (!ended ? 'stream ended before its last chunk' : usage.tokens_out == null ? 'stream ended without usage' : null),
    }));
  };
  // The text to send on for a piece of the model's stream.
  const scan = (chunk) => {
    buffer += chunk;
    let out = '';
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line.startsWith(':')) { out += `${line}\n\n`; continue; }
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') {
        ended = true;
        for (const c of shape.done()) out += `data: ${JSON.stringify(c)}\n\n`;
        out += 'data: [DONE]\n\n';
        continue;
      }
      let event;
      try { event = JSON.parse(payload); } catch { continue; }
      for (const c of shape.chunk(event)) out += `data: ${JSON.stringify(c)}\n\n`;
      const d = event.choices?.[0]?.delta;
      if (d?.content || d?.tool_calls || event.response) pieces++;
      if (event.choices?.[0]?.finish_reason) ended = true;
      // A tool call's first fragment counts as the first token too (OpenAI or native shape).
      if (firstToken == null && (event.choices?.[0]?.delta?.content || event.choices?.[0]?.delta?.tool_calls || event.response || event.tool_calls)) {
        firstToken = Date.now() - started;
      }
      if (event.usage) usage = readUsage(event);
    }
    return out;
  };
  const reader = result.getReader();
  signal?.addEventListener('abort', () => { finish('client disconnected'); reader.cancel().catch(() => {}); });
  const out = new ReadableStream({
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            const rest = scan(`${decoder.decode()}\n`);
            if (rest) controller.enqueue(encoder.encode(rest));
            finish(null);
            controller.close();
            return;
          }
          const text = scan(decoder.decode(value, { stream: true }));
          if (text) { controller.enqueue(encoder.encode(text)); return; }
        }
      } catch (err) {
        finish(String(err?.message ?? err));
        controller.error(err);
      }
    },
    cancel(reason) {
      finish('client disconnected');
      return reader.cancel(reason);
    },
  });
  return new Response(out, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
  });
}

// ---- judges: strong vision models from the catalog, for evals ------------------
// POST /v1/chat/completions { model: 'google/gemini-3.8-flash', messages: [{ role: 'user',
//   content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: data URL or https URL } }] }] }
//   -> an OpenAI chat.completion, recorded like any call (prices in prices.js).
// Gemini takes that shape as it is. Claude through the binding takes only its
// own (Anthropic Messages): an `image_url` part fails with "Input tag 'image_url'
// found using 'type' does not match" (7003), and the answer is { content: [{ text }] };
// both are translated here (checked through the REST API, 2026-11-16).
// Gemini thinks before answering and the thinking counts against max_tokens:
// 200 left 7 words of answer. Give it room, or `reasoning_effort: 'low'`.
const JUDGES = {
  'google/gemini-3.8-flash': {},
  'anthropic/claude-sonnet-5.5': { anthropic: true },
};

// OpenAI-shaped messages to Anthropic's: system messages become `system`,
// image_url parts become image blocks (base64 from a data URL, else a URL).
// max_tokens is required there; temperature passes, other options do not.
function toAnthropic(input) {
  const text = (c) => (typeof c === 'string' ? c : c.map((p) => p.text ?? '').join('\n'));
  const part = (p) => {
    if (p.type !== 'image_url') return p.type === 'text' ? { type: 'text', text: p.text } : p;
    const url = p.image_url?.url ?? p.image_url;
    const data = /^data:(image\/[a-z]+);base64,(.*)$/s.exec(url);
    return { type: 'image', source: data ? { type: 'base64', media_type: data[1], data: data[2] } : { type: 'url', url } };
  };
  const system = input.messages.filter((m) => m.role === 'system').map((m) => text(m.content)).join('\n\n');
  return {
    messages: input.messages.filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : m.content.map(part) })),
    max_tokens: input.max_tokens ?? input.max_completion_tokens ?? 1024,
    ...(system ? { system } : {}),
    ...(input.temperature != null ? { temperature: input.temperature } : {}),
  };
}

// ---- decisions: a decision model answers typed questions with probabilities ----
// POST /v1/decide { state, questions, model? } -> { answers, model, usage }
// Default: Clef-flash on a classmate's computer through the pool (free,
// measured; it loads when asked), else Workers AI.
const DECIDE_POOL = 'pool/clef-flash';
const DECIDE_CLOUD = '@cf/cloudflare/clef-flash';

async function decide(request, env, trusted = null) {
  const who = trusted ?? (await identify(request, env));
  if (!who) return json({ error: 'invalid or missing course key' }, 401);
  const body = await request.json().catch(() => null);
  if (!body?.state || !body?.questions) return json({ error: 'state and questions are needed' }, 400);

  // Pool workers run Clef on llama.cpp without the vision encoder: pictures go to the cloud.
  const pics = Array.isArray(body.images) && body.images.length ? { images: body.images.slice(0, 4) } : {};
  const tries = body.model ? [body.model] : pics.images ? [DECIDE_CLOUD] : [DECIDE_POOL, DECIDE_CLOUD];
  let lastError = null;
  for (const model of tries) {
    const started = Date.now();
    let servedBy = null, servedKind = null;
    try {
      let result;
      if (model.startsWith('pool/')) {
        const res = await env.POOL.fetch('https://pool/decide', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-visualia-school': who.school_id },
          body: JSON.stringify({ model: model.slice('pool/'.length), state: String(body.state), questions: body.questions }),
        });
        result = await res.json().catch(() => ({}));
        // No worker with the model: the cloud, without a failed row.
        if (res.status === 503 && !body.model) continue;
        if (!res.ok) throw new Error(`pool ${res.status}: ${result.error ?? ''}`);
        servedBy = result.served_by;
        servedKind = result.kind;
      } else {
        result = await env.AI.run(model, { state: body.state, questions: body.questions, ...pics }, {
          gateway: { id: env.AI_GATEWAY_ID, metadata: { school: who.school_id, person: who.person_id } },
        });
      }
      const u = result.usage ?? {};
      await record(env, who, model, {
        tokens_in: u.input_tokens ?? u.prompt_tokens ?? null, tokens_out: 0, neurons: u.neurons ?? null,
        ...energyOf(u),
      }, { latency: Date.now() - started, streamed: false, servedBy, servedKind });
      return json({ answers: result.answers, model, usage: u });
    } catch (err) {
      lastError = String(err?.message ?? err);
      await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error: lastError });
    }
  }
  return json({ error: 'decision failed', detail: lastError }, 502);
}

// ---- images: text to image, OpenAI-ish ----------------------------------------
// POST /v1/images { prompt, size: '1024x1024', model?, references? } -> { data: [{ b64_json }], model, size, usage }
// `model` is a short name from IMAGE_MODELS, so a page or an eval can compare
// models with one call each. Without one, IMAGE_TRIES in order: the next is
// tried when one fails (klein 9B answered "3043: Internal server error" about
// 1 call in 3 on 2026-11-09). Input shapes:
//   multipart  FLUX.2 on Workers AI (prompt, width, height as a form)
//   json       the Leonardo models (prompt, width, height, num_steps)
//   schnell    FLUX.1 schnell (prompt and steps only, always 1024x1024)
//   catalog    other companies' models through Cloudflare's catalog, each with
//              its own fields (`fields`); they need AI Gateway credits
//              (unified billing) and fail with "2021" until there are some
// Answers come back as { image: base64 }, raw bytes, a stream or a URL; all
// become base64. Cost: `neurons(w, h)` for Workers AI models, `usd` for catalog
// ones, from the pricing pages (checked 2026-11-09); none where no price is
// published (flux-2-dev's steps, Recraft, Nano Banana), so the row reads unknown.
const TILES = (w, h) => Math.ceil(w / 512) * Math.ceil(h / 512);
const MP = (w, h) => Math.max(1, Math.ceil((w * h) / (1024 * 1024)));
// The nearest aspect ratio a catalog model takes, as "w:h".
const RATIOS = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16'];
const ratio = (w, h) => RATIOS.reduce((a, r) => {
  const [x, y] = r.split(':').map(Number);
  const [ax, ay] = a.split(':').map(Number);
  return Math.abs(Math.log((x / y) / (w / h))) < Math.abs(Math.log((ax / ay) / (w / h))) ? r : a;
});
const IMAGE_MODELS = {
  // 26.05 neurons per output 512x512 tile: a 1024x1024 picture about $0.0011.
  'flux-2-klein-4b': { id: '@cf/black-forest-labs/flux-2-klein-4b', input: 'multipart', neurons: (w, h) => TILES(w, h) * 26.05 },
  // 1363.64 neurons for the first megapixel, even a small picture (about $0.015), 181.82 for each more.
  'flux-2-klein-9b': { id: '@cf/black-forest-labs/flux-2-klein-9b', input: 'multipart', neurons: (w, h) => KLEIN9_NEURONS(w, h) },
  // Priced per output tile per step (37.5 neurons), so the steps are set here: 20, about $0.033 at 1024x1024.
  'flux-2-dev': { id: '@cf/black-forest-labs/flux-2-dev', input: 'multipart', steps: 20, neurons: (w, h) => TILES(w, h) * 37.5 * 20 },
  'flux-1-schnell': { id: '@cf/black-forest-labs/flux-1-schnell', input: 'schnell', steps: 4, neurons: (w, h) => TILES(w, h) * 4.8 + 4 * 9.6 },
  'phoenix-1.0': { id: '@cf/leonardo/phoenix-1.0', input: 'json', steps: 25, neurons: (w, h) => TILES(w, h) * 530 + 25 * 10 },
  'lucid-origin': { id: '@cf/leonardo/lucid-origin', input: 'json', steps: 25, neurons: (w, h) => TILES(w, h) * 636 + 25 * 12 },
  // Other companies' models, cheapest first (research/models-2026-10.md).
  // `refs`: the field that takes reference pictures (see REFERENCES below).
  'p-image': { id: 'pruna/p-image', input: 'catalog', usd: () => 0.005, fields: (w, h) => ({ aspect_ratio: 'custom', width: w, height: h }) },
  'recraft-v4.1-flash': { id: 'recraft/recraftv4-1-flash', input: 'catalog', fields: (w, h) => ({ size: ratio(w, h) }) },
  'flux-3-image-klein': {
    id: 'black-forest-labs/flux-3-image-klein', input: 'catalog', usd: (w, h) => 0.009 + 0.001667 * (MP(w, h) - 1), fields: () => ({ resolution: '1k' }),
    refs: { field: 'images', max: 10, urls: true },
  },
  'nano-banana-2-lite': {
    id: 'google/nano-banana-2-lite', input: 'catalog', fields: (w, h) => ({ aspect_ratio: ratio(w, h), resolution: '1K' }),
    refs: { field: 'image_input', max: 3 },
  },
  // The strong ones, added 2026-11-16 and each called once through the REST API
  // that day (all answered; costs from the pricing pages, the catalog reports none).
  'flux-2-pro-preview': {
    id: 'black-forest-labs/flux-2-pro-preview', input: 'catalog', fields: (w, h) => ({ width: w, height: h }),
    // $0.03 the first megapixel, $0.015 each more; references $0.015 a megapixel, counted as one each.
    usd: (w, h, refs = 0) => 0.03 + 0.015 * (MP(w, h) - 1) + 0.015 * refs,
    refs: { field: 'input_images', max: 8 },
  },
  'qwen-image-3.0-pro': {
    id: 'alibaba/qwen-image-3.0-pro', input: 'catalog', usd: () => 0.04, fields: (w, h) => ({ size: `${w}x${h}` }), // no references
  },
  'seedream-5-pro': {
    // At least 921,600 pixels ("Total pixels must be between 921600 and 4194304"):
    // 1024x768 is sent as 1120x832.
    id: 'bytedance/seedream-5-pro', input: 'catalog', fields: (w, h) => ({ size: atLeast(w, h, 921600), watermark: false }),
    usd: (w, h, refs = 0) => 0.045 + 0.03 * refs,
    refs: { field: 'image', max: 10 },
  },
  'grok-imagine-image-quality': {
    // xAI refuses URL answers for zero-data-retention accounts, as ours is:
    // the picture must come back as base64 (the catalog still hands over a URL).
    id: 'xai/grok-imagine-image-quality', input: 'catalog',
    fields: (w, h) => ({ aspect_ratio: ratio(w, h), resolution: '1k', quality: 'high', response_format: 'b64_json' }),
    usd: (w, h, refs = 0) => 0.05 + 0.01 * refs,
    refs: { field: 'images', max: 10, wrap: (url) => ({ url }) },
  },
  'gpt-image-2': {
    // Size: sides multiples of 16 and at least 655,360 pixels, so a small one is
    // scaled up. Priced in tokens ($30 per million picture tokens) that the answer
    // does not report: no price recorded. "medium": "high" costs about 4x.
    id: 'openai/gpt-image-2', input: 'catalog', fields: (w, h) => ({ size: atLeast(w, h, 655360), quality: 'medium' }),
    refs: { field: 'images', max: 16, base64: true },
  },
  'nano-banana-pro': {
    // $120 per million output tokens; a 1K picture is 1,120 tokens (Google's count): about $0.134.
    id: 'google/nano-banana-pro', input: 'catalog', usd: () => 0.134, fields: (w, h) => ({ aspect_ratio: ratio(w, h), image_size: '1K' }),
    refs: { field: 'image_input', max: 3 },
  },
};
// "WxH" scaled up to at least `min` pixels, sides multiples of 16.
const atLeast = (w, h, min) => {
  const k = Math.max(1, Math.sqrt(min / (w * h)));
  return `${Math.ceil((w * k) / 16) * 16}x${Math.ceil((h * k) / 16) * 16}`;
};
// Reference pictures: POST /v1/images { ..., references: [base64, data: URL or
// https URL] } for a model with `refs`. Each catalog model takes them in its own
// field and form (schemas and calls, 2026-11-16):
//   nano-banana-2-lite, nano-banana-pro  image_input: [data URL or URL], at most 3 (a data URL answered)
//   flux-2-pro-preview  input_images: [data URL or https URL], at most 8 (its schema says both)
//   seedream-5-pro      image: [string], at most 10
//   grok-imagine-...    images: [{ url }], at most 10
//   gpt-image-2         images: [base64 or data URL], at most 16, no URLs: a URL is fetched here
//   flux-3-image-klein  images: [https URL], at most 10: a data URL fails
//                       ("Validation error at images[0]: Must be an HTTP(S) URL")
//   qwen-image-3.0-pro  none
// Raw base64 becomes a data URL; the Workers AI models (FLUX.2 on a form) take none here.
async function references(m, list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.some((r) => typeof r !== 'string' || !r)) throw new Error('references must be a list of pictures (base64, data URLs or https URLs)');
  if (!list.length) return [];
  if (!m.refs) throw new Error('this model takes no reference pictures');
  if (list.length > m.refs.max) throw new Error(`this model takes at most ${m.refs.max} reference pictures`);
  return Promise.all(list.map(async (r) => {
    if (/^https:\/\//.test(r)) {
      if (!m.refs.base64) return r;
      const res = await fetch(r);
      if (!res.ok) throw new Error(`a reference picture could not be fetched (${res.status})`);
      return `data:${res.headers.get('content-type') ?? 'image/png'};base64,${toBase64(new Uint8Array(await res.arrayBuffer()))}`;
    }
    if (m.refs.urls) throw new Error('this model takes reference pictures as https URLs only');
    if (r.startsWith('data:image/')) return r;
    // JPEG base64 starts "/9j/", WebP "UklGR"; else PNG.
    return `data:image/${r.startsWith('/9j/') ? 'jpeg' : r.startsWith('UklGR') ? 'webp' : 'png'};base64,${r}`;
  }));
}
const KLEIN9_NEURONS = (w, h, inputs = 0) => 1363.64 + 181.82 * (MP(w, h) - 1) + 181.82 * inputs;
const IMAGE_TRIES = ['flux-2-klein-4b', 'flux-2-klein-9b'];
// Picture models on a computer in the pool (Stable Diffusion in the Visualia
// Pool app): the entries with `image` on the app's model list, as pool/<name>.
const POOL_IMAGE_PROMPT = 1000; // characters, as apps/pool IMAGE_PROMPT

async function images(request, env, trusted = null) {
  const who = trusted ?? (await identify(request, env));
  if (!who) return json({ error: 'invalid or missing course key' }, 401);
  const body = await request.json().catch(() => null);
  const prompt = String(body?.prompt ?? '').trim().slice(0, 2000);
  if (!prompt) return json({ error: 'a prompt is needed' }, 400);
  const tries = body.model ? [String(body.model).replace(/^@cf\/[^/]+\//, '')] : IMAGE_TRIES;
  const { image: POOL_IMAGE_MODELS } = await poolModels(env);
  if (POOL_IMAGE_MODELS.includes(tries[0])) return drawInPool(env, who, tries[0], prompt, body.size, body.seed, request.signal);
  if (!IMAGE_MODELS[tries[0]]) return json({ error: `model is one of ${[...Object.keys(IMAGE_MODELS), ...POOL_IMAGE_MODELS].join(', ')}` }, 400);
  let refs;
  try {
    refs = await references(IMAGE_MODELS[tries[0]], body.references);
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 400);
  }
  let error;
  for (const name of tries) {
    const answer = await drawWith(env, who, IMAGE_MODELS[name], prompt, body.size, refs);
    if (request.signal.aborted) break; // stopped: no second model
    if (answer.data) return json(answer);
    error = answer.error;
  }
  return json({ error: 'image failed', detail: error }, 502);
}

// One model, one picture; the usage row is written either way.
async function drawWith(env, who, m, prompt, size, refs = []) {
  // Sides between 256 and 1024, multiples of 16 (FLUX.1 schnell is always 1024x1024).
  let [w, h] = String(size ?? '1024x1024').split('x').map((n) => Math.min(1024, Math.max(256, Math.round((Number(n) || 1024) / 16) * 16)));
  if (m.input === 'schnell') [w, h] = [1024, 1024];
  const model = m.id;
  const started = Date.now();
  try {
    let input;
    if (m.input === 'multipart') {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', String(w));
      form.append('height', String(h));
      if (m.steps) form.append('steps', String(m.steps));
      const multipart = new Response(form);
      input = { multipart: { body: multipart.body, contentType: multipart.headers.get('content-type') } };
    } else if (m.input === 'schnell') input = { prompt, steps: m.steps };
    else if (m.input === 'json') input = { prompt, width: w, height: h, num_steps: m.steps };
    else {
      input = { prompt, ...m.fields(w, h) };
      if (refs.length) input[m.refs.field] = m.refs.wrap ? refs.map(m.refs.wrap) : refs;
    }
    // Workers AI's own models not through AI Gateway: it refuses a streamed
    // form and loses the fields of a buffered one (2026-10-22). Catalog models
    // only exist through it.
    const opts = m.input === 'catalog' ? { gateway: { id: env.AI_GATEWAY_ID, metadata: { school: who.school_id, person: who.person_id } } } : undefined;
    const image = await base64Of(await env.AI.run(model, input, opts));
    if (!image) throw new Error('no image in the answer');
    const usage = { neurons: m.neurons?.(w, h) ?? null, cost_usd: m.usd?.(w, h, refs.length) ?? null };
    await record(env, who, model, usage, { latency: Date.now() - started, streamed: false });
    return { created: Math.floor(Date.now() / 1000), model, size: `${w}x${h}`, data: [{ b64_json: image }], usage };
  } catch (err) {
    const error = String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error });
    return { error };
  }
}

// A picture from a computer in the pool, the prompt as typed. The pool fits the
// size to the model (sides in multiples of 64, at most its own side) and says
// what it drew. No computer online: 503, nothing in the cloud instead (the
// person picked this model). Recorded like upscaling: $0, energy, served by.
async function drawInPool(env, who, model, prompt, size, seed, signal) {
  if (prompt.length > POOL_IMAGE_PROMPT) return json({ error: `the prompt is too long for this model (at most ${POOL_IMAGE_PROMPT} characters)` }, 413);
  const [width, height] = String(size ?? '').split('x').map(Number);
  const started = Date.now();
  const name = model.slice('pool/'.length);
  // The school's negative prompt, when its teacher changed it; else the model list's.
  const negative = await schoolPrompt(env, who.school_id, `pool-negative-${name}`);
  try {
    const res = await env.POOL.fetch('https://pool/image', {
      method: 'POST', signal: stopWith(signal),
      headers: { 'content-type': 'application/json', 'x-visualia-school': who.school_id },
      body: JSON.stringify({ model: name, prompt, width, height, ...(Number.isInteger(seed) ? { seed } : {}), ...(negative != null ? { negative } : {}) }),
    });
    const result = await res.json().catch(() => ({}));
    if (res.status === 503) return json({ error: 'no computer in the pool can draw this right now' }, 503);
    if (!res.ok) throw new Error(`pool ${res.status}: ${result.error ?? ''}`);
    await record(env, who, model, energyOf(result.usage), {
      latency: Date.now() - started, streamed: false, servedBy: result.served_by, servedKind: result.kind,
    });
    return json({
      created: Math.floor(Date.now() / 1000), model, size: `${result.width}x${result.height}`,
      data: [{ b64_json: result.image }], usage: result.usage ?? {}, served_by: result.served_by,
    });
  } catch (err) {
    const error = signal.aborted ? STOPPED : String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error });
    return json({ error: 'image failed', detail: error }, 502);
  }
}

// An image model's answer as base64: { image } (base64, or a URL for some
// catalog models), { data: [{ b64_json }] }, raw bytes, or a stream of them.
// Catalog models wrap it once more: { state, result: { image: URL } } (2026-11-16).
async function base64Of(result) {
  if (!result) return null;
  if (result.result && typeof result.result === 'object' && !(result instanceof ReadableStream)) result = result.result;
  const text = result.image ?? result.data?.[0]?.b64_json ?? result.images?.[0] ?? result.output?.[0] ?? null;
  if (typeof text === 'string') {
    if (!/^https?:\/\//.test(text)) return text.replace(/^data:image\/[a-z]+;base64,/, '');
    const res = await fetch(text);
    return res.ok ? toBase64(new Uint8Array(await res.arrayBuffer())) : null;
  }
  if (result instanceof ReadableStream) return toBase64(new Uint8Array(await new Response(result).arrayBuffer()));
  if (result instanceof ArrayBuffer) return toBase64(new Uint8Array(result));
  if (ArrayBuffer.isView(result)) return toBase64(new Uint8Array(result.buffer, result.byteOffset, result.byteLength));
  return null;
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// The person pressed Stop or left. Work in the pool ends there: the signal reaches the pool, which
// tells the computer to stop. A paid call can't be called back. Either way the request is let finish
// (waitUntil), so its usage row, and what it cost, is still written.
const STOPPED = 'stopped by the person who asked';
const lasting = (work) => { waitUntil(work.catch(() => {})); return work; };
// The caller's signal for a call to the pool, through a controller of our own: handed on as it is,
// a request kept alive with waitUntil went on waiting for the pool (seen in workerd, 2026-12-30).
function stopWith(signal) {
  const c = new AbortController();
  if (signal?.aborted) c.abort(); else signal?.addEventListener('abort', () => c.abort());
  return c.signal;
}

// ---- upscaling: a picture 4x larger, on a classmate's computer -------------------
// POST /v1/upscale { image: base64 or data: URL (PNG, JPEG, WebP, at most
// 640x640), model?: 'pool/upscale-fast' | 'pool/upscale-quality' }
//   -> { data: [{ b64_json }], model, size, usage }  (b64_json: a JPEG)
// Real-ESRGAN in the Visualia Pool app (apps/pool-app/upscale), measured like
// any pool job; with no computer online, 503. Or FLUX.2 klein 9B on Workers
// AI, which redraws the picture larger (it invents detail): the picture must
// be under 512x512, the result is up to KLEIN_MAX_SIDE on its long side and
// KLEIN_MAX_PIXELS in all: Workers AI answered 3043 (internal error) for
// 1792x1792 and 2000x2000 and drew 1536x1536 (tested 2026-11-09).
// Also FLUX.2 klein 4B the same way (about 15x cheaper). Cloudflare Images'
// upscale: 'generate' was tried (2026-11-09) and came back a plain blurry
// enlargement, so it is not offered.
const KLEIN_UPSCALER = '@cf/black-forest-labs/flux-2-klein-9b';
const KLEIN4_UPSCALER = '@cf/black-forest-labs/flux-2-klein-4b';
const REDRAWERS = [KLEIN_UPSCALER, KLEIN4_UPSCALER];
const UPSCALERS = ['pool/upscale-fast', 'pool/upscale-quality', KLEIN_UPSCALER, KLEIN4_UPSCALER];
const KLEIN_MAX_SIDE = 2048;
const KLEIN_MAX_PIXELS = 1536 * 1536;

// A prompt the school's teacher changed (studio /prompts, D1 `prompts`), else null.
async function schoolPrompt(env, school, id) {
  return (await env.DB.prepare('SELECT text FROM prompts WHERE school_id = ? AND id = ?').bind(school, id).first())?.text ?? null;
}

async function upscale(request, env, trusted = null) {
  const who = trusted ?? (await identify(request, env));
  if (!who) return json({ error: 'invalid or missing course key' }, 401);
  const body = await request.json().catch(() => null);
  const image = String(body?.image ?? '').replace(/^data:image\/[a-z]+;base64,/, '');
  if (!image) return json({ error: 'an image is needed' }, 400);
  const model = body.model ?? UPSCALERS[0];
  if (!UPSCALERS.includes(model)) return json({ error: `model is one of ${UPSCALERS.join(', ')}` }, 400);
  const started = Date.now();
  // klein follows an instruction: the person's own when given, else the school's, else the course default.
  if (REDRAWERS.includes(model)) {
    const prompt = String(body.prompt ?? '').trim().slice(0, 1000) || (await schoolPrompt(env, who.school_id, 'upscale-klein')) || KLEIN_UPSCALE;
    return redraw(env, who, image, started, prompt, model);
  }
  try {
    const res = await env.POOL.fetch('https://pool/upscale', {
      method: 'POST', signal: stopWith(request.signal),
      headers: { 'content-type': 'application/json', 'x-visualia-school': who.school_id },
      body: JSON.stringify({ model: model.slice('pool/'.length), image }),
    });
    const result = await res.json().catch(() => ({}));
    if (res.status === 503) return json({ error: 'no computer in the pool can upscale right now' }, 503);
    if (!res.ok) throw new Error(`pool ${res.status}: ${result.error ?? ''}`);
    await record(env, who, model, energyOf(result.usage), {
      latency: Date.now() - started, streamed: false, servedBy: result.served_by, servedKind: result.kind,
    });
    return json({
      created: Math.floor(Date.now() / 1000), model, size: `${result.width}x${result.height}`,
      data: [{ b64_json: result.image }], usage: result.usage ?? {}, served_by: result.served_by,
    });
  } catch (err) {
    const error = request.signal.aborted ? STOPPED : String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error });
    return json({ error: 'upscale failed', detail: error }, 502);
  }
}

// POST /v1/cutout { image: base64 PNG/JPEG (or a data URL), model?: 'pool/birefnet-lite' }
// -> the picture with its background removed, a PNG with alpha. Pool only, as
// pool pictures: no computer online is a 503 (plans/pool-3d.md). Recorded like
// upscaling: $0, energy, served by.
function cutout(request, env, trusted = null) {
  return poolPicture(request, env, trusted, { path: '/cutout', kind: 'cutout', busy: 'remove backgrounds', failed: 'cutout failed' });
}

// POST /v1/depth { image: base64 PNG/JPEG (or a data URL), model?: 'pool/depth-anything-v2-small' }
// -> a grey PNG depth map, near = white (plans/pool-3d.md section 12). Pool
// only; tabs take it. Recorded like cutout.
function depth(request, env, trusted = null) {
  return poolPicture(request, env, trusted, { path: '/depth', kind: 'depth', busy: 'make depth maps', failed: 'depth failed' });
}

// A picture to a pool worker and a picture back, OpenAI's images shape.
async function poolPicture(request, env, trusted, { path, kind, busy, failed }) {
  const models = (await poolModels(env))[kind];
  const who = trusted ?? (await identify(request, env));
  if (!who) return json({ error: 'invalid or missing course key' }, 401);
  const body = await request.json().catch(() => null);
  const image = String(body?.image ?? '').replace(/^data:image\/[a-z]+;base64,/, '');
  if (!image) return json({ error: 'an image is needed' }, 400);
  const model = body.model ?? models[0];
  if (!models.includes(model)) return json({ error: `model is one of ${models.join(', ')}` }, 400);
  const started = Date.now();
  try {
    const res = await env.POOL.fetch(`https://pool${path}`, {
      method: 'POST', signal: stopWith(request.signal),
      headers: { 'content-type': 'application/json', 'x-visualia-school': who.school_id },
      body: JSON.stringify({ model: model.slice('pool/'.length), image }),
    });
    const result = await res.json().catch(() => ({}));
    if (res.status === 503) return json({ error: `no computer in the pool can ${busy} right now` }, 503);
    if (!res.ok) throw new Error(`pool ${res.status}: ${result.error ?? ''}`);
    await record(env, who, model, energyOf(result.usage), {
      latency: Date.now() - started, streamed: false, servedBy: result.served_by, servedKind: result.kind,
    });
    return json({
      created: Math.floor(Date.now() / 1000), model, size: `${result.width}x${result.height}`,
      data: [{ b64_json: result.image }], usage: result.usage ?? {}, served_by: result.served_by,
    });
  } catch (err) {
    const error = request.signal.aborted ? STOPPED : String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error });
    return json({ error: failed, detail: error }, 502);
  }
}

// The klein upscalers: the picture as input_image_0 and a prompt that asks
// for the same picture, larger. 4x, or less to stay within KLEIN_MAX_SIDE;
// sides in multiples of 16.
async function redraw(env, who, image, started, prompt = KLEIN_UPSCALE, model = KLEIN_UPSCALER) {
  try {
    const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
    const size = imageSize(bytes);
    if (!size) return json({ error: 'not a PNG or JPEG picture' }, 400);
    if (size.w >= 512 || size.h >= 512) return json({ error: 'the picture must be under 512x512 for this upscaler' }, 413);
    const k = Math.min(4, KLEIN_MAX_SIDE / Math.max(size.w, size.h), Math.sqrt(KLEIN_MAX_PIXELS / (size.w * size.h)));
    const [w, h] = [size.w, size.h].map((n) => Math.max(256, Math.floor((n * k) / 16) * 16));
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('input_image_0', new Blob([bytes], { type: size.type }));
    form.append('width', String(w));
    form.append('height', String(h));
    const multipart = new Response(form);
    const result = await env.AI.run(model, { multipart: { body: multipart.body, contentType: multipart.headers.get('content-type') } });
    const out = await base64Of(result);
    if (!out) throw new Error('no image in the answer');
    // klein 4B: 26.05 neurons per output 512x512 tile, 5.37 per input tile.
    const usage = { neurons: model === KLEIN_UPSCALER ? KLEIN9_NEURONS(w, h, 1) : TILES(w, h) * 26.05 + TILES(size.w, size.h) * 5.37 };
    await record(env, who, model, usage, { latency: Date.now() - started, streamed: false });
    return json({ created: Math.floor(Date.now() / 1000), model, size: `${w}x${h}`, data: [{ b64_json: out }], usage });
  } catch (err) {
    const error = String(err?.message ?? err);
    await record(env, who, model, {}, { latency: Date.now() - started, streamed: false, error });
    return json({ error: 'upscale failed', detail: error }, 502);
  }
}

// Width, height and type from a PNG or JPEG file's header, else null.
function imageSize(b) {
  if (b[0] === 0x89 && b[1] === 0x50) {
    const v = new DataView(b.buffer, b.byteOffset);
    return { w: v.getUint32(16), h: v.getUint32(20), type: 'image/png' };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], type: 'image/jpeg' };
      }
      i += 2 + len;
    }
  }
  return null;
}

// ---- pool: a classmate's computer, else the cloud --------------------------------
// The job goes to the school's Pool (service binding POOL, apps/pool) with the
// school and the messages only, never who asked. No worker online, or it fails
// before its first word: the cloud answers instead. The worker leaves or stalls
// mid-answer: the cloud is asked to continue from the words already sent, and
// the caller's stream goes on (one chunk with `visualia.served_by` marks the
// switch). Each part gets its own usage row: the pool part at $0 with
// served_by = the worker's person id, the cloud part as usual.
// An agent's turn (tools, or tool calls in the conversation) goes only to a
// computer whose app takes tools, never a tab; its tool calls come whole at
// the end. If its worker fails mid-turn, after words or calls went out, the
// turn ends with an error instead of continuing on another model: a tool loop
// can't be stitched from two models' halves, so the caller asks again
// (plans/local-coding.md section 2, step 3: the studio's fallback).
// The pool models a worker may serve, kept small on purpose: each one is a
// promise about quality (and the Estonian check below knows the small one).
// Tabs: qwen2.5-1.5b, qwen3-4b (WebLLM, apps/pool/public/join.html). Computers
// with Ollama: the chat models on the app's model list, which the pool owns and
// sends through ForGateway (models()); kept a minute per isolate.
const TAB_MODELS = ['pool/qwen2.5-1.5b', 'pool/qwen3-4b'];
let poolList = null;
async function poolModels(env) {
  if (poolList && Date.now() - poolList.at < 60_000) return poolList;
  const models = await env.POOL.models();
  const names = (f) => models.filter(f).map((m) => `pool/${m.name}`);
  poolList = {
    at: Date.now(),
    chat: new Set([...TAB_MODELS, ...names((m) => !m.decide && !m.file)]),
    image: names((m) => m.image),
    cutout: names((m) => m.cutout),
    depth: names((m) => m.depth),
  };
  return poolList;
}

const CONTINUE = 'Your answer above was cut off. Continue it from the exact word where it stopped, mid-sentence if it stopped mid-sentence. Do not repeat anything, do not comment, just continue.';

async function poolChat(env, ctx, who, model, input, stream, gateway, signal) {
  const fallback = env.POOL_FALLBACK || env.DEFAULT_MODEL;
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  let gone = false;       // the caller disconnected
  let reading = null;     // the stream being relayed, cancelled if the caller leaves
  const left = () => { gone = true; reading?.cancel().catch(() => {}); };
  writer.closed.catch(left);
  signal?.addEventListener('abort', left);
  const shape = normaliser(model);
  const send = (chunks) => {
    if (!stream || gone || !chunks.length) return;
    writer.write(encoder.encode(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join(''))).catch(() => { gone = true; });
  };
  const emit = (event) => send(shape.chunk(event));
  let text = '';
  let reasoning = '';
  let finish = 'stop';
  let servedModel = model;
  const usageOut = {};
  const calls = []; // the answer's tool calls, put together from the stream
  const agent = Array.isArray(input.tools) && input.tools.length > 0
    || input.messages.some((m) => m?.role === 'tool' || m?.tool_calls);

  // Estonian free text skips the small model: it wrote no usable Estonian in
  // research/browser-models.md. With a schema (groups, titles) it stays.
  // The 4B, the 9B and bigger take Estonian.
  let reason = model === 'pool/qwen2.5-1.5b' && !hasSchema(input.response_format) && looksEstonian(input.messages)
    ? 'Estonian text: the small pool model writes poor Estonian' : null;

  const run = async () => {
    // 1. The pool.
    if (!reason) {
      const started = Date.now();
      let res = null;
      try {
        res = await env.POOL.fetch('https://pool/job', {
          method: 'POST', signal: stopWith(signal),
          headers: { 'content-type': 'application/json', 'x-visualia-school': who.school_id },
          body: JSON.stringify({ model: model.slice('pool/'.length), input }),
        });
      } catch (err) {
        reason = `pool unreachable: ${String(err?.message ?? err)}`;
      }
      if (res && !res.ok) reason = (await res.json().catch(() => ({}))).error ?? `pool ${res.status}`;
      if (res?.ok) {
        const servedBy = res.headers.get('x-pool-served-by');
        const servedKind = res.headers.get('x-pool-kind');
        let firstToken = null, done = false, error = null, deltas = 0, u = {};
        await relay(res.body, (r) => (reading = r), (e) => {
          if (e === '[DONE]') { done = true; return; }
          // The worker is busy without words: tell the caller, so its connection stays up.
          if (e === ':') { if (stream && !gone) writer.write(encoder.encode(': working\n\n')).catch(() => { gone = true; }); return; }
          if (e.pool_error) { error = e.pool_error; return; }
          if (e.usage) { u = e.usage; return; }
          const c = e.choices?.[0];
          if (c?.delta?.reasoning_content) reasoning += c.delta.reasoning_content;
          if (c?.delta?.content || c?.delta?.tool_calls) {
            if (firstToken == null) firstToken = Date.now() - started;
            if (c.delta.content) { text += c.delta.content; deltas++; }
            if (c.delta.tool_calls) mergeCalls(calls, c.delta.tool_calls);
          }
          if (c?.finish_reason) finish = c.finish_reason;
          emit(e);
        });
        if (!done && !error) error = gone ? 'client disconnected' : 'pool stream ended early';
        await record(env, who, model, {
          tokens_in: u.prompt_tokens ?? null, tokens_out: u.completion_tokens ?? deltas, ...energyOf(u),
        }, { latency: Date.now() - started, firstToken, streamed: stream, error: done ? null : error, servedBy, servedKind });
        usageOut.prompt_tokens = u.prompt_tokens ?? null;
        usageOut.completion_tokens = u.completion_tokens ?? deltas;
        if (done || gone) return { servedBy };
        reason = error;
        if (agent && (text || calls.length)) {
          const message = `the computer in the pool stopped mid-answer (${error}); ask again`;
          emit({ error: { message } });
          throw new Error(message);
        }
      }
    }

    if (gone) return { servedBy: null }; // stopped before a computer took it: no paid model either

    // 2. The cloud: the whole answer, or the rest of it.
    servedModel = fallback;
    emit({ object: 'chat.completion.chunk', model: fallback, choices: [], visualia: { served_by: 'cloud', model: fallback, reason, continued: !!text } });
    const messages = text
      ? [...input.messages, { role: 'assistant', content: text }, { role: 'user', content: CONTINUE }]
      : input.messages;
    const seam = !!text;
    const cloudStarted = Date.now();
    let firstToken = null, usage = {}, error = null;
    try {
      // Thinking off, like the tab model: else the default model spends the
      // token budget reasoning before it writes (seen 2026-10-22).
      // A schema in our shape becomes Workers AI's json_schema. A continuation
      // goes without it: the rest of a JSON text isn't a JSON text itself.
      const { response_format, ...rest } = input;
      const format = seam ? null : cloudFormat(response_format);
      const body = await env.AI.run(fallback, {
        chat_template_kwargs: { enable_thinking: false },
        ...rest, ...(format ? { response_format: format } : {}),
        messages, stream: true, stream_options: { include_usage: true },
      }, gateway);
      await relay(body, (r) => (reading = r), (e) => {
        if (e === '[DONE]' || e === ':') return;
        if (e.usage) usage = readUsage(e);
        const c = e.choices?.[0];
        let content = c?.delta?.content ?? e.response;
        if (c?.finish_reason) finish = c.finish_reason;
        const thought = c?.delta?.reasoning_content ?? c?.delta?.reasoning ?? e.reasoning_content;
        if (thought) {
          reasoning += thought;
          emit({ object: 'chat.completion.chunk', model: fallback, choices: [{ index: 0, delta: { reasoning_content: thought }, finish_reason: null }] });
        }
        // Tool calls, in OpenAI's delta shape or Workers AI's own ({ tool_calls: [{ name, arguments }] }).
        const toolDeltas = c?.delta?.tool_calls ?? (Array.isArray(e.tool_calls) ? e.tool_calls.map((t, i) => ({
          index: calls.length + i, id: `call_cloud_${calls.length + i}`, type: 'function',
          function: { name: t.name, arguments: typeof t.arguments === 'string' ? t.arguments : JSON.stringify(t.arguments ?? {}) },
        })) : null);
        if (toolDeltas?.length) {
          if (firstToken == null) firstToken = Date.now() - cloudStarted;
          mergeCalls(calls, toolDeltas);
          emit({ object: 'chat.completion.chunk', model: fallback, choices: [{ index: 0, delta: { tool_calls: toolDeltas }, finish_reason: null }] });
        }
        if (!content && !c?.finish_reason) return;
        if (content && firstToken == null) {
          firstToken = Date.now() - cloudStarted;
          // A continuation starts without the space the cut-off word needs.
          if (seam && /[\p{L}\p{N},.;:!?]$/u.test(text) && /^[\p{L}\p{N}]/u.test(content)) content = ` ${content}`;
        }
        if (content) text += content;
        emit({ object: 'chat.completion.chunk', model: fallback, choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: c?.finish_reason ?? null }] });
      });
      if (gone) error = 'client disconnected';
      else if (usage.tokens_out == null) error = 'stream ended without usage';
    } catch (err) {
      error = String(err?.message ?? err);
      emit({ error: { message: `model call failed: ${error}` } });
    }
    await record(env, who, fallback, usage, { latency: Date.now() - cloudStarted, firstToken, streamed: stream, error });
    usageOut.prompt_tokens = (usageOut.prompt_tokens ?? 0) + (usage.tokens_in ?? 0) + (usage.tokens_cache_read ?? 0);
    usageOut.completion_tokens = (usageOut.completion_tokens ?? 0) + (usage.tokens_out ?? 0);
    if (error && !text) throw new Error(error);
    return { servedBy: 'cloud' };
  };

  if (stream) {
    let failed = false;
    ctx.waitUntil(run().catch(() => { failed = true; }).finally(() => {
      if (gone) return;
      // A finish chunk if neither side sent one (Workers AI's own shape has none), then the usage.
      shape.chunk({ choices: [], usage: usageOut });
      send(shape.done({ finish: !failed }));
      writer.write(encoder.encode('data: [DONE]\n\n')).catch(() => {});
      writer.close().catch(() => {});
    }));
    return new Response(readable, {
      headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
    });
  }
  try {
    const { servedBy } = await run();
    return json({
      id: `chatcmpl_${crypto.randomUUID().replace(/-/g, '')}`, object: 'chat.completion', created: Math.floor(Date.now() / 1000), model: servedModel,
      choices: [{
        index: 0,
        message: {
          role: 'assistant', content: calls.length && !text ? null : text,
          ...(reasoning ? { reasoning_content: reasoning } : {}), ...(calls.length ? { tool_calls: calls } : {}),
        },
        finish_reason: calls.length ? 'tool_calls' : finish,
      }],
      usage: { ...usageOut, total_tokens: (usageOut.prompt_tokens ?? 0) + (usageOut.completion_tokens ?? 0) }, visualia: { served_by: servedBy, ...(servedBy === 'cloud' && reason ? { reason } : {}) },
    });
  } catch (err) {
    return json({ error: 'model call failed', detail: String(err?.message ?? err) }, 502);
  }
}

// Tool-call fragments of a stream (OpenAI's delta.tool_calls, by index) into
// whole calls: the name once, the arguments in pieces.
function mergeCalls(calls, deltas) {
  for (const d of deltas) {
    const i = Number.isInteger(d?.index) ? d.index : calls.length;
    const c = (calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
    if (d.id) c.id = d.id;
    if (d.function?.name && !c.function.name) c.function.name = d.function.name;
    if (d.function?.arguments) c.function.arguments += d.function.arguments;
  }
}

// A JSON schema in the request, in our shape or OpenAI's.
function hasSchema(rf) {
  return (rf?.type === 'json_object' && rf.schema != null) || (rf?.type === 'json_schema' && rf.json_schema?.schema != null);
}

// What Workers AI takes for DEFAULT_MODEL: text, json_object (no schema) or
// json_schema { name, schema, strict } (its model schema, checked 2026-10-22).
function cloudFormat(rf) {
  if (!rf || rf.type !== 'json_object' || rf.schema == null) return rf ?? null;
  let schema = rf.schema;
  if (typeof schema === 'string') try { schema = JSON.parse(schema); } catch { return { type: 'json_object' }; }
  return { type: 'json_schema', json_schema: { name: 'answer', schema, strict: true } };
}

// The last user message: õ ä ö ü š ž, or two common Estonian words.
const ET_WORDS = new Set(['ja', 'kas', 'mis', 'kuidas', 'miks', 'palun', 'tere', 'ning', 'mida', 'seda', 'olen', 'oled',
  'kirjuta', 'mulle', 'minu', 'sinu', 'ole', 'kus', 'kui', 'selle', 'siis', 'veel', 'teha', 'saab', 'lehe', 'leht']);
function looksEstonian(messages) {
  const last = [...messages].reverse().find((m) => m?.role === 'user');
  const t = typeof last?.content === 'string' ? last.content.toLowerCase() : '';
  if (/[õäöüšž]/.test(t)) return true;
  return new Set(t.match(/\p{L}+/gu)?.filter((w) => ET_WORDS.has(w))).size >= 2;
}

// Reads a server-sent event stream and calls onEvent with each parsed event
// (or the string '[DONE]', or ':' for a comment line). onReader gets the reader, so it can be cancelled.
async function relay(body, onReader, onEvent) {
  const reader = body.getReader();
  onReader(reader);
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line.startsWith(':')) { onEvent(':'); continue; } // a comment: the sender is alive
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') { onEvent('[DONE]'); continue; }
        try { onEvent(JSON.parse(payload)); } catch {}
      }
    }
  } catch {} // a broken stream ends like a short one; the caller decides
}

const encoder = new TextEncoder();

async function record(env, who, model, usage, { latency, firstToken = null, streamed, error = null, servedBy = null, servedKind = null }) {
  await env.DB.prepare(
    `INSERT INTO usage (school_id, person_id, project_id, model, tokens_in, tokens_cache_read, tokens_cache_write,
       tokens_out, tokens_reasoning, neurons, latency_ms, first_token_ms, streamed, cost_usd, ok, error,
       energy_j, energy_net_j, sys_energy_j, energy_source, served_by, served_kind)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(...[
      who.school_id, who.person_id, who.project_id, model,
      usage.tokens_in, usage.tokens_cache_read, usage.tokens_cache_write,
      usage.tokens_out, usage.tokens_reasoning, usage.neurons,
      latency, firstToken, streamed ? 1 : 0,
      costUsd(model, usage), error ? 0 : 1, error, // a failed or cut-off call can still have cost
      usage.energy_j, usage.energy_net_j, usage.sys_energy_j, usage.energy_source, servedBy, servedKind,
    ].map((v) => v ?? null)) // D1 rejects undefined
    .run();
}

// Energy measured by a pool node worker (sent in `done.usage`), else nothing.
function energyOf(x) {
  const { energy_j, energy_net_j, sys_energy_j, energy_source } = x ?? {};
  return energy_j == null ? {} : { energy_j, energy_net_j, sys_energy_j, energy_source };
}

// Workers AI returns either { response, usage } or an OpenAI-shaped
// { choices, usage }; usage may carry cached-token details. Claude (a judge)
// answers in Anthropic's shape: input_tokens without the cached ones, and
// output_tokens with its thinking in them.
function readUsage(result) {
  const u = result?.usage ?? {};
  const cached = u.prompt_tokens_details?.cached_tokens ?? null;
  const prompt = u.prompt_tokens ?? null;
  return {
    tokens_in: prompt == null ? u.input_tokens ?? null : prompt - (cached ?? 0),
    tokens_cache_read: cached ?? u.cache_read_input_tokens ?? null,
    tokens_cache_write: u.cache_creation_input_tokens ?? null,
    tokens_out: u.completion_tokens ?? u.output_tokens ?? null,
    tokens_reasoning: u.completion_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.thinking_tokens ?? null,
    neurons: u.neurons ?? null,
  };
}

function toOpenAI(model, result) {
  if (result?.type === 'message' && Array.isArray(result.content)) {
    const u = result.usage ?? {};
    return {
      object: 'chat.completion', created: Math.floor(Date.now() / 1000), model,
      choices: [{
        index: 0,
        message: { role: 'assistant', content: result.content.filter((c) => c.type === 'text').map((c) => c.text).join('') },
        finish_reason: result.stop_reason === 'max_tokens' ? 'length' : 'stop',
      }],
      usage: {
        prompt_tokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        completion_tokens: u.output_tokens ?? 0,
      },
    };
  }
  // OpenAI-shaped already, or Workers AI's own { response, tool_calls?, usage } (dialects.js).
  return completionOf(model, result);
}

// ---- other agents' dialects, over complete() -------------------------------------
// Each one: its request becomes an OpenAI chat body, complete() makes and records
// the call (one usage row), and the answer goes back in the dialect's shape.

// POST /v1/responses (Codex CLI). Errors in OpenAI's shape.
async function responses(request, env, ctx) {
  const fail = (status, message) => json({ error: { message, type: status === 401 ? 'invalid_request_error' : status === 429 ? 'rate_limit_exceeded' : 'server_error' } }, status);
  return dialect(request, env, ctx, {
    fail,
    toChat: (body) => responsesToChat(body),
    answer: (body, completion) => responseOf(body, completion),
    stream: (body) => responsesStream(body),
  });
}

// POST /v1/messages (Claude Code). Claude names become course models
// (courseModel); errors in Anthropic's shape.
async function messages(request, env, ctx) {
  const kind = { 400: 'invalid_request_error', 401: 'authentication_error', 404: 'not_found_error', 413: 'request_too_large', 429: 'rate_limit_error' };
  const fail = (status, message) => json({ type: 'error', error: { type: kind[status] ?? 'api_error', message } }, status);
  return dialect(request, env, ctx, {
    fail,
    toChat: (body) => ({ ...messagesToChat(body), model: courseModel(env, body.model) }),
    answer: (body, completion) => messageOf(body.model, completion),
    stream: (body) => messagesStream(body.model),
  });
}

async function dialect(request, env, ctx, d) {
  const who = await authorise(request, env);
  if (who instanceof Response) return d.fail(who.status, (await who.json()).error);
  const body = await request.json().catch(() => null);
  let input;
  try { input = d.toChat(body); } catch (err) { return d.fail(400, String(err?.message ?? err)); }
  const res = await complete(env, ctx, who, input, request.signal);
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    return d.fail(res.status, [e.error, e.detail].filter(Boolean).join(': ') || `gateway ${res.status}`);
  }
  if (!input.stream) return json(d.answer(body, await res.json()));
  return new Response(translate(res.body, d.stream(body)), {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' },
  });
}

// Claude Code asks for claude-* models (its own defaults, or the opus / sonnet /
// haiku aliases): each goes to a course model by the first word of
// CLAUDE_MODELS (a var, JSON, e.g. {"haiku":"pool/gemma4-26b","default":"@cf/..."})
// found in its name, else DEFAULT_MODEL. Any other name is a course model id
// (ANTHROPIC_MODEL=pool/gemma4-26b) and passes as it is.
function courseModel(env, name) {
  if (!name || !/claude/i.test(name) || name.includes('/')) return name || env.DEFAULT_MODEL;
  let table = {};
  try { table = JSON.parse(env.CLAUDE_MODELS || '{}'); } catch {}
  const hit = Object.keys(table).find((k) => k !== 'default' && name.toLowerCase().includes(k.toLowerCase()));
  return table[hit] ?? table.default ?? env.DEFAULT_MODEL;
}

// POST /v1/messages/count_tokens: an estimate, no call, no row (Claude Code
// falls back to its own estimate without it; this one sees the tools too).
async function tokens(request, env) {
  const who = await authorise(request, env); // rate-limited like a chat call, so keys can't be guessed here
  if (who instanceof Response) return json({ type: 'error', error: { type: who.status === 429 ? 'rate_limit_error' : 'authentication_error', message: (await who.json()).error } }, who.status);
  return json(countTokens(await request.json().catch(() => null)));
}

// GET /v1/models: the cloud default and the pool's chat models, in OpenAI's
// list shape (Anthropic's fields too: type, display_name, created_at).
async function models(request, env) {
  const who = await authorise(request, env);
  if (who instanceof Response) return who;
  const { chat: pool } = await poolModels(env).catch(() => ({ chat: new Set() }));
  const ids = [...new Set([env.DEFAULT_MODEL, ...pool])];
  const data = ids.map((id) => ({ id, object: 'model', type: 'model', display_name: id, created: 0, created_at: '2026-01-01T00:00:00Z', owned_by: 'visualia' }));
  return json({ object: 'list', data, has_more: false, first_id: ids[0], last_id: ids.at(-1) });
}

async function usage(request, env) {
  const who = await identify(request, env);
  if (!who || who.role !== 'teacher') return json({ error: 'teacher key required' }, 401);
  const { results } = await env.DB.prepare(
    'SELECT * FROM usage WHERE school_id = ? ORDER BY id DESC LIMIT 50',
  )
    .bind(who.school_id)
    .all();
  return json(results);
}

// The school's pool now (visualia/pool worker/src/index.js Pool.status, through
// ForGateway): any course key of that school, since it names no one.
async function poolStatus(request, env) {
  const who = await identify(request, env);
  if (!who) return json({ error: 'invalid or missing course key' }, 401);
  return poolStatusOf(env, who.school_id);
}

async function poolStatusOf(env, school) {
  try {
    return json(await env.POOL.status(school));
  } catch (err) {
    return json({ error: 'pool status unavailable', detail: String(err?.message ?? err) }, 502);
  }
}

// The course key from `Authorization: Bearer`, or `x-api-key` (Anthropic's clients).
async function identify(request, env) {
  const auth = request.headers.get('authorization') ?? '';
  return personByKey(env, auth.startsWith('Bearer ') ? auth.slice(7).trim() : request.headers.get('x-api-key') ?? '');
}

async function personByKey(env, key) {
  if (!key.trim()) return null;
  const hash = await sha256(key.toUpperCase().replace(/[^A-Z]/g, '')); // KMRT-WABE = kmrtwabe
  return env.DB.prepare(
    `SELECT p.id AS person_id, p.school_id, p.role
       FROM keys k JOIN people p ON p.id = k.person_id
      WHERE k.hash = ? AND k.revoked_at IS NULL`,
  )
    .bind(hash)
    .first();
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
