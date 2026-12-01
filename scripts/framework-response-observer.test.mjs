import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { observeResponses } from '../e2e/framework/response-observer.mjs';

const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};

test('in-test drain retains admission for a later POST and reports its error at stop', async () => {
  const page = new EventEmitter(), seen = [], first = deferred(), second = deferred();
  const failure = new Error('later JSON failed');
  const stop = observeResponses(page, async response => { seen.push(await response.json()); }, request => request.method() === 'POST');
  page.emit('request', { method: () => 'POST', response: () => first.promise });
  let drained = false;
  const checkpoint = stop.drain().then(() => { drained = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(drained, false);
  first.resolve({ json: async () => ({ id: 'first' }) });
  await checkpoint;
  assert.equal(page.listenerCount('request'), 1);
  page.emit('request', { method: () => 'POST', response: () => second.promise });
  second.resolve({ json: async () => { throw failure; } });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(stop, error => error instanceof AggregateError && error.errors[0] === failure);
  assert.equal(page.listenerCount('request'), 0);
  assert.deepEqual(seen, [{ id: 'first' }]);
});

test('response observer drains requests whose response arrives after stop', async () => {
  const page = new EventEmitter(), headers = deferred(), body = deferred(), seen = [];
  const stop = observeResponses(page, async response => { seen.push(await response.body()); });
  page.emit('request', { response: () => headers.promise });
  let finished = false;
  const draining = stop().then(() => { finished = true; });
  await Promise.resolve();
  assert.equal(finished, false);
  headers.resolve({ body: () => body.promise });
  await Promise.resolve();
  assert.equal(finished, false);
  body.resolve('complete actual bytes');
  await draining;
  assert.deepEqual(seen, ['complete actual bytes']);
  assert.equal(page.listenerCount('request'), 0);
});

test('response observer detaches before context teardown can start new reads', async () => {
  const page = new EventEmitter();
  let reads = 0;
  const stop = observeResponses(page, async () => { reads++; });
  await stop();
  page.emit('request', { response: async () => ({}) });
  await Promise.resolve();
  assert.equal(reads, 0);
});

test('response observer reports body failures at drain without unhandled rejection', async () => {
  const page = new EventEmitter(), failure = new Error('body failed');
  const stop = observeResponses(page, async () => { throw failure; });
  page.emit('request', { response: async () => ({}) });
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(stop, error => error instanceof AggregateError && error.errors[0] === failure);
});

test('response observer preserves missing-response errors and filters unrelated requests', async () => {
  const page = new EventEmitter();
  const stop = observeResponses(page, async () => {}, request => request.selected);
  page.emit('request', { selected: false, response: () => { throw Error('must not read'); } });
  page.emit('request', { selected: true, url: () => 'http://fixture/aborted', response: async () => null });
  await assert.rejects(stop, /Response observation failed/);
});
