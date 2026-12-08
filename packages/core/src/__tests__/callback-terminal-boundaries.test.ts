// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = () => new Promise(r => setTimeout(r, 10));
afterEach(() => { api?.dispose(); document.body.innerHTML=''; vi.restoreAllMocks(); });
function start() {
  const write=vi.fn().mockResolvedValue(undefined); Object.assign(navigator,{clipboard:{writeText:write}});
  const target=document.createElement('button'); target.className='target'; target.textContent='Target'; document.body.append(target);
  api=init({devOnly:false,mcpWebhook:false});api.setElementFromPoint(()=>target);api.showToolbar();return {write,target};
}
function clickAction(text: string) {
 document.querySelector<HTMLButtonElement>('[data-point-grab-btn="actions"]')!.click();
 const b=[...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(b=>b.textContent===text)!;
 expect(b).toBeDefined();b.click();
}
it.each(['component','source','filter','onElementSelect','onBeforeCopy','transform'] as const)('CF12 %s disposal before explicit Element dispatch has no I/O or late UI/history',async boundary=>{
 const {target,write}=start();let armed=false,calls=0; const terminal=()=>{if(armed){calls++;api.dispose();}};
 if(boundary==='component')api.setComponentResolver(()=>{terminal();return null;});
 if(boundary==='source')api.setSourceResolver(()=>{terminal();return null;});
 if(boundary==='filter')api.setOptions({classFilters:[()=>{terminal();return false;}]});
 if(boundary==='onElementSelect'||boundary==='onBeforeCopy')api.registerPlugin({name:'terminal',hooks:{[boundary]:terminal}});
 if(boundary==='transform')api.registerPlugin({name:'terminal',hooks:{transformCopyContent:t=>{terminal();return t;}}});
 // No-target admission must register before build/resolver/format callbacks.
 clickAction('Copy Element'); target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));armed=true;target.click();await tick();
 expect(calls).toBeGreaterThan(0);expect(write).not.toHaveBeenCalled();expect(api.getHistory()).toEqual([]);
 expect(document.querySelector('[data-point-grab-btn]')).toBeNull();expect(document.querySelector('#__point-grab-toast__')).toBeNull();
});
it.each(['component','source','filter'] as const)('CF12 capture pick %s disposal cannot open editor or dispatch', async boundary => {
 const {target,write}=start(); let armed=false;
 const terminal=()=>{if(armed)api.dispose();};
 if(boundary==='component')api.setComponentResolver(()=>{terminal();return null;});
 if(boundary==='source')api.setSourceResolver(()=>{terminal();return null;});
 if(boundary==='filter')api.setOptions({classFilters:[()=>{terminal();return false;}]});
 api.activate();target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));armed=true;target.click();await tick();
 expect(write).not.toHaveBeenCalled();expect(document.querySelector('[data-point-grab-btn]')).toBeNull();
 expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');
});
it('CF12 skipped-event disposal stops cancel continuation before toolbar subscriber writes', () => {
 const {target,write}=start();api.activate();target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));target.click();
 const listener=(e: Event)=>{if((e as CustomEvent).detail.action==='skipped')api.dispose();};window.addEventListener('point-grab:capture-session',listener);
 try{document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();expect(write).not.toHaveBeenCalled();expect(document.documentElement.style.getPropertyValue('--point-grab-toast-bottom')).toBe('');}finally{window.removeEventListener('point-grab:capture-session',listener);}
});
it('CF12 setOptions changing enabled to false from a live instance preserves terminal subscriber guards',()=>{
 const {write}=start();api.activate();api.registerPlugin({name:'dispose',hooks:{onDeactivate:()=>api.dispose()}});
 api.setOptions({enabled:false});api.setOptions({enabled:true});api.activate();
 expect(write).not.toHaveBeenCalled();expect(api.isActive()).toBe(false);expect(document.querySelector('[data-point-grab-btn]')).toBeNull();
});
