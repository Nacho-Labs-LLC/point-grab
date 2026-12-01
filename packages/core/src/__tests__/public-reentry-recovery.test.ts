// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = () => new Promise(r => setTimeout(r, 5));
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it('C onActivate disposal cannot recreate markers or toolbar after dispose returns', () => {
 Object.assign(navigator,{clipboard:{writeText:vi.fn().mockResolvedValue(undefined)}});
 api=init({devOnly:false,mcpWebhook:false});api.showToolbar();
 let at='';api.registerPlugin({name:'dispose-activate',hooks:{onActivate:()=>{api.dispose();at=document.body.innerHTML;}}});
 api.activate();expect(api.isActive()).toBe(false);expect(document.body.innerHTML).toBe(at);
});
it.each(['disable','hideToolbar','deactivate','toggle'] as const)('C public %s retains accepted notes through resume and exact final completion',async route=>{
 Object.assign(navigator,{clipboard:{writeText:vi.fn().mockResolvedValue(undefined)}});
 const target=document.createElement('button');target.textContent='Target';document.body.append(target);
 api=init({devOnly:false,mcpWebhook:false});api.setElementFromPoint(()=>target);api.showToolbar();api.activate();
 target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));target.click();document.querySelector<HTMLTextAreaElement>('textarea')!.value='Retained';document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();await tick();
 if(route==='disable')api.setOptions({enabled:false});else api[route]();expect(api.isActive()).toBe(false);
 api.setOptions({enabled:true});api.showToolbar();api.activate();document.querySelector<HTMLButtonElement>('[data-point-grab-btn="copyPrompt"]')!.click();await tick();
 expect(api.isActive()).toBe(false);expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toBe('#1 Retained\ntarget: button\n<button>Target</button>');
});
