// Agent tools' wire formats, on top of the gateway's one chat call (index.js).
// Pure translation, no bindings: every call still goes through chat, so it is
// recorded exactly as a /v1/chat/completions call is (one usage row each).
//   OpenAI chat chunks  what every stream from chat becomes (normaliser), so
//                       OpenAI clients (OpenCode's AI SDK, Cursor, Copilot) accept it
//   POST /v1/responses  OpenAI Responses API, for Codex CLI (wire_api "responses",
//                       the only one it has since "chat" was removed)
//   POST /v1/messages   Anthropic Messages API, for Claude Code (ANTHROPIC_BASE_URL)
// Both new ones are stateless: Codex sends the whole conversation each turn over
// HTTP (previous_response_id only on its websocket path, which a custom provider
// doesn't use; openai/codex codex-rs/codex-api/src/common.rs, checked 2026-11-28),
// and Claude Code always does.

const uid = (prefix) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
const now = () => Math.floor(Date.now() / 1000);
const args = (a) => (typeof a === 'string' ? a : JSON.stringify(a ?? {}));

// ---- OpenAI chat chunks ----------------------------------------------------------
// Workers AI streams OpenAI chunks for some models, its own shape for others
// ({ response, usage, tool_calls: [{ name, arguments }] }), and a mix: an
// OpenAI-shaped stream that ends with { response: '', usage } and no `choices`,
// which the AI SDK rejects ("Type validation failed"). It also puts a partial
// usage on every chunk and the totals on the last one (seen 2026-11-28 with
// deepseek-v4.1-flash). Each event becomes a chat.completion.chunk without
// usage; at the end (done) come the finish chunk, if the stream had none, and
// one usage chunk, `choices: []` + the last usage, as OpenAI sends it.
export function normaliser(model) {
  const id = uid('chatcmpl');
  const created = now();
  let finished = false, calls = 0, usage = null;
  const chunk = (choices, extra = {}) => ({ id, object: 'chat.completion.chunk', created, model, choices, ...extra });
  const finish = () => {
    finished = true;
    return chunk([{ index: 0, delta: {}, finish_reason: calls ? 'tool_calls' : 'stop' }]);
  };
  return {
    chunk(e) {
      if (e?.error && !e.choices) return [e]; // an error event, as OpenAI sends one
      if (Array.isArray(e?.choices)) {
        const choices = e.choices.map((c) => {
          if (c.finish_reason) finished = true;
          const d = delta(c.delta ?? {});
          if (d.tool_calls) calls += d.tool_calls.length;
          return { index: c.index ?? 0, delta: d, finish_reason: c.finish_reason ?? null };
        });
        if (e.usage) usage = e.usage;
        if (!choices.length && !e.visualia) return [];
        return [chunk(choices, { ...(e.model ? { model: e.model } : {}), ...(e.visualia ? { visualia: e.visualia } : {}) })];
      }
      const out = [];
      const d = {};
      if (typeof e?.response === 'string' && e.response) d.content = e.response;
      else if (e?.response && typeof e.response === 'object') d.content = JSON.stringify(e.response);
      const reasoning = e?.reasoning_content ?? e?.reasoning;
      if (typeof reasoning === 'string' && reasoning) d.reasoning_content = reasoning;
      if (Array.isArray(e?.tool_calls) && e.tool_calls.length) {
        d.tool_calls = e.tool_calls.map((t) => {
          const i = calls++;
          const f = t.function ?? t;
          return { index: i, id: t.id ?? `call_${id.slice(-8)}_${i}`, type: 'function', function: { name: f.name, arguments: args(f.arguments) } };
        });
      }
      if (Object.keys(d).length) out.push(chunk([{ index: 0, delta: d, finish_reason: null }]));
      if (e?.usage) usage = e.usage;
      return out;
    },
    // At the end ([DONE]): a finish chunk if none came (not after a failure), then the usage.
    done: ({ finish: end = true } = {}) => [
      ...(finished || !end ? [] : [finish()]),
      ...(usage ? [chunk([], { usage: usageOf(usage) })] : []),
    ],
  };
}

