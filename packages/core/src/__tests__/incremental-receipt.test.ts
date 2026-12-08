// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = () => new Promise(r => setTimeout(r, 5));
const status = () => document.querySelector('#__point-grab-toast__ .point-grab-toast-title')?.textContent;
afterEach(() => { api?.dispose(); document.body.innerHTML=''; vi.restoreAllMocks(); });
it.each(['Accept/success','Accept/denial','edit/success','edit/denial'])('%s uses non-receipt state feedback until actual settlement and truthful retry', async variant => {
 const writes: Array<{text:string;resolve():void;reject():void}> = [];
 Object.assign(navigator,{clipboard:{writeText:vi.fn((text:string)=>new Promise<void>((resolve,reject)=>writes.push({text,resolve,reject:()=>reject(new Error('denied'))})))}});
 const target=document.createElement('button');target.textContent='Target';document.body.append(target);api=init({devOnly:false,mcpWebhook:false});api.setElementFromPoint(()=>target);api.showToolbar();document.querySelector<HTMLButtonElement>('[data-point-grab-btn="selection"]')!.click();target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));target.click();
 document.querySelector<HTMLTextAreaElement>('textarea')!.value='Original';document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
 if(variant.startsWith('edit')){writes[0].resolve();await tick();document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();document.querySelector<HTMLTextAreaElement>('textarea')!.value='Updated';document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();}
 const latest=writes.at(-1)!;
 // Inspect both receipt surfaces and icons, not only truthful toast wording.
 const pills=[...document.querySelectorAll('.point-grab-select-pill')];expect(pills.length).toBeGreaterThan(0);
 for(const pill of pills){expect(pill.textContent).not.toMatch(/copied/i);expect(pill.querySelector('svg')).toBeNull();}
 expect(status()).toBe(variant.startsWith('edit')?'Review item 1 updated':'Review item 1 added');expect(document.querySelector('.point-grab-toast-icon')).toBeNull();
 if(variant.endsWith('denial')){latest.reject();await tick();expect(status()).toBe('Copy failed; review notes kept. Use End Capture to retry');expect(document.querySelector('.point-grab-toast-icon')).toBeNull();}
 else{latest.resolve();await tick();expect(status()).toBe('Review prompt copied');expect(document.querySelector('.point-grab-toast-icon')).not.toBeNull();}
 document.querySelector<HTMLButtonElement>('[data-point-grab-btn="copyPrompt"]')!.click();expect(status()).toBe('Copying reviewed prompt… Please wait');expect(document.querySelector('.point-grab-select-pill')).toBeNull();expect(document.querySelector('.point-grab-toast-icon')).toBeNull();
 writes.at(-1)!.resolve();await tick();expect(status()).toBe('Capture ended; prompt copied');expect(api.isActive()).toBe(false);
 expect(writes.at(-1)!.text).toBe(`#1 ${variant.startsWith('edit')?'Updated':'Original'}\ntarget: button\n<button>Target</button>`);
});
