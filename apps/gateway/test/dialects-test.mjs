// node apps/gateway/test/dialects-test.mjs
//
// The agent tools' dialects through the public gateway (src/index.js default
// fetch): OpenAI chat chunks always in OpenAI's shape, /v1/responses (Codex),
// /v1/messages (Claude Code), count_tokens and /v1/models. A fake key lookup,
// cloud model, pool and D1 that keeps the usage rows; no network, no wrangler.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const STUB = `export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export const waitUntil = () => {};`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: `data:text/javascript,${encodeURIComponent(STUB)}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const gateway = (await import('../src/index.js')).default;

const enc = new TextEncoder();
const stream = (parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(enc.encode(p)); c.close(); } });
const sse = (parts, headers = {}) => new Response(stream(parts), { headers: { 'content-type': 'text/event-stream', ...headers } });
const data = (e) => `data: ${JSON.stringify(e)}\n\n`;
const chunk = (delta, finish_reason = null) => data({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] });
const DONE = 'data: [DONE]\n\n';
const KEY = 'TEST-KEYS';

const COLS = ['school_id', 'person_id', 'project_id', 'model', 'tokens_in', 'tokens_cache_read', 'tokens_cache_write', 'tokens_out',
  'tokens_reasoning', 'neurons', 'latency_ms', 'first_token_ms', 'streamed', 'cost_usd', 'ok', 'error', 'energy_j', 'energy_net_j',
  'sys_energy_j', 'energy_source', 'served_by', 'served_kind'];
const row = (v) => Object.fromEntries(COLS.map((k, i) => [k, v[i]]));