function delta(d) {
  const out = { ...d };
  if (out.reasoning_content == null && typeof out.reasoning === 'string') out.reasoning_content = out.reasoning;
  delete out.reasoning;
  if (Array.isArray(out.tool_calls)) {
    out.tool_calls = out.tool_calls.map((t, i) => ({
      ...t, index: t.index ?? i, ...(t.id || t.function?.name ? { type: 'function' } : {}),
      function: { ...t.function, ...(t.function?.arguments != null ? { arguments: args(t.function.arguments) } : {}) },
    }));
  }
  return out;
}

// OpenAI's usage: prompt, completion and total tokens, the details when given.
export function usageOf(u = {}) {
  const prompt = u.prompt_tokens ?? u.input_tokens ?? 0;
  const completion = u.completion_tokens ?? u.output_tokens ?? 0;
  return {
    prompt_tokens: prompt, completion_tokens: completion, total_tokens: u.total_tokens ?? prompt + completion,
    ...(u.prompt_tokens_details ? { prompt_tokens_details: u.prompt_tokens_details } : {}),
    ...(u.completion_tokens_details ? { completion_tokens_details: u.completion_tokens_details } : {}),
  };
}

// A non-streamed Workers AI answer as a chat.completion: { response, usage,
// tool_calls? } or already { choices } (then only id, object, created, model).
export function completionOf(model, result) {
  const base = { id: result?.id ?? uid('chatcmpl'), object: 'chat.completion', created: result?.created ?? now(), model };
  if (result?.choices) return { ...result, ...base, ...(result.usage ? { usage: usageOf(result.usage) } : {}) };
  const calls = Array.isArray(result?.tool_calls) ? result.tool_calls.map((t, i) => {
    const f = t.function ?? t;
    return { id: t.id ?? `call_${base.id.slice(-8)}_${i}`, type: 'function', function: { name: f.name, arguments: args(f.arguments) } };
  }) : [];
  const r = result?.response;
  const content = typeof r === 'string' ? r : r != null ? JSON.stringify(r) : '';
  return {
    ...base,
    choices: [{
      index: 0,
      message: { role: 'assistant', content: calls.length && !content ? null : content, ...(calls.length ? { tool_calls: calls } : {}) },
      finish_reason: calls.length ? 'tool_calls' : 'stop',
    }],
    usage: usageOf(result?.usage),
  };
}

// Text parts as one string; images as OpenAI image_url parts (then a list).
function parts(list) {
  const text = list.filter((p) => p.type === 'text').map((p) => p.text);
  const images = list.filter((p) => p.type === 'image_url');
  return images.length ? list : text.join('\n');
}

// Leading system messages become one; later ones go as the user's words (some
// chat templates refuse a system message after the first).
function tidy(messages) {
  const out = [];
  const system = [];
  for (const m of messages) {
    if (m.role === 'system' && !out.length) system.push(typeof m.content === 'string' ? m.content : '');
    else if (m.role === 'system') out.push({ role: 'user', content: m.content });
    else out.push(m);
  }
  return system.length ? [{ role: 'system', content: system.filter(Boolean).join('\n\n') }, ...out] : out;
}

// An assistant message to put a tool call on: the last one, if nothing came after it.
function assistantFor(messages) {
  const last = messages.at(-1);
  if (last?.role === 'assistant') return last;
  const m = { role: 'assistant', content: null };
  messages.push(m);
  return m;
}
const callOn = (messages, call) => {
  const m = assistantFor(messages);
  (m.tool_calls ??= []).push({ id: call.id, type: 'function', function: { name: call.name, arguments: args(call.arguments) } });
};

