// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest';
import { createCommentPopover } from '../toolbar/comment-popover';
import { init } from '../grab';
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// Model a browser that has not sampled the opening visibility transition yet.
// Calling native focus while hidden is ignored; frame delivery alone is not readiness.
function delayedEditor() {
 let rendered = false;
 const frames = new Map<number, FrameRequestCallback>(); let next = 0;
 vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++next, cb); return next; });
 vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
 const p = createCommentPopover({ onSubmit: vi.fn(), onCancel: vi.fn() });
 const opener = document.createElement('button'); document.body.append(opener); opener.focus();
 p.show('multi', { comment: 'Original Ω', onDelete: vi.fn() });
 const field = document.querySelector<HTMLTextAreaElement>('textarea')!;
 const nativeFocus = field.focus.bind(field);
 const focus = vi.spyOn(field, 'focus').mockImplementation(options => { if (rendered) nativeFocus(options); });
 const computed = window.getComputedStyle.bind(window);
 vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
  const css = computed(el, pseudo);
  if (el === field) return new Proxy(css, { get(target, key) { return key === 'visibility' ? (rendered ? 'visible' : 'hidden') : Reflect.get(target, key, target); } });
  return css;
 });
 vi.spyOn(field, 'getClientRects').mockImplementation(() => ({ length: rendered ? 1 : 0 }) as DOMRectList);
 return { p, field, opener, focus, frames, ready: () => { rendered = true; }, frame: () => { const batch = [...frames.values()]; frames.clear(); batch.forEach(cb => cb(performance.now())); } };
}
it('I3-REOPEN-FOCUS-01 waits for actual render readiness beyond two frames without losing text', () => {
 const t = delayedEditor(); t.frame(); t.frame(); t.frame();
 expect(t.focus).not.toHaveBeenCalled();
 t.field.value = 'User draft Ω'; t.ready(); t.frame();
 expect(document.activeElement).toBe(t.field); expect(t.field.value).toBe('User draft Ω');
 expect(t.focus).toHaveBeenCalledTimes(1); expect(t.frames.size).toBe(0); t.p.dispose();
});
it.each(['hide', 'dispose'] as const)('I3 pending readiness is cancelled by %s', action => {
 const t = delayedEditor(); t.frame(); t.p[action](); t.ready(); t.frame(); t.frame();
 expect(t.focus).not.toHaveBeenCalled(); expect(t.frames.size).toBe(0); t.p.dispose();
});
it('I3 new show invalidates an already queued older generation', () => {
 const t = delayedEditor(); t.frame(); const stale = [...t.frames.values()];
 t.p.show('multi', { comment: 'New identity', onDelete: vi.fn() }); t.ready();
 stale.forEach(cb => cb(performance.now())); expect(t.focus).not.toHaveBeenCalled();
 t.frame(); expect(document.activeElement).toBe(t.field); expect(t.field.value).toBe('New identity');
 expect(t.focus).toHaveBeenCalledTimes(1); t.p.dispose();
});
it('I3 pending autofocus cannot steal deliberate keyboard/pointer focus or typed input', () => {
 const t = delayedEditor(); t.frame();
 const cancel = document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!; cancel.focus();
 t.ready(); t.frame(); expect(document.activeElement).toBe(cancel); expect(t.focus).not.toHaveBeenCalled(); t.p.dispose();
});
it('I3 readiness attempts are finite and do not revive on later readiness', () => {
 const t = delayedEditor(); for (let i = 0; i < 65; i++) t.frame();
 expect(t.frames.size).toBe(0); t.ready(); t.frame(); expect(t.focus).not.toHaveBeenCalled(); t.p.dispose();
});
it('R-F03 explicit persistent field label and readable empty/whitespace error with no submit', () => {
 const onSubmit=vi.fn(); const p=createCommentPopover({onSubmit,onCancel:vi.fn()});p.show('multi');
 const field=document.querySelector('textarea')!;
 expect(document.querySelector('label')?.textContent).toContain('Comment');
 for(const value of ['', '   ']) { field.value=value;document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();expect(document.querySelector('[role="alert"]')?.textContent).toContain('Enter a comment');expect(document.activeElement).toBe(field); }
 expect(onSubmit).not.toHaveBeenCalled(); p.dispose();
});
it('R-F03 return focus to connected invoker on Cancel', () => {
 const invoker=document.createElement('button');document.body.append(invoker);invoker.focus();
 const p=createCommentPopover({onSubmit:vi.fn(),onCancel:vi.fn()});p.show('multi');
 document.querySelector<HTMLTextAreaElement>('textarea')!.focus(); document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();
 expect(document.activeElement).toBe(invoker);p.dispose();
});
it('D-C1-04/05 final pending replaces stale success and denial is neutral with actual End retry route', async () => {
 let release!:()=>void; let deny!:(e:Error)=>void;
 Object.assign(navigator,{clipboard:{writeText:vi.fn(()=>new Promise<void>((r,j)=>{release=r;deny=j;}))}});
 const api=init({devOnly:false,mcpWebhook:false});const target=document.createElement('button');target.textContent='target';document.body.append(target);api.setElementFromPoint(()=>target);api.showToolbar();
 const click=(n:string)=>document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${n}"]`)!.click();click('selection');target.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));target.click();document.querySelector<HTMLTextAreaElement>('textarea')!.value='note';document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();release();await new Promise(r=>setTimeout(r,10));click('copyPrompt');
 try {expect(document.body.textContent).toContain('Copying reviewed prompt');expect(document.body.textContent).not.toContain('Review prompt copied');}
 finally {deny(new Error('denied'));await new Promise(r=>setTimeout(r,10));}
 try {expect(document.body.textContent).toContain('End Capture to retry');expect(document.querySelector('#__point-grab-toast__ .point-grab-toast-icon')).toBeNull();} finally {api.dispose();}
});
