// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it('CF12 complete public API terminal inventory cannot dispatch, execute new callbacks or restore UI', () => {
  const write = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText: write } });
  api = init({ devOnly: false, mcpWebhook: false }); api.showToolbar(); api.activate(); api.dispose();
  const body = document.body.innerHTML, style = document.documentElement.getAttribute('style');
  const callback = vi.fn(() => null), setup = vi.fn();
  api.activate(); api.deactivate(); api.toggle(); api.setOptions({ enabled: true, showToolbar: true });
  api.registerPlugin({ name: 'late', options: { enabled: true }, setup }); api.unregisterPlugin('late');
  api.setComponentResolver(callback); api.setSourceResolver(callback); api.setElementFromPoint(callback);
  api.showToolbar(); api.hideToolbar(); api.setThemeMode('light'); api.clearHistory(); api.dispose();
  expect(api.isActive()).toBe(false); expect(api.getHistory()).toEqual([]);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', ctrlKey: true, bubbles: true }));
  document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  expect(callback).not.toHaveBeenCalled(); expect(setup).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
  expect(document.body.innerHTML).toBe(body); expect(document.documentElement.getAttribute('style')).toBe(style);
  expect(Object.keys(api).sort()).toEqual(['activate','deactivate','toggle','isActive','setOptions','registerPlugin','unregisterPlugin','setComponentResolver','setSourceResolver','setElementFromPoint','showToolbar','hideToolbar','setThemeMode','getHistory','clearHistory','dispose'].sort());
});