// A chat SSE stream (from chat, already normalised) to another dialect's events.
// `t` is a translator: start() -> text, chunk(event) -> text, comment() -> text,
// error(message) -> text, end() -> text. Cancelling cancels the chat stream,
// so chat records the row as a disconnect, as it does for its own callers.
export function translate(body, t) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '', started = false, ended = false;
  const lines = (text) => {
    let out = '';
    buffer += text;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line.startsWith(':')) { out += t.comment(); continue; }
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      let e;
      try { e = JSON.parse(payload); } catch { continue; }
      out += e.error && !e.choices ? t.error(e.error.message ?? String(e.error)) : t.chunk(e);
    }
    return out;
  };
  return new ReadableStream({
    async pull(controller) {
      let out = started ? '' : t.start();
      started = true;
      while (!out) {
        const { done, value } = await reader.read().catch((err) => ({ done: true, err }));
        if (done) {
          if (!ended) { ended = true; controller.enqueue(encoder.encode(lines('\n') + t.end())); }
          controller.close();
          return;
        }
        out = lines(decoder.decode(value, { stream: true }));
      }
      controller.enqueue(encoder.encode(out));
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

// ---- OpenAI Responses API (Codex) ----------------------------------------------
// Request: instructions, input (a string or items), tools, tool_choice,
// max_output_tokens, text.format. Items: message (roles user, assistant,
// developer, system; input_text, output_text, input_image), function_call,
// function_call_output, custom_tool_call(_output); reasoning items are dropped
// (the next turn doesn't need them). Tools: function; Codex's `namespace`
// (MCP servers) flattened to `<namespace>__<name>`; `custom` (freeform, such as
// apply_patch) as a function with one `input` string, its grammar in the
// description; hosted ones (web_search, tool_search, local_shell) dropped.
export function responsesToChat(body) {
  if (!body || (body.input == null && !body.instructions)) throw new Error('body must be JSON with an input');
  if (body.previous_response_id) throw new Error('previous_response_id is not kept here: send the whole conversation as input');
  const names = toolNames(body.tools);
  const messages = [];
  if (body.instructions) messages.push({ role: 'system', content: String(body.instructions) });
  const items = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input ?? [];
  for (const it of items) {
    const type = it.type ?? (it.role ? 'message' : null);
    if (type === 'message') {
      const role = it.role === 'developer' ? 'system' : it.role;
      const content = typeof it.content === 'string' ? it.content : parts((it.content ?? []).map((p) => {
        if (p.type === 'input_text' || p.type === 'output_text' || p.type === 'text') return { type: 'text', text: p.text ?? '' };
        if (p.type === 'input_image') return { type: 'image_url', image_url: { url: p.image_url ?? p.url } };
        if (p.type === 'refusal') return { type: 'text', text: p.refusal ?? '' };
        return { type: 'skip' };
      }).filter((p) => p.type !== 'skip'));
      messages.push({ role, content });
    } else if (type === 'function_call') {
      callOn(messages, { id: it.call_id, name: it.namespace ? flat(it.namespace, it.name) : it.name, arguments: it.arguments });
    } else if (type === 'custom_tool_call') {
      callOn(messages, { id: it.call_id, name: it.name, arguments: { input: it.input ?? '' } });
    } else if (type === 'function_call_output' || type === 'custom_tool_call_output') {
      messages.push({ role: 'tool', tool_call_id: it.call_id, content: outputText(it.output) });
    }
  }
  const tools = [];
  for (const [name, t] of names) {
    tools.push({ type: 'function', function: { name, description: t.description ?? '', parameters: t.parameters ?? { type: 'object', properties: {} } } });
  }
  const out = { model: body.model, messages: tidy(messages), stream: body.stream === true };
  if (tools.length) out.tools = tools;
  const tc = body.tool_choice;
  if (tools.length && tc) out.tool_choice = typeof tc === 'string' ? tc : tc.name ? { type: 'function', function: { name: tc.name } } : 'auto';
  if (tools.length && body.parallel_tool_calls != null) out.parallel_tool_calls = body.parallel_tool_calls;
  if (body.max_output_tokens != null) out.max_tokens = body.max_output_tokens;
  if (body.temperature != null) out.temperature = body.temperature;
  if (body.top_p != null) out.top_p = body.top_p;
  if (body.reasoning?.effort) out.reasoning_effort = body.reasoning.effort;
  const f = body.text?.format;
  if (f?.type === 'json_schema') out.response_format = { type: 'json_schema', json_schema: { name: f.name ?? 'answer', schema: f.schema, strict: f.strict ?? true } };
  else if (f?.type === 'json_object') out.response_format = { type: 'json_object' };
  return out;
}

const flat = (ns, name) => (/_$/.test(ns) ? `${ns}${name}` : `${ns}__${name}`);

// The request's tools by the name the model sees: { kind, name, namespace, description, parameters }.
function toolNames(tools) {
  const out = new Map();
  const add = (t, namespace) => {
    if (t.type === 'function') {
      out.set(namespace ? flat(namespace, t.name) : t.name, { kind: 'function', name: t.name, namespace, description: t.description, parameters: t.parameters });
    } else if (t.type === 'custom') {
      const grammar = t.format?.definition ? `\n\nThe input follows this ${t.format.syntax ?? ''} grammar:\n${t.format.definition}` : '';
      out.set(namespace ? flat(namespace, t.name) : t.name, {
        kind: 'custom', name: t.name, namespace, description: `${t.description ?? ''}${grammar}`,
        parameters: { type: 'object', properties: { input: { type: 'string', description: 'The raw input for this tool.' } }, required: ['input'] },
      });
    }
  };
  for (const t of Array.isArray(tools) ? tools : []) {
    if (t.type === 'namespace') for (const inner of t.tools ?? []) add(inner, t.name);
    else add(t);
  }
  return out;
}

function outputText(output) {
  if (typeof output === 'string') return output;
  if (Array.isArray(output)) return output.map((p) => p.text ?? (p.type === 'input_image' ? '[image]' : '')).join('\n');
  return output == null ? '' : JSON.stringify(output);
}

// A tool call from the model as a Responses output item.
function callItem(names, call, id) {
  const t = names.get(call.name);
  if (t?.kind === 'custom') {
    let input = call.arguments;
    try { input = JSON.parse(call.arguments).input ?? call.arguments; } catch {}
    return { id, type: 'custom_tool_call', status: 'completed', call_id: call.id, name: t.name, input: String(input), ...(t.namespace ? { namespace: t.namespace } : {}) };
  }
  return {
    id, type: 'function_call', status: 'completed', call_id: call.id, name: t?.name ?? call.name,
    arguments: call.arguments || '{}', ...(t?.namespace ? { namespace: t.namespace } : {}),
  };
}

const responsesUsage = (u = {}) => {
  const input = u.prompt_tokens ?? 0, output = u.completion_tokens ?? 0;
  return {
    input_tokens: input, input_tokens_details: { cached_tokens: u.prompt_tokens_details?.cached_tokens ?? 0 },
    output_tokens: output, output_tokens_details: { reasoning_tokens: u.completion_tokens_details?.reasoning_tokens ?? 0 },
    total_tokens: u.total_tokens ?? input + output,
  };
};

const responseObject = (id, created_at, model, status, output, usage, extra = {}) => ({
  id, object: 'response', created_at, status, model, output, parallel_tool_calls: true, tool_choice: 'auto', tools: [],
  ...(usage ? { usage } : {}), ...extra,
});

// A chat.completion as a Responses `response` (stream: false).
export function responseOf(body, completion) {
  const names = toolNames(body.tools);
  const m = completion.choices?.[0]?.message ?? {};
  const output = [];
  if (m.reasoning_content) output.push({ id: uid('rs'), type: 'reasoning', summary: [], content: [{ type: 'reasoning_text', text: m.reasoning_content }] });
  if (m.content) output.push({ id: uid('msg'), type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: m.content, annotations: [] }] });
  for (const c of m.tool_calls ?? []) output.push(callItem(names, { id: c.id, name: c.function.name, arguments: c.function.arguments }, uid('fc')));
  const length = completion.choices?.[0]?.finish_reason === 'length';
  return responseObject(uid('resp'), now(), body.model, length ? 'incomplete' : 'completed', output, responsesUsage(completion.usage),
    length ? { incomplete_details: { reason: 'max_output_tokens' } } : {});
}

// The streamed one. What Codex reads (codex-rs/codex-api/src/sse/responses.rs):
// response.created, response.output_item.added/done (the items it keeps),
// response.output_text.delta, response.reasoning_text.delta, and
// response.completed with usage (input, output and total tokens as numbers);
// a stream that closes without it fails ("stream closed before
// response.completed"). The rest are sent for other clients and the SDKs.
export function responsesStream(body) {
  const names = toolNames(body.tools);
  const id = uid('resp'), created = now(), model = body.model;
  let seq = 0;
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`;
  const output = [];   // finished items, in order
  let open = null;     // the open message or reasoning item: { item, index, text }
  const calls = new Map(); // tool index -> { item, index, call }
  let usage = null, finish = null, failed = null;

  const close = () => {
    if (!open) return '';
    const { item, index, text } = open;
    open = null;
    let out;
    if (item.type === 'message') {
      const part = { type: 'output_text', text, annotations: [] };
      Object.assign(item, { status: 'completed', content: [part] });
      out = ev('response.output_text.done', { item_id: item.id, output_index: index, content_index: 0, text })
        + ev('response.content_part.done', { item_id: item.id, output_index: index, content_index: 0, part });
    } else {
      const part = { type: 'reasoning_text', text };
      item.content = [part];
      out = ev('response.reasoning_text.done', { item_id: item.id, output_index: index, content_index: 0, text })
        + ev('response.content_part.done', { item_id: item.id, output_index: index, content_index: 0, part });
    }
    output[index] = item;
    return out + ev('response.output_item.done', { output_index: index, item });
  };
  const opening = (type) => {
    if (open?.item.type === type) return '';
    let out = close();
    const index = output.length;
    output.push(null);
    const item = type === 'message'
      ? { id: uid('msg'), type: 'message', role: 'assistant', status: 'in_progress', content: [] }
      : { id: uid('rs'), type: 'reasoning', summary: [], content: [] };
    open = { item, index, text: '' };
    out += ev('response.output_item.added', { output_index: index, item });
    const part = type === 'message' ? { type: 'output_text', text: '', annotations: [] } : { type: 'reasoning_text', text: '' };
    out += ev('response.content_part.added', { item_id: item.id, output_index: index, content_index: 0, part });
    return out;
  };

  return {
    start: () => ev('response.created', { response: responseObject(id, created, model, 'in_progress', []) })
      + ev('response.in_progress', { response: responseObject(id, created, model, 'in_progress', []) }),
    comment: () => ': working\n\n',
    error(message) { failed = message; return ''; },
    chunk(e) {
      let out = '';
      if (e.usage) usage = e.usage;
      const c = e.choices?.[0];
      if (!c) return out;
      if (c.finish_reason) finish = c.finish_reason;
      const d = c.delta ?? {};
      if (d.reasoning_content) {
        out += opening('reasoning');
        open.text += d.reasoning_content;
        out += ev('response.reasoning_text.delta', { item_id: open.item.id, output_index: open.index, content_index: 0, delta: d.reasoning_content });
      }
      if (d.content) {
        out += opening('message');
        open.text += d.content;
        out += ev('response.output_text.delta', { item_id: open.item.id, output_index: open.index, content_index: 0, delta: d.content });
      }
      for (const t of d.tool_calls ?? []) {
        const key = t.index ?? 0;
        let s = calls.get(key);
        if (!s) {
          out += close();
          const call = { id: t.id || uid('call'), name: t.function?.name ?? '', arguments: '' };
          const kind = names.get(call.name)?.kind;
          s = { index: output.length, call, custom: kind === 'custom', item: { id: uid(kind === 'custom' ? 'ctc' : 'fc') } };
          output.push(null);
          calls.set(key, s);
          if (!s.custom) {
            const n = names.get(call.name);
            const added = { id: s.item.id, type: 'function_call', status: 'in_progress', call_id: call.id, name: n?.name ?? call.name, arguments: '', ...(n?.namespace ? { namespace: n.namespace } : {}) };
            out += ev('response.output_item.added', { output_index: s.index, item: added });
          }
        }
        if (t.function?.name && !s.call.name) s.call.name = t.function.name;
        const piece = t.function?.arguments;
        if (piece) {
          s.call.arguments += piece;
          if (!s.custom) out += ev('response.function_call_arguments.delta', { item_id: s.item.id, output_index: s.index, delta: piece });
        }
      }
      return out;
    },
    end() {
      let out = close();
      for (const s of calls.values()) {
        const item = callItem(names, s.call, s.item.id);
        if (s.custom) {
          out += ev('response.output_item.added', { output_index: s.index, item: { ...item, status: 'in_progress', input: '' } })
            + ev('response.custom_tool_call_input.done', { item_id: item.id, output_index: s.index, input: item.input });
        } else {
          out += ev('response.function_call_arguments.done', { item_id: item.id, output_index: s.index, arguments: item.arguments });
        }
        output[s.index] = item;
        out += ev('response.output_item.done', { output_index: s.index, item });
      }
      const items = output.filter(Boolean);
      const u = responsesUsage(usage ?? {});
      if (failed) {
        return out + ev('response.failed', { response: responseObject(id, created, model, 'failed', items, u, { error: { code: 'server_error', message: failed } }) });
      }
      if (finish === 'length') {
        return out + ev('response.incomplete', { response: responseObject(id, created, model, 'incomplete', items, u, { incomplete_details: { reason: 'max_output_tokens' } }) });
      }
      return out + ev('response.completed', { response: responseObject(id, created, model, 'completed', items, u) });
    },
  };
}

// ---- Anthropic Messages API (Claude Code) ----------------------------------------
// Request: system (a string or text blocks), messages with content blocks
// (text, image, tool_use, tool_result; thinking blocks are dropped), tools
// ({ name, description, input_schema }; server tools with a `type` dropped),
// tool_choice, max_tokens, stop_sequences, temperature, top_p. The model name
// is swapped by the caller (index.js courseModel).
export function messagesToChat(body) {
  if (!body || !Array.isArray(body.messages)) throw new Error('body must be JSON with a messages array');
  const messages = [];
  const system = typeof body.system === 'string' ? body.system
    : Array.isArray(body.system) ? body.system.map((b) => b.text ?? '').filter(Boolean).join('\n\n') : '';
  if (system) messages.push({ role: 'system', content: system });
  for (const m of body.messages) {
    if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
    const blocks = Array.isArray(m.content) ? m.content : [];
    if (m.role === 'assistant') {
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const msg = { role: 'assistant', content: text || null };
      const uses = blocks.filter((b) => b.type === 'tool_use');
      if (uses.length) msg.tool_calls = uses.map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: args(b.input) } }));
      if (msg.content == null && !msg.tool_calls) msg.content = '';
      messages.push(msg);
      continue;
    }
    // A user turn: tool results first (they answer the assistant's calls), then the rest.
    const seen = [];
    for (const b of blocks.filter((x) => x.type === 'tool_result')) {
      const inner = typeof b.content === 'string' ? [{ type: 'text', text: b.content }] : b.content ?? [];
      const text = inner.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
      messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: b.is_error ? `Error: ${text}` : text });
      seen.push(...inner.filter((x) => x.type === 'image'));
    }
    const rest = [...blocks.filter((b) => b.type !== 'tool_result'), ...seen].map((b) => {
      if (b.type === 'text') return { type: 'text', text: b.text };
      if (b.type === 'image') {
        const s = b.source ?? {};
        return { type: 'image_url', image_url: { url: s.type === 'base64' ? `data:${s.media_type};base64,${s.data}` : s.url } };
      }
      return null;
    }).filter(Boolean);
    if (rest.length) messages.push({ role: 'user', content: parts(rest) });
  }
  const out = { model: body.model, messages: tidy(messages), stream: body.stream === true };
  const tools = (Array.isArray(body.tools) ? body.tools : []).filter((t) => !t.type || t.type === 'custom')
    .map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.input_schema ?? { type: 'object', properties: {} } } }));
  if (tools.length) {
    out.tools = tools;
    const tc = body.tool_choice;
    if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'tool') out.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc?.type === 'none') out.tool_choice = 'none';
    else if (tc?.type === 'auto') out.tool_choice = 'auto';
    if (tc?.disable_parallel_tool_use) out.parallel_tool_calls = false;
  }
  if (body.max_tokens != null) out.max_tokens = body.max_tokens;
  if (body.temperature != null) out.temperature = body.temperature;
  if (body.top_p != null) out.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length) out.stop = body.stop_sequences;
  return out;
}

const stopReason = (finish, calls) => (calls ? 'tool_use' : finish === 'length' ? 'max_tokens' : 'end_turn');
const anthropicUsage = (u = {}) => ({
  input_tokens: Math.max(0, (u.prompt_tokens ?? 0) - (u.prompt_tokens_details?.cached_tokens ?? 0)),
  output_tokens: u.completion_tokens ?? 0,
  cache_read_input_tokens: u.prompt_tokens_details?.cached_tokens ?? 0,
  cache_creation_input_tokens: 0,
});

const parseInput = (a) => { try { return JSON.parse(a || '{}'); } catch { return {}; } };

// A chat.completion as an Anthropic message (stream: false). `model` is the name asked for.
export function messageOf(model, completion) {
  const c = completion.choices?.[0] ?? {};
  const m = c.message ?? {};
  const content = [];
  if (m.reasoning_content) content.push({ type: 'thinking', thinking: m.reasoning_content, signature: '' });
  if (m.content) content.push({ type: 'text', text: m.content });
  for (const t of m.tool_calls ?? []) content.push({ type: 'tool_use', id: t.id, name: t.function.name, input: parseInput(t.function.arguments) });
  return {
    id: uid('msg'), type: 'message', role: 'assistant', model, content,
    stop_reason: stopReason(c.finish_reason, m.tool_calls?.length), stop_sequence: null, usage: anthropicUsage(completion.usage),
  };
}

// The streamed one: message_start, content_block_start / _delta / _stop for each
// block (thinking, text, tool_use with input_json_delta), message_delta with
// the stop reason and usage, message_stop. The pool's "working" comments
// become `ping` events: Claude Code drops a stream with no bytes for a while.
export function messagesStream(model) {
  const id = uid('msg');
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  let index = -1, open = null; // open: 'thinking' | 'text' | `tool:<n>`
  let usage = null, finish = null, calls = 0;
  const close = () => {
    if (open == null) return '';
    open = null;
    return ev('content_block_stop', { index });
  };
  const opening = (kind, block) => {
    if (open === kind) return '';
    const out = close();
    index++;
    open = kind;
    return out + ev('content_block_start', { index, content_block: block });
  };
  return {
    start: () => ev('message_start', {
      message: { id, type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } },
    }),
    comment: () => ev('ping', {}),
    error: (message) => ev('error', { error: { type: 'api_error', message } }),
    chunk(e) {
      let out = '';
      if (e.usage) usage = e.usage;
      const c = e.choices?.[0];
      if (!c) return out;
      if (c.finish_reason) finish = c.finish_reason;
      const d = c.delta ?? {};
      if (d.reasoning_content) {
        out += opening('thinking', { type: 'thinking', thinking: '', signature: '' });
        out += ev('content_block_delta', { index, delta: { type: 'thinking_delta', thinking: d.reasoning_content } });
      }
      if (d.content) {
        out += opening('text', { type: 'text', text: '' });
        out += ev('content_block_delta', { index, delta: { type: 'text_delta', text: d.content } });
      }
      for (const t of d.tool_calls ?? []) {
        const kind = `tool:${t.index ?? 0}`;
        if (open !== kind) {
          calls++;
          out += opening(kind, { type: 'tool_use', id: t.id || uid('toolu'), name: t.function?.name ?? '', input: {} });
        }
        if (t.function?.arguments) out += ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: t.function.arguments } });
      }
      return out;
    },
    end() {
      const u = anthropicUsage(usage ?? {});
      return close()
        + ev('message_delta', { delta: { stop_reason: stopReason(finish, calls), stop_sequence: null }, usage: u })
        + ev('message_stop', {});
    },
  };
}

// POST /v1/messages/count_tokens: an estimate (about 4 characters a token);
// no model is asked, nothing is recorded.
export function countTokens(body) {
  const text = JSON.stringify([body?.system ?? '', body?.messages ?? [], body?.tools ?? []]);
  return { input_tokens: Math.ceil(text.length / 4) };
}