// One test's world. `cloud(input)` answers: an object (not streamed) or a list of SSE parts.
function world({ cloud = () => { throw new Error('the cloud was asked'); }, pool = null, vars = {} } = {}) {
  const rows = [], asked = { cloud: [], pool: [] }, waits = [];
  const env = {
    DEFAULT_MODEL: '@cf/test/cloud-model', AI_GATEWAY_ID: 'test', ...vars,
    KEY_LIMIT: { limit: async () => ({ success: true }) },
    DB: {
      prepare: (sql) => ({
        bind: (...v) => ({
          first: async () => (sql.includes('FROM keys') && v[0] === KNOWN ? { person_id: 'p1', school_id: 'eka', role: 'student' } : null),
          run: async () => { if (sql.includes('INSERT INTO usage')) rows.push(row(v)); },
        }),
      }),
    },
    POOL: {
      models: async () => [{ name: 'gemma4-26b' }],
      fetch: async (url, init) => { asked.pool.push(JSON.parse(init.body)); return pool(); },
    },
    AI: {
      run: async (model, input) => {
        asked.cloud.push({ model, input });
        const a = cloud(input);
        return Array.isArray(a) ? stream(a) : a;
      },
    },
  };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const call = async (path, body, headers = { authorization: `Bearer ${KEY}` }, method = 'POST') => {
    const res = await gateway.fetch(new Request(`https://gw.test${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}),
    }), env, ctx);
    const text = await res.text();
    await Promise.all(waits);
    return { res, text, json: () => JSON.parse(text) };
  };
  return { call, rows, asked };
}
const KNOWN = await (async () => {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(KEY.toUpperCase().replace(/[^A-Z]/g, '')));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
})();

// OpenAI chat SSE -> events (data lines only).
const chunks = (text) => text.split('\n\n').filter((b) => b.startsWith('data: ') && b !== 'data: [DONE]').map((b) => JSON.parse(b.slice(6)));
// Named SSE (Responses, Anthropic) -> [{ event, data }].
const named = (text) => text.split('\n\n').filter((b) => b.startsWith('event: ')).map((b) => {
  const [e, d] = b.split('\n');
  return { event: e.slice(7), data: JSON.parse(d.slice(6)) };
});
// What the AI SDK's OpenAI-compatible chunk schema needs: choices a list, each with a delta object.
const openAIChunk = (c) => c.object === 'chat.completion.chunk' && typeof c.id === 'string' && Array.isArray(c.choices)
  && c.choices.every((x) => typeof x.index === 'number' && x.delta && typeof x.delta === 'object');

const WEATHER = { type: 'function', function: { name: 'get_weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } } };
const USAGE = { prompt_tokens: 120, completion_tokens: 9, total_tokens: 129 };

// Workers AI: OpenAI chunks, then its own last chunk { response: '', usage } (the bug).
const MIXED = [
  chunk({ role: 'assistant', reasoning: 'Thinking.' }),
  chunk({ content: 'Hello' }),
  chunk({ content: ' there.' }),
  chunk({}, 'stop'),
  data({ response: '', usage: USAGE }),
  DONE,
];
// Workers AI's own shape with a tool call, no finish_reason anywhere, a partial usage on each event.
const NATIVE_CALL = [
  data({ response: '', p: 'abc', usage: { prompt_tokens: 120, completion_tokens: 0 } }),
  data({ response: '', tool_calls: [{ name: 'get_weather', arguments: { city: 'Tartu' } }], usage: { prompt_tokens: 0, completion_tokens: 8 } }),
  data({ response: '', usage: USAGE }),
  DONE,
];
// OpenAI-shaped streamed tool call.
const OPENAI_CALL = [
  chunk({ tool_calls: [{ index: 0, id: 'call_c', type: 'function', function: { name: 'get_weather', arguments: '' } }] }),
  chunk({ tool_calls: [{ index: 0, function: { arguments: '{"city":' } }] }),
  chunk({ tool_calls: [{ index: 0, function: { arguments: '"Tartu"}' } }] }),
  chunk({}, 'tool_calls'),
  data({ response: '', usage: USAGE }),
  DONE,
];

let cases = 0;

// ---- 1. chat stream, mixed shapes: every event an OpenAI chunk -------------------
{
  const w = world({ cloud: () => MIXED });
  const { res, text } = await w.call('/v1/chat/completions', { messages: [{ role: 'user', content: 'Hi' }], stream: true });
  assert.equal(res.status, 200);
  const ev = chunks(text);
  assert.ok(ev.every(openAIChunk), `every chunk OpenAI-shaped: ${JSON.stringify(ev.filter((c) => !openAIChunk(c)))}`);
  assert.ok(!text.includes('"response"'), 'no Workers AI fields left');
  assert.equal(ev[0].choices[0].delta.reasoning_content, 'Thinking.', 'reasoning as reasoning_content');
  assert.equal(ev.map((c) => c.choices[0]?.delta.content ?? '').join(''), 'Hello there.');
  assert.equal(ev.filter((c) => c.choices[0]?.finish_reason).length, 1, 'one finish chunk');
  const last = ev.at(-1);
  assert.deepEqual(last.choices, [], 'the usage chunk has choices: []');
  assert.deepEqual(last.usage, USAGE);
  assert.ok(text.trim().endsWith('data: [DONE]'));
  assert.equal(w.rows.length, 1);
  assert.deepEqual([w.rows[0].tokens_in, w.rows[0].tokens_out, w.rows[0].ok, w.rows[0].streamed], [120, 9, 1, 1]);
  cases++;
}

// ---- 2. chat stream, Workers AI's own tool call: deltas + a made finish ----------
{
  const w = world({ cloud: () => NATIVE_CALL });
  const { text } = await w.call('/v1/chat/completions', { messages: [{ role: 'user', content: 'Weather?' }], tools: [WEATHER], stream: true });
  const ev = chunks(text);
  assert.ok(ev.every(openAIChunk));
  const call = ev.find((c) => c.choices[0]?.delta.tool_calls).choices[0].delta.tool_calls[0];
  assert.equal(call.index, 0);
  assert.equal(call.type, 'function');
  assert.equal(call.function.name, 'get_weather');
  assert.equal(call.function.arguments, '{"city":"Tartu"}', 'arguments as a JSON string');
  assert.equal(ev.at(-2).choices[0].finish_reason, 'tool_calls', 'finish before usage');
  assert.deepEqual(ev.at(-1).choices, []);
  assert.equal(ev.filter((c) => c.usage).length, 1, 'one usage chunk, the last');
  assert.deepEqual(ev.at(-1).usage, USAGE);
  assert.equal(w.rows.length, 1);
  assert.ok(w.rows[0].first_token_ms != null);
  cases++;
}

// ---- 3. chat, not streamed: Workers AI's own shape with a tool call --------------
{
  const w = world({ cloud: () => ({ response: null, tool_calls: [{ name: 'get_weather', arguments: { city: 'Tartu' } }], usage: USAGE }) });
  const body = (await w.call('/v1/chat/completions', { messages: [{ role: 'user', content: 'Weather?' }], tools: [WEATHER] })).json();
  assert.equal(body.object, 'chat.completion');
  assert.ok(body.id);
  assert.equal(body.choices[0].message.content, null);
  assert.deepEqual(body.choices[0].message.tool_calls[0].function, { name: 'get_weather', arguments: '{"city":"Tartu"}' });
  assert.equal(body.choices[0].finish_reason, 'tool_calls');
  assert.deepEqual(body.usage, USAGE);
  const plain = world({ cloud: () => ({ response: 'Hi.', usage: { prompt_tokens: 3, completion_tokens: 1 } }) });
  const p = (await plain.call('/v1/chat/completions', { messages: [{ role: 'user', content: 'Hi' }] })).json();
  assert.equal(p.choices[0].message.content, 'Hi.');
  assert.equal(p.usage.total_tokens, 4);
  assert.equal(w.rows.length + plain.rows.length, 2);
  cases++;
}

// ---- 4. chat stream through the pool: chunks get id/object, finish, usage --------
{
  const pool = () => sse([': working\n\n', data({ choices: [{ delta: { content: 'Tere.' } }] }), data({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
    data({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } }), DONE], { 'x-pool-served-by': 'node-1', 'x-pool-kind': 'node' });
  const w = world({ pool });
  const { text } = await w.call('/v1/chat/completions', { model: 'pool/gemma4-26b', messages: [{ role: 'user', content: 'Say hi' }], stream: true });
  const ev = chunks(text);
  assert.ok(ev.every(openAIChunk), JSON.stringify(ev));
  assert.ok(text.includes(': working'));
  assert.equal(ev.filter((c) => c.choices[0]?.finish_reason).length, 1);
  assert.deepEqual(ev.at(-1).usage, { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 });
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].served_by, 'node-1');
  cases++;
}

// ---- 5. x-api-key works; a wrong key is 401 in each dialect's shape ---------------
{
  const w = world({ cloud: () => ({ response: 'ok', usage: USAGE }) });
  assert.equal((await w.call('/v1/chat/completions', { messages: [{ role: 'user', content: 'a' }] }, { 'x-api-key': KEY })).res.status, 200);
  const bad = { authorization: 'Bearer NOPE-NOPE' };
  const a = await w.call('/v1/messages', { model: 'claude-x', max_tokens: 10, messages: [] }, bad);
  assert.equal(a.res.status, 401);
  assert.deepEqual(a.json(), { type: 'error', error: { type: 'authentication_error', message: 'invalid or missing course key' } });
  const r = await w.call('/v1/responses', { input: 'hi' }, bad);
  assert.equal(r.res.status, 401);
  assert.equal(r.json().error.message, 'invalid or missing course key');
  cases++;
}

// ---- 6. /v1/responses streamed (Codex): reasoning, text, then a function call ----
{
  const w = world({
    cloud: () => [
      chunk({ reasoning_content: 'Need the weather.' }),
      chunk({ content: 'Checking.' }),
      ...OPENAI_CALL,
    ],
  });
  const body = {
    model: '@cf/test/cloud-model', stream: true, instructions: 'You are Codex.', store: false, tool_choice: 'auto', parallel_tool_calls: false,
    input: [
      { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'Sandbox: read-only.' }] },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Weather in Tartu?' }] },
    ],
    tools: [{ type: 'function', name: 'get_weather', description: 'Weather', strict: false, parameters: WEATHER.function.parameters }, { type: 'web_search' }],
  };
  const { res, text } = await w.call('/v1/responses', body);
  assert.equal(res.headers.get('content-type').split(';')[0], 'text/event-stream');
  const input = w.asked.cloud[0].input;
  assert.deepEqual(input.messages, [
    { role: 'system', content: 'You are Codex.\n\nSandbox: read-only.' },
    { role: 'user', content: 'Weather in Tartu?' },
  ], 'instructions and developer text as one system message');
  assert.deepEqual(input.tools.map((t) => t.function.name), ['get_weather'], 'hosted tools dropped');
  assert.equal(input.parallel_tool_calls, false);
  const ev = named(text);
  const types = ev.map((e) => e.event);
  assert.equal(types[0], 'response.created');
  assert.equal(types.at(-1), 'response.completed');
  assert.ok(ev.every((e) => e.event === e.data.type), 'event names match the data type');
  assert.deepEqual(ev.map((e) => e.data.sequence_number), ev.map((_, i) => i));
  assert.equal(ev.filter((e) => e.event === 'response.output_text.delta').map((e) => e.data.delta).join(''), 'Checking.');
  assert.equal(ev.filter((e) => e.event === 'response.function_call_arguments.delta').map((e) => e.data.delta).join(''), '{"city":"Tartu"}');
  const done = ev.filter((e) => e.event === 'response.output_item.done').map((e) => e.data.item);
  assert.deepEqual(done.map((i) => i.type), ['reasoning', 'message', 'function_call']);
  assert.equal(done[0].content[0].text, 'Need the weather.');
  assert.deepEqual(done[1].content, [{ type: 'output_text', text: 'Checking.', annotations: [] }]);
  assert.deepEqual([done[2].call_id, done[2].name, done[2].arguments], ['call_c', 'get_weather', '{"city":"Tartu"}']);
  const completed = ev.at(-1).data.response;
  assert.equal(completed.status, 'completed');
  assert.deepEqual(completed.output.map((i) => i.type), ['reasoning', 'message', 'function_call']);
  assert.deepEqual(completed.usage, { input_tokens: 120, input_tokens_details: { cached_tokens: 0 }, output_tokens: 9, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 129 });
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].tokens_out, 9);
  cases++;
}

// ---- 7. /v1/responses, the next turn: history with the call and its output ------
{
  const w = world({ cloud: () => ({ response: 'Snowy, -3 C.', usage: USAGE }) });
  const body = (await w.call('/v1/responses', {
    model: '@cf/test/cloud-model',
    input: [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Weather in Tartu?' }] },
      { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: null },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Checking.' }] },
      { type: 'function_call', call_id: 'call_c', name: 'get_weather', arguments: '{"city":"Tartu"}' },
      { type: 'function_call', call_id: 'call_d', name: 'lookup', namespace: 'mcp__docs__', arguments: '{}' },
      { type: 'function_call_output', call_id: 'call_c', output: '-3 C, snow' },
      { type: 'function_call_output', call_id: 'call_d', output: [{ type: 'input_text', text: 'none' }] },
    ],
    tools: [
      WEATHER.function && { type: 'function', name: 'get_weather', parameters: WEATHER.function.parameters },
      { type: 'namespace', name: 'mcp__docs__', description: '', tools: [{ type: 'function', name: 'lookup', parameters: { type: 'object', properties: {} } }] },
    ],
  })).json();
  const m = w.asked.cloud[0].input.messages;
  assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'tool', 'tool']);
  assert.equal(m[1].content, 'Checking.');
  assert.deepEqual(m[1].tool_calls.map((c) => [c.id, c.function.name]), [['call_c', 'get_weather'], ['call_d', 'mcp__docs__lookup']]);
  assert.deepEqual(m.slice(2).map((x) => [x.tool_call_id, x.content]), [['call_c', '-3 C, snow'], ['call_d', 'none']]);
  assert.deepEqual(w.asked.cloud[0].input.tools.map((t) => t.function.name), ['get_weather', 'mcp__docs__lookup']);
  assert.equal(body.object, 'response');
  assert.equal(body.status, 'completed');
  assert.equal(body.output[0].content[0].text, 'Snowy, -3 C.');
  assert.equal(body.usage.total_tokens, 129);
  assert.equal(w.rows.length, 1);
  const refused = await w.call('/v1/responses', { input: 'hi', previous_response_id: 'resp_1' });
  assert.equal(refused.res.status, 400);
  cases++;
}

// ---- 8. /v1/responses: a freeform (custom) tool and a namespaced call come back ---
{
  const w = world({
    cloud: () => [
      chunk({ tool_calls: [{ index: 0, id: 'call_p', type: 'function', function: { name: 'apply_patch', arguments: '{"input":"*** Begin Patch\\n*** End Patch"}' } }] }),
      chunk({ tool_calls: [{ index: 1, id: 'call_n', type: 'function', function: { name: 'mcp__docs__lookup', arguments: '{}' } }] }),
      chunk({}, 'tool_calls'), data({ response: '', usage: USAGE }), DONE,
    ],
  });
  const { text } = await w.call('/v1/responses', {
    model: '@cf/test/cloud-model', stream: true, input: 'Patch it.',
    tools: [
      { type: 'custom', name: 'apply_patch', description: 'Edit files.', format: { type: 'grammar', syntax: 'lark', definition: 'start: "*** Begin Patch"' } },
      { type: 'namespace', name: 'mcp__docs__', description: '', tools: [{ type: 'function', name: 'lookup', parameters: { type: 'object', properties: {} } }] },
    ],
  });
  const tool = w.asked.cloud[0].input.tools[0].function;
  assert.equal(tool.name, 'apply_patch');
  assert.match(tool.description, /lark grammar/);
  assert.deepEqual(tool.parameters.required, ['input']);
  const items = named(text).at(-1).data.response.output;
  assert.deepEqual(items[0], { id: items[0].id, type: 'custom_tool_call', status: 'completed', call_id: 'call_p', name: 'apply_patch', input: '*** Begin Patch\n*** End Patch' });
  assert.deepEqual([items[1].type, items[1].name, items[1].namespace], ['function_call', 'lookup', 'mcp__docs__']);
  cases++;
}

// ---- 9. /v1/messages streamed (Claude Code): text then tool_use, Claude name mapped
{
  const w = world({ cloud: () => [chunk({ content: 'Let me look.' }), ...OPENAI_CALL], vars: { CLAUDE_MODELS: '{"haiku":"@cf/test/small","default":"@cf/test/cloud-model"}' } });
  const { res, text } = await w.call('/v1/messages?beta=true', {
    model: 'claude-sonnet-5-5', max_tokens: 4096, stream: true,
    system: [{ type: 'text', text: 'x-anthropic-billing-header: cc_version=2.1' }, { type: 'text', text: 'You are Claude Code.', cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Weather in Tartu?' }] }],
    tools: [{ name: 'get_weather', description: 'Weather', input_schema: WEATHER.function.parameters }, { type: 'web_search_20250305', name: 'web_search' }],
    tool_choice: { type: 'auto' }, thinking: { type: 'enabled', budget_tokens: 1024 },
  }, { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'claude-code-20250219' });
  assert.equal(res.status, 200);
  assert.equal(w.asked.cloud[0].model, '@cf/test/cloud-model', 'sonnet -> default');
  const input = w.asked.cloud[0].input;
  assert.equal(input.messages[0].role, 'system');
  assert.match(input.messages[0].content, /You are Claude Code/);
  assert.equal(input.messages[1].content, 'Weather in Tartu?');
  assert.deepEqual(input.tools.map((t) => t.function.name), ['get_weather']);
  assert.equal(input.max_tokens, 4096);
  const ev = named(text);
  assert.deepEqual(ev.map((e) => e.event), [
    'message_start',
    'content_block_start', 'content_block_delta', 'content_block_stop',
    'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop',
    'message_delta', 'message_stop',
  ]);
  assert.equal(ev[0].data.message.model, 'claude-sonnet-5-5');
  assert.deepEqual(ev[4].data.content_block, { type: 'tool_use', id: 'call_c', name: 'get_weather', input: {} });
  assert.equal(ev.filter((e) => e.data.delta?.type === 'input_json_delta').map((e) => e.data.delta.partial_json).join(''), '{"city":"Tartu"}');
  assert.deepEqual(ev[8].data.delta, { stop_reason: 'tool_use', stop_sequence: null });
  assert.equal(ev[8].data.usage.output_tokens, 9);
  assert.equal(ev[8].data.usage.input_tokens, 120);
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].model, '@cf/test/cloud-model');

  const small = world({ cloud: () => ({ response: 'ok', usage: USAGE }), vars: { CLAUDE_MODELS: '{"haiku":"@cf/test/small"}' } });
  await small.call('/v1/messages', { model: 'claude-haiku-5-5-20261001', max_tokens: 10, messages: [{ role: 'user', content: 'a' }] });
  assert.equal(small.asked.cloud[0].model, '@cf/test/small', 'haiku -> the table');
  cases++;
}

// ---- 10. /v1/messages, the next turn (tool_result) not streamed, through the pool -
{
  const pool = () => sse([data({ choices: [{ delta: { content: 'Snowy.' } }] }), data({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
    data({ choices: [], usage: { prompt_tokens: 40, completion_tokens: 2 } }), DONE], { 'x-pool-served-by': 'node-1', 'x-pool-kind': 'node' });
  const w = world({ pool });
  const body = (await w.call('/v1/messages', {
    model: 'pool/gemma4-26b', max_tokens: 1000,
    messages: [
      { role: 'user', content: 'Weather in Tartu?' },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'hm', signature: 's' }, { type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Tartu' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: '-3 C' }] }, { type: 'text', text: 'Short, please.' }] },
    ],
    tools: [{ name: 'get_weather', input_schema: WEATHER.function.parameters }],
  }, { authorization: `Bearer ${KEY}` })).json();
  const m = w.asked.pool[0].input.messages;
  assert.deepEqual(m.map((x) => x.role), ['user', 'assistant', 'tool', 'user']);
  assert.deepEqual(m[1], { role: 'assistant', content: 'Checking.', tool_calls: [{ id: 'toolu_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Tartu"}' } }] });
  assert.deepEqual(m[2], { role: 'tool', tool_call_id: 'toolu_1', content: '-3 C' });
  assert.equal(m[3].content, 'Short, please.');
  assert.equal(body.type, 'message');
  assert.equal(body.model, 'pool/gemma4-26b');
  assert.deepEqual(body.content, [{ type: 'text', text: 'Snowy.' }]);
  assert.equal(body.stop_reason, 'end_turn');
  assert.deepEqual(body.usage, { input_tokens: 40, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].served_by, 'node-1');
  cases++;
}

// ---- 11. /v1/messages: a failed model call is an Anthropic error, still one row ---
{
  const w = world({ cloud: () => { throw new Error('3040: Capacity temporarily exceeded (429)'); } });
  const r = await w.call('/v1/messages', { model: 'claude-opus-5-5', max_tokens: 10, stream: true, messages: [{ role: 'user', content: 'a' }] });
  assert.equal(r.res.status, 429);
  assert.equal(r.json().error.type, 'rate_limit_error');
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].ok, 0);
  cases++;
}

// ---- 12. count_tokens and /v1/models: no model call, no row ----------------------
{
  const w = world();
  const t = (await w.call('/v1/messages/count_tokens', { model: 'claude-x', messages: [{ role: 'user', content: 'a'.repeat(400) }] }, { 'x-api-key': KEY })).json();
  assert.ok(t.input_tokens >= 100 && t.input_tokens < 130);
  const list = (await w.call('/v1/models', null, { authorization: `Bearer ${KEY}` }, 'GET')).json();
  assert.equal(list.object, 'list');
  assert.deepEqual(list.data.map((x) => x.id), ['@cf/test/cloud-model', 'pool/qwen2.5-1.5b', 'pool/qwen3-4b', 'pool/gemma4-26b']);
  assert.equal(w.rows.length, 0);
  cases++;
}

console.log(`dialects-test: ${cases} cases pass (chat chunks mixed, own tool call, not streamed, pool; keys; responses stream, next turn, custom tools; messages stream, next turn on the pool, failure; count_tokens, models)`);
