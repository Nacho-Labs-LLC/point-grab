// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it('ordinary live theme and plugin registration still apply and clean up once', () => {
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar();
  const cleanup = vi.fn(); const setup = vi.fn(() => cleanup);
  api.setThemeMode('light');
  api.registerPlugin({ name: 'live', theme: { toolbarAccentColor: '#123456' }, setup });
  expect(setup).toHaveBeenCalledExactlyOnceWith(api);
  api.unregisterPlugin('live'); expect(cleanup).toHaveBeenCalledTimes(1);
  api.dispose(); expect(cleanup).toHaveBeenCalledTimes(1);
});
it('registration stops after enabled option subscriber disposes from onDeactivate', () => {
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar(); api.activate();
  api.registerPlugin({ name: 'terminal', hooks: { onDeactivate: () => api.dispose() } });
  const setup = vi.fn();
  api.registerPlugin({ name: 'disabled', options: { enabled: false }, theme: { toolbarAccentColor: '#123456' }, setup });
  expect(setup).not.toHaveBeenCalled();
  // A later registry guard also blocks setup; it does NOT undo a theme write
  // between the synchronous options callback and that guard.
  expect(document.getElementById('__point-grab-theme-overrides__')).toBeNull();
  expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');
  expect(document.querySelector('[data-point-grab-btn]')).toBeNull();
});
it('dispose is terminal during cleanup reentry and prevents new registration/theme side effects', () => {
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar();
  const setup = vi.fn(); let calls = 0;
  api.registerPlugin({ name: 'cleanup', setup: () => () => {
    calls++;
    // Bounded reproduction, not an intentionally overflowing stack.
    if (calls === 1) api.dispose();
    api.registerPlugin({ name: 'late', setup }); api.setThemeMode('light');
  } });
  api.dispose(); expect(calls).toBe(1); expect(setup).not.toHaveBeenCalled();
  expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');
});
