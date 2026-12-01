// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = async () => { for (let n = 0; n < 20; n++) await Promise.resolve(); };
const title = () => document.querySelector('#__point-grab-toast__ .point-grab-toast-title')?.textContent;
const icon = () => document.querySelector('.point-grab-toast-icon');
const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!;
const events: any[] = [];
const onEvent = (e: Event) => events.push((e as CustomEvent).detail);
function setup() {
 const writes: Array<{text:string;resolve():void;reject():void}> = [];
 Object.assign(navigator,{clipboard:{writeText:vi.fn((text:string)=>new Promise<void>((resolve,reject)=>writes.push({text,resolve,reject:()=>reject(new Error('denied'))})))}});
 const target = document.createElement('button'); target.textContent = 'Target'; document.body.append(target);
 events.length = 0; window.addEventListener('point-grab:capture-session',onEvent);
 api = init({devOnly:false,mcpWebhook:false}); api.setElementFromPoint(()=>target); api.showToolbar(); button('selection').click();
 return {writes,accept() {target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true})); target.click(); document.querySelector<HTMLTextAreaElement>('textarea')!.value='Original'; document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();},remove() {document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click(); [...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='Delete')!.click();}};
}
afterEach(()=>{api?.dispose();window.removeEventListener('point-grab:capture-session',onEvent);document.body.innerHTML='';vi.restoreAllMocks();});
it.each([false, true])('End preserves host content with feedback classes (accepted note: %s)', async accepted => {
 const { writes, accept } = setup();
 const host = document.createElement('section');
 host.innerHTML = '<div class="point-grab-select-flash">Host flash</div><div class="point-grab-select-pill">Host pill</div>';
 document.body.append(host);
 const hostChildren = [...host.children];
 if (accepted) { accept(); writes[0].resolve(); await tick(); }
 const owned = [...document.querySelectorAll('.point-grab-select-flash, .point-grab-select-pill')].filter(node => !host.contains(node));
 expect(owned).toHaveLength(accepted ? 2 : 0);
 try {
  button('copyPrompt').click();
  expect([...host.children]).toEqual(hostChildren);
  expect(hostChildren.every(node => node.isConnected)).toBe(true);
  expect(owned.every(node => !node.isConnected)).toBe(true);
 } finally {
  for (const write of writes) write.resolve();
  await tick();
 }
 expect(api.isActive()).toBe(false);
 expect([...host.children]).toEqual(hostChildren);
});

it('untouched empty End completes without a clipboard dispatch or copy/clear receipt',async()=>{
 const {writes}=setup(); button('copyPrompt').click(); await tick();
 expect(writes).toEqual([]); expect(api.isActive()).toBe(false); expect(events.map(e=>[e.action,e.annotationCount])).toEqual([['ended',0]]);
 expect(title()).not.toMatch(/copying|please wait|in progress|copied|cleared/i); expect(title()).toBe('Capture ended'); expect(icon()).toBeNull();
});
it('denied sole clear retains denial, then real empty End retry owns pending until successful settlement',async()=>{
 const {writes,accept,remove}=setup();accept();writes[0].resolve();await tick();remove();
 expect(writes[1].text).toBe('');writes[1].reject();await tick();expect(title()).toMatch(/Failed to clear/);expect(icon()).toBeNull();expect(api.isActive()).toBe(true);
 button('copyPrompt').click();expect(writes[2].text).toBe('');expect(title()).toBe('Copying reviewed prompt… Please wait');expect(icon()).toBeNull();expect(events.filter(e=>e.action==='ended')).toHaveLength(0);
 writes[2].resolve();await tick();expect(api.isActive()).toBe(false);expect(events.map(e=>[e.action,e.annotationCount])).toEqual([['accepted',1],['updated',0],['ended',0]]);
 expect(title()).toBe('Capture ended; clipboard cleared');expect(icon()).not.toBeNull();expect(writes).toHaveLength(3);
});
it('empty End denial has no success or ended; settled retry alone ends once',async()=>{
 const {writes,accept,remove}=setup();accept();writes[0].resolve();await tick();remove();writes[1].reject();await tick();button('copyPrompt').click();writes[2].reject();await tick();
 expect(title()).toMatch(/Failed to clear/);expect(icon()).toBeNull();expect(api.isActive()).toBe(true);expect(events.filter(e=>e.action==='ended')).toHaveLength(0);
 button('copyPrompt').click();writes[3].resolve();await tick();expect(title()).toBe('Capture ended; clipboard cleared');expect(events.filter(e=>e.action==='ended')).toHaveLength(1);expect(writes).toHaveLength(4);
});
it('successful incremental sole clear is truthful and a later no-write End does not claim another clear',async()=>{
 const {writes,accept,remove}=setup();accept();writes[0].resolve();await tick();remove();writes[1].resolve();await tick();expect(title()).toBe('Reviewed prompt cleared');
 button('copyPrompt').click();await tick();expect(writes).toHaveLength(2);expect(title()).toBe('Capture ended');expect(icon()).toBeNull();expect(events.filter(e=>e.action==='ended')).toHaveLength(1);
});
it('an earlier held empty clear cannot replace final pending before final empty write settles',async()=>{
 const {writes,accept,remove}=setup();accept();writes[0].resolve();await tick();remove();button('copyPrompt').click();expect(writes).toHaveLength(2);
 writes[1].resolve();await tick();expect(writes).toHaveLength(3);expect(title()).toBe('Copying reviewed prompt… Please wait');expect(icon()).toBeNull();
 writes[2].resolve();await tick();expect(title()).toBe('Capture ended; clipboard cleared');expect(events.filter(e=>e.action==='ended')).toHaveLength(1);
});
it('dispose during held empty End suppresses late success and ended',async()=>{
 const {writes,accept,remove}=setup();accept();writes[0].resolve();await tick();remove();writes[1].reject();await tick();button('copyPrompt').click();api.dispose();writes[2].resolve();await tick();
 expect(document.querySelector('#__point-grab-toast__')).toBeNull();expect(events.filter(e=>e.action==='ended')).toHaveLength(0);expect(writes).toHaveLength(3);
});
