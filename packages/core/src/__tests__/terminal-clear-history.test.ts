// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
afterEach(()=>{api?.dispose();document.body.innerHTML='';vi.restoreAllMocks();});
it('CF12 terminal clearHistory must not restore removed toolbar toast state',()=>{
 api=init({devOnly:false,mcpWebhook:false});api.showToolbar();api.dispose();
 const before=document.documentElement.getAttribute('style');api.clearHistory();
 expect(document.documentElement.getAttribute('style')).toBe(before);
});
