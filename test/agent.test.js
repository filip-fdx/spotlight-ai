'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Agent } = require('../src/agent');

/** A turn that used `steps` tools, each returning `chars` characters, the way a long search does. */
function turn(question, steps, chars, answer) {
  const messages = [{ role: 'user', content: question }];
  for (let i = 0; i < steps; i++) {
    messages.push({ role: 'assistant', content: '', tool_calls: [{ id: `call_${i}`, type: 'function', function: { name: 'search_documents', arguments: `{"query":"try ${i}"}` } }] });
    messages.push({ role: 'tool', tool_call_id: `call_${i}`, content: `result ${i}: ${'x'.repeat(chars)}` });
  }
  messages.push({ role: 'assistant', content: answer });
  return messages;
}

test('"continue" after a long turn still knows what was asked and tried', () => {
  const agent = new Agent({});
  agent.history = [...turn('which document mentions a 30 day notice', 20, 5800, 'Stopped: step limit reached.'), { role: 'user', content: 'yea continue' }];
  agent.trimHistory();
  const h = agent.history;
  assert.strictEqual(h[0].content, 'which document mentions a 30 day notice');
  assert.strictEqual(h[h.length - 1].content, 'yea continue');
  assert.strictEqual(h.length, 43); // nothing dropped
  assert.strictEqual(h.filter((m) => m.tool_calls).length, 20);
  const results = h.filter((m) => m.role === 'tool');
  assert.ok(results[0].content.startsWith('result 0: xxx'));
  assert.ok(results.some((m) => /removed to save space/.test(m.content)));
  assert.ok(JSON.stringify(h).length < 40000);
});

test('a history that fits is left alone', () => {
  const agent = new Agent({});
  const before = [...turn('list my downloads', 2, 3000, 'Here they are.'), { role: 'user', content: 'and the biggest?' }];
  agent.history = structuredClone(before);
  agent.trimHistory();
  assert.deepStrictEqual(agent.history, before);
});

test('only as many old results are shortened as needed, oldest first, and never the current request', () => {
  const agent = new Agent({});
  agent.history = [...turn('first', 6, 5800, 'done'), { role: 'user', content: 'x'.repeat(2000) }];
  agent.trimHistory();
  const results = agent.history.filter((m) => m.role === 'tool');
  assert.ok(/removed to save space/.test(results[0].content));
  assert.ok(!/removed to save space/.test(results[5].content));
  assert.strictEqual(agent.history[agent.history.length - 1].content.length, 2000);
});

test('when shortening is not enough, the oldest whole turns go', () => {
  const agent = new Agent({});
  const long = (n) => ({ role: 'assistant', content: `${n} `.repeat(10000) });
  agent.history = [{ role: 'user', content: 'one' }, long('a'), { role: 'user', content: 'two' }, long('b'), { role: 'user', content: 'three' }];
  agent.trimHistory();
  assert.deepStrictEqual(agent.history.map((m) => m.content.slice(0, 5)), ['two', 'b b b', 'three']);
});
