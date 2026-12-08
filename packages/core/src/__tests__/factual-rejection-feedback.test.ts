// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = async () => { for (let n = 0; n < 20; n++) await Promise.resolve(); };
const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!;
const title = () => document.querySelector('#__point-grab-toast__ .point-grab-toast-title')?.textContent;
const icon = () => document.querySelector('#__point-grab-toast__ .point-grab-toast-icon');
function setup() {
 const writes: Array<{text:string;resolve():void;reject():void}> = [];
 let clipboard = 'SENTINEL';
 Object.assign(navigator,{clipboard:{writeText:vi.fn((text:string)=>new Promise<void>((resolve,reject)=>writes.push({text,resolve:()=>{clipboard=text;resolve();},reject:()=>reject(new DOMException('Denied','NotAllowedError'))})))}});
 const target = document.createElement('button'); target.textContent = 'Target'; document.body.append(target);
 const events: any[] = []; const hooks = vi.fn();
 const onEvent = (e: Event) => events.push((e as CustomEvent).detail);
 window.addEventListener('point-grab:capture-session',onEvent);
 api = init({devOnly:false,mcpWebhook:false}); api.registerPlugin({name:'receipt-test',hooks:{onCopySuccess:hooks}}); api.setElementFromPoint(()=>target);api.showToolbar();button('selection').click();
 const pick = () => {target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));target.click();};
 const action = (name:string) => {button('actions').click();[...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(b=>b.textContent?.includes(name))!.click();};
 return {writes,events,hooks,pick,action,clipboard:()=>clipboard,cleanup:()=>window.removeEventListener('point-grab:capture-session',onEvent)};
}
let cleanup: (()=>void)|undefined;
afterEach(()=>{api?.dispose();cleanup?.();document.body.innerHTML='';vi.restoreAllMocks();});
it('pending explicit pick rejection is iconless, adds no dispatch/event/history/hook and permits actual empty clear recovery',async()=>{
 const s=setup();cleanup=s.cleanup;s.pick();document.querySelector<HTMLTextAreaElement>('textarea')!.value='Original';document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
 s.writes[0].resolve();await tick();const previous=s.clipboard();api.clearHistory();s.action('Copy Element');document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
 expect(s.writes[1].text).toBe('');const events=[...s.events];s.pick();
 expect(title()).toBe('Capture copy in progress; try again when it finishes');expect(s.clipboard()).toBe(previous);expect(s.writes).toHaveLength(2);expect(s.events).toEqual(events);expect(api.getHistory()).toEqual([]);expect(s.hooks).not.toHaveBeenCalled();
 const receipt=icon();s.writes[1].resolve();await tick();expect(s.clipboard()).toBe('');expect(title()).toBe('Reviewed prompt cleared');expect(icon()).not.toBeNull();
 expect(receipt).toBeNull();
});
it('denied history recopy has no checked receipt and preserves row, clipboard and hooks; successful retry still has a receipt',async()=>{
 const s=setup();cleanup=s.cleanup;s.pick();document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();s.action('Copy Element');s.writes[0].resolve();await tick();
 const row=api.getHistory(),previous=s.clipboard(),hookCount=s.hooks.mock.calls.length,events=[...s.events];expect(row).toHaveLength(1);expect(icon()).not.toBeNull();
 const recopy=()=>{button('history').click();document.querySelector<HTMLElement>('.point-grab-history-item')!.click();};recopy();s.writes[1].reject();await tick();
 expect(title()).toBe('Failed to copy to clipboard');expect(s.clipboard()).toBe(previous);expect(api.getHistory()).toEqual(row);expect(s.events).toEqual(events);expect(s.hooks).toHaveBeenCalledTimes(hookCount);const receipt=icon();
 recopy();expect(s.writes).toHaveLength(3);s.writes[2].resolve();await tick();expect(s.clipboard()).toBe(row[0].snippet);expect(title()).toBe('Re-copied to clipboard');expect(icon()).not.toBeNull();expect(api.getHistory()).toEqual(row);expect(s.hooks).toHaveBeenCalledTimes(hookCount);
 expect(receipt).toBeNull();
});
