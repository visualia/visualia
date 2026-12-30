// node apps/gateway/test/pool-tools-test.mjs
//
// pool/<model> with tools through the gateway (plans/local-coding.md section 2,
// join A): the real chat code from src/index.js, run in Node through the
// Trusted entrypoint, with a stand-in for `cloudflare:workers`, a fake pool
// (its event stream as the pool Worker writes it), a fake cloud model and a
// fake D1 that keeps the usage rows. Needs no network, no wrangler, no model.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const STUB = `export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
export const waitUntil = () => {};`;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: `data:text/javascript,${encodeURIComponent(STUB)}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const { Trusted } = await import('../src/index.js');

const sse = (parts) => new Response(new ReadableStream({
  start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); },
}), { headers: { 'content-type': 'text/event-stream', 'x-pool-served-by': 'node-person', 'x-pool-kind': 'node' } });
const data = (e) => `data: ${JSON.stringify(e)}\n\n`;
const chunk = (delta, finish_reason = null) => data({ object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] });

const CALL = { id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Tartu"}' } };
const POOL_CALLS = [
  ': working\n\n',
  chunk({ role: 'assistant', tool_calls: [{ index: 0, ...CALL }] }),
  chunk({}, 'tool_calls'),
  data({ choices: [], usage: { prompt_tokens: 210, completion_tokens: 18, energy_j: 41.5, energy_net_j: 30.2, sys_energy_j: 55, energy_source: 'macmon' } }),
  'data: [DONE]\n\n',
];
const WEATHER = { type: 'function', function: { name: 'get_weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } } };

// One test's world: what the pool answers, what the cloud answers, the rows.
function world({ pool, cloud }) {
  const rows = [], asked = { pool: [], cloud: [] }, waits = [];
  const env = {
    DEFAULT_MODEL: '@cf/test/cloud-model',
    AI_GATEWAY_ID: 'test',
    DB: {
      prepare: (sql) => ({
        bind: (...v) => ({
          first: async () => (sql.includes('FROM people') ? { person_id: 'p1', school_id: 'eka', role: 'student' } : null),
          run: async () => { if (sql.includes('INSERT INTO usage')) rows.push(row(v)); },
        }),
      }),
    },
    POOL: {
      models: async () => [{ name: 'gemma4-26b' }, { name: 'qwen3.5-9b' }],
      fetch: async (url, init) => { asked.pool.push(JSON.parse(init.body)); return pool(); },
    },
    AI: { run: async (model, input) => { asked.cloud.push({ model, input }); return cloud(input).body; } },
  };
  const ctx = { waitUntil: (p) => waits.push(p) };
  const call = async (body) => {
    const res = await new Trusted(ctx, env).fetch(new Request('https://gateway/v1/chat/completions', {
      method: 'POST', headers: { 'x-visualia-person': 'p1' }, body: JSON.stringify(body),
    }));
    const text = await res.text();
    await Promise.all(waits);
    return { res, text };
  };
  return { call, rows, asked };
}
const COLS = ['school_id', 'person_id', 'project_id', 'model', 'tokens_in', 'tokens_cache_read', 'tokens_cache_write', 'tokens_out',
  'tokens_reasoning', 'neurons', 'latency_ms', 'first_token_ms', 'streamed', 'cost_usd', 'ok', 'error', 'energy_j', 'energy_net_j',
  'sys_energy_j', 'energy_source', 'served_by', 'served_kind'];
const row = (v) => Object.fromEntries(COLS.map((k, i) => [k, v[i]]));
const events = (text) => text.split('\n\n').filter((b) => b.startsWith('data: ') && b !== 'data: [DONE]').map((b) => JSON.parse(b.slice(6)));
const noCloud = () => { throw new Error('the cloud was asked'); };
const ask = { model: 'pool/gemma4-26b', messages: [{ role: 'user', content: 'Weather in Tartu?' }], tools: [WEATHER], tool_choice: 'auto', max_tokens: 16_000 };

// ---- 1. without streaming: one answer with the tool calls, one usage row ---------
{
  const w = world({ pool: () => sse(POOL_CALLS), cloud: noCloud });
  const { res, text } = await w.call(ask);
  assert.equal(res.status, 200);
  const body = JSON.parse(text);
  assert.deepEqual(w.asked.pool[0].input.tools, [WEATHER], 'tools reach the pool');
  assert.equal(w.asked.pool[0].input.tool_choice, 'auto');
  assert.deepEqual(body.choices[0].message, { role: 'assistant', content: null, tool_calls: [CALL] });
  assert.equal(body.choices[0].finish_reason, 'tool_calls');
  assert.equal(body.visualia.served_by, 'node-person');
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].model, 'pool/gemma4-26b');
  assert.equal(w.rows[0].ok, 1);
  assert.equal(w.rows[0].tokens_out, 18);
  assert.equal(w.rows[0].energy_j, 41.5);
  assert.equal(w.rows[0].served_kind, 'node');
  assert.ok(w.rows[0].first_token_ms != null, 'a tool call counts as the first token');
}

// ---- 2. streaming: the call chunks and the working comment pass through ----------
{
  const w = world({ pool: () => sse(POOL_CALLS), cloud: noCloud });
  const { text } = await w.call({ ...ask, stream: true });
  assert.ok(text.includes(': working\n\n'), 'the working comment reaches the caller');
  const ev = events(text);
  assert.deepEqual(ev[0].choices[0].delta.tool_calls, [{ index: 0, ...CALL }]);
  assert.equal(ev[1].choices[0].finish_reason, 'tool_calls');
  assert.ok(text.trim().endsWith('data: [DONE]'));
  assert.equal(w.rows.length, 1);
}

// ---- 3. the next step, with the tool's answer, is its own row ---------------------
{
  const w = world({ pool: () => sse([chunk({ content: 'Snowy, -3 C.' }), chunk({}, 'stop'), data({ choices: [], usage: { prompt_tokens: 260, completion_tokens: 6 } }), 'data: [DONE]\n\n']), cloud: noCloud });
  const { text } = await w.call({ ...ask, messages: [...ask.messages, { role: 'assistant', content: null, tool_calls: [CALL] }, { role: 'tool', tool_call_id: 'call_1', content: '-3 C, snow' }] });
  assert.equal(JSON.parse(text).choices[0].message.content, 'Snowy, -3 C.');
  assert.equal(w.asked.pool[0].input.messages[2].role, 'tool');
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].tokens_out, 6);
}

