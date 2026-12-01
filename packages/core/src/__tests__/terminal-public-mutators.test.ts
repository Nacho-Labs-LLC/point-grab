// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(() => { api?.dispose(); document.body.innerHTML=''; vi.restoreAllMocks(); });
it('C terminal API cannot apply a new theme or plugin theme after dispose', () => {
 api=init({devOnly:false,mcpWebhook:false});api.showToolbar();api.dispose();
 const before=document.documentElement.getAttribute('style');
 api.setThemeMode('light');
 expect(document.documentElement.getAttribute('style')).toBe(before);
 api.registerPlugin({name:'late-theme',theme:{toolbarAccentColor:'#123456'}});
 expect(document.documentElement.getAttribute('style')).toBe(before);
});
it('C terminal API cannot invoke newly registered plugin setup after dispose', () => {
 api=init({devOnly:false,mcpWebhook:false});api.dispose();
 const setup=vi.fn();api.registerPlugin({name:'late-callback',setup});
 expect(setup).not.toHaveBeenCalled();
});
