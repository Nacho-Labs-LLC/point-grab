// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it('CF12 setup disposal immediately releases the cleanup returned after terminal teardown', () => {
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar();
  const cleanup = vi.fn();
  api.registerPlugin({ name: 'self-dispose', setup: owner => { owner.dispose(); return cleanup; } });
  expect(cleanup).toHaveBeenCalledTimes(1);
  api.dispose(); expect(cleanup).toHaveBeenCalledTimes(1);
  expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');
});
it('CF12 duplicate registration stops when original cleanup disposes and cleans original exactly once', () => {
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar();
  let cleanups = 0;
  api.registerPlugin({ name: 'replace', setup: () => () => { cleanups++; if (cleanups === 1) api.dispose(); } });
  const setup = vi.fn();
  api.registerPlugin({ name: 'replace', setup });
  expect(cleanups).toBe(1); expect(setup).not.toHaveBeenCalled();
});
it('CF12 unregister cleanup disposal is one-shot even with terminal reentry', () => {
  api = init({ devOnly: false, mcpWebhook: false });
  let cleanups = 0;
  api.registerPlugin({ name: 'remove', setup: () => () => { cleanups++; if (cleanups === 1) api.dispose(); } });
  api.unregisterPlugin('remove');
  expect(cleanups).toBe(1); api.unregisterPlugin('remove'); expect(cleanups).toBe(1);
});
it('ordinary duplicate replacement and unregister retain exactly-once resource ownership', () => {
  api = init({ devOnly: false, mcpWebhook: false });
  const first = vi.fn(), second = vi.fn();
  api.registerPlugin({ name: 'replace', setup: () => first });
  api.registerPlugin({ name: 'replace', setup: () => second });
  expect(first).toHaveBeenCalledTimes(1); expect(second).not.toHaveBeenCalled();
  api.unregisterPlugin('replace'); expect(second).toHaveBeenCalledTimes(1);
  api.dispose(); expect(first).toHaveBeenCalledTimes(1); expect(second).toHaveBeenCalledTimes(1);
});
