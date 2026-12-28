// The studio's side of a page model in the pool (plans/local-coding.md section 2, step 3):
// the collector notices when the pool's computer stops mid-step and when a paid model took over.
import assert from 'node:assert/strict';
import { collector } from '../src/files.js';

{ // the pool's computer stopped mid-step: the gateway sends an error event, as OpenAI does
  const out = collector();
  out.push({ choices: [{ index: 0, delta: { content: 'Writing' }, finish_reason: null }] });
  out.push({ error: { message: 'the computer in the pool stopped mid-answer (worker left); ask again' } });
  assert.match(out.error, /worker left/);
}
{ // no computer in the pool could take it: the gateway names the paid model it gave the step to
  const out = collector();
  out.push({ object: 'chat.completion.chunk', model: '@cf/test/cloud', choices: [], visualia: { served_by: 'cloud', model: '@cf/test/cloud', reason: 'no worker online' } });
  out.push({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'write', arguments: '{"path":"index.html"}' } }] }, finish_reason: 'tool_calls' }] });
  assert.equal(out.served, '@cf/test/cloud');
  assert.equal(out.error, undefined);
  assert.equal(out.calls[0].name, 'write');
}
{ // an ordinary step: neither
  const out = collector();
  out.push({ choices: [{ index: 0, delta: { content: 'hi' }, finish_reason: 'stop' }] });
  assert.equal(out.error ?? out.served, undefined);
}
console.log('pool-model-test: 3 cases pass');