// ---- 4. the worker leaves mid-turn: an error, no other model ---------------------
{
  const w = world({ pool: () => sse([chunk({ content: 'Let me check' }), data({ pool_error: 'worker left', deltas: 1 })]), cloud: noCloud });
  const { res, text } = await w.call(ask);
  assert.equal(res.status, 502);
  assert.match(JSON.parse(text).detail, /stopped mid-answer \(worker left\); ask again/);
  assert.equal(w.asked.cloud.length, 0);
  assert.equal(w.rows.length, 1);
  assert.equal(w.rows[0].ok, 0);
  assert.equal(w.rows[0].error, 'worker left');

  const s = world({ pool: () => sse([chunk({ content: 'Let me check' }), data({ pool_error: 'worker left', deltas: 1 })]), cloud: noCloud });
  const streamed = await s.call({ ...ask, stream: true });
  assert.match(events(streamed.text).find((e) => e.error).error.message, /worker left/);
  assert.ok(streamed.text.trim().endsWith('data: [DONE]'));
}

// ---- 5. no computer with tools: the cloud takes the whole turn, tools and all ----
{
  const cloud = () => sse([
    chunk({ tool_calls: [{ index: 0, id: 'call_c', type: 'function', function: { name: 'get_weather', arguments: '' } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '{"city":' } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '"Tartu"}' } }] }),
    chunk({}, 'tool_calls'),
    data({ choices: [], usage: { prompt_tokens: 300, completion_tokens: 20 } }),
    'data: [DONE]\n\n',
  ]);
  const w = world({ pool: () => Response.json({ error: 'no worker online for this model with tools' }, { status: 503 }), cloud });
  const body = JSON.parse((await w.call(ask)).text);
  assert.deepEqual(w.asked.cloud[0].input.tools, [WEATHER], 'tools reach the cloud model');
  assert.deepEqual(body.choices[0].message.tool_calls, [{ id: 'call_c', type: 'function', function: { name: 'get_weather', arguments: '{"city":"Tartu"}' } }]);
  assert.equal(body.choices[0].finish_reason, 'tool_calls');
  assert.equal(body.visualia.served_by, 'cloud');
  assert.equal(body.visualia.reason, 'no worker online for this model with tools');
  assert.deepEqual(w.rows.map((r) => r.model), ['@cf/test/cloud-model']);
}

// ---- 6. plain text, worker leaves mid-answer: the cloud still continues it --------
{
  const cloud = () => sse([chunk({ content: 'and the rest.' }), chunk({}, 'stop'), data({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 4 } }), 'data: [DONE]\n\n']);
  const w = world({ pool: () => sse([chunk({ content: 'The start' }), data({ pool_error: 'worker left', deltas: 1 })]), cloud });
  const body = JSON.parse((await w.call({ model: 'pool/gemma4-26b', messages: [{ role: 'user', content: 'Write a line.' }] })).text);
  assert.equal(body.choices[0].message.content, 'The start and the rest.');
  assert.deepEqual(w.rows.map((r) => [r.model, r.ok]), [['pool/gemma4-26b', 0], ['@cf/test/cloud-model', 1]]);
}

console.log('pool-tools-test: 6 cases pass (calls whole, streaming, next step, worker left, cloud with tools, text continues)');
