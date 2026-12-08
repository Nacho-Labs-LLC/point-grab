import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import { observeResponses } from '../e2e/framework/response-observer.mjs';

const require = createRequire(import.meta.url);
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
};

// Execute the real spec hooks, not a second copy of their observation logic.
// Stop setup at addInitScript, before any product UI prerequisites are needed.
function hooksFor(file) {
  const before = [], after = [], attachments = [];
  const specTest = Object.assign(() => {}, {
    describe: (_name, body) => body(),
    beforeEach: fn => before.push(fn), afterEach: fn => after.push(fn),
    info: () => ({ attach: async (name, value) => attachments.push({ name, ...value }), outputPath: name => name }),
  });
  const source = readFileSync(new URL(`../e2e/framework/${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const fixtures = { test: specTest, framework: 'svelte', clipboard: async () => 'native sentinel' };
  vm.runInNewContext(compiled, {
    exports: {}, require: name => name === './fixtures.mts' ? fixtures
      : name === './response-observer.mjs' ? { observeResponses }
      : name.startsWith('./') ? {} : require(name),
  }, { filename: file });
  return { before: before[0], after: after[0], attachments };
}

for (const file of ['d01-ordering.spec.mts', 'd01-pick-intent.spec.mts', 'marker-lifecycle.spec.mts']) {
  for (const rejected of [false, true]) test(`${file}: actual hooks own POST headers and JSON ${rejected ? 'failure' : 'success'} through teardown`, async () => {
    const hooks = hooksFor(file), page = new EventEmitter();
    const setupStop = new Error('UI setup intentionally not exercised by hook regression');
    page.addInitScript = async () => { throw setupStop; };
    page.evaluate = async () => [];
    page.bringToFront = page.screenshot = async () => {};
    const mcp = { history: async () => ({ entries: [] }) };
    await assert.rejects(hooks.before({ page, mcp }), error => error === setupStop);

    const headers = deferred(), json = deferred();
    const request = { method: () => 'POST', postDataJSON: () => ({ snippet: 'complete Ω' }), response: () => headers.promise };
    page.emit('request', request);
    let ended = false;
    const draining = hooks.after({ page, mcp }).then(
      () => { ended = true; return { ok: true }; },
      error => { ended = true; return { ok: false, error }; },
    );
    await new Promise(resolve => setImmediate(resolve));
    const endedBeforeHeaders = ended;
    const response = { request: () => request, url: () => 'http://fixture/inspect', status: () => 200, json: () => json.promise };
    headers.resolve(response);
    // A real Page also emits response when the headers become available.
    page.emit('response', response);
    await new Promise(resolve => setImmediate(resolve));
    const endedBeforeBody = ended;
    const failure = new Error('actual JSON read failed');
    if (rejected) json.reject(failure);
    else json.resolve({ id: 'actual-response' });
    const outcome = await draining;

    assert.equal(endedBeforeHeaders, false, 'afterEach must own requests admitted before response headers');
    assert.equal(endedBeforeBody, false, 'afterEach must await the complete JSON body');
    assert.equal(page.listenerCount('request'), 0);
    assert.equal(page.listenerCount('response'), 0);
    if (rejected) {
      assert.equal(outcome.ok, false);
      assert.ok(outcome.error instanceof AggregateError);
      assert.deepEqual(outcome.error.errors, [failure]);
      return;
    }
    assert.equal(outcome.ok, true);
    const posts = JSON.parse(hooks.attachments.find(a => a.name === 'complete-posts').body);
    assert.deepEqual(posts, [{ url: 'http://fixture/inspect', status: 200, request: { snippet: 'complete Ω' }, response: { id: 'actual-response' } }]);
  });
}
