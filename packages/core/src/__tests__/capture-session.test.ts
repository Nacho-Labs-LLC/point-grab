// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';

let api: PointGrabAPI;
let target: HTMLButtonElement;
const click = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!.click();
function select() {
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 30, clientY: 30 }));
  target.click();
}
async function accept(comment: string) {
  document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value = comment;
  document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
  await vi.waitFor(() => expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible')).toBe(false));
}
beforeEach(() => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  target = document.createElement('button'); target.textContent = 'Submit order'; document.body.append(target);
  api = init({ devOnly: false, mcpWebhook: false });
  api.setElementFromPoint(() => target);
});
afterEach(() => { api.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('applies live context budget options to review snapshots and final hook delivery', async () => {
  const instruction = 'Keep every word. '.repeat(100).trim();
  api.setOptions({ maxContextChars: 256, maxHtmlPreviewChars: 700 });
  target.textContent = 'x'.repeat(5000);
  const transform = vi.fn((text: string) => text + 'y'.repeat(20000));
  const success = vi.fn();
  api.registerPlugin({ name: 'budget-test', hooks: { transformCopyContent: transform, onCopySuccess: success } });
  api.showToolbar(); click('selection'); select(); await accept(instruction);
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0].length - instruction.length).toBeLessThanOrEqual(256);
  expect(success).not.toHaveBeenCalled();
  click('copyPrompt');
  await vi.waitFor(() => expect(success).toHaveBeenCalledTimes(1));
  expect(success.mock.calls[0][0]).toContain('#1 ' + instruction);
  expect(success.mock.calls[0][0].length - instruction.length).toBeLessThanOrEqual(256);
  expect(transform).toHaveBeenCalledTimes(2);
});

it('records successful explicit Copy Element actions on an already selected target in history', async () => {
  api.showToolbar(); click('selection'); select();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();
  click('actions');
  [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(button => button.textContent?.includes('Copy Element'))!.click();
  await vi.waitFor(() => expect(api.getHistory()).toHaveLength(1));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('Submit order');
});

it('blocks Add Comment and stale editor submission while Finish owns the snapshot', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Final note');
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1));
  await new Promise(resolve => setTimeout(resolve, 0));
  let complete!: () => void;
  vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
  click('copyPrompt');
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
  click('actions');
  [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(button => button.textContent?.includes('Add Comment'))!.click();
  expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible')).toBe(false);
  await accept('Must not enter the finished snapshot');
  complete();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).not.toContain('Must not enter');
});

it('ignores a retained Delete callback after Finish locks the annotation snapshot', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Keep final note');
  await new Promise(resolve => setTimeout(resolve, 0));
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  const staleDelete = document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!;
  let complete!: () => void;
  vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
  click('copyPrompt');
  await vi.waitFor(() => expect(complete).toBeTypeOf('function'));
  staleDelete.click(); complete();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2);
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('Keep final note');
});

it('serializes accepted snapshots and Finish so slow older writes cannot overwrite the final prompt', async () => {
  const pending: Array<{ text: string; done: () => void }> = [];
  let clipboard = '';
  vi.mocked(navigator.clipboard.writeText).mockImplementation(text => new Promise<void>(resolve => {
    pending.push({ text, done: () => { clipboard = text; resolve(); } });
  }));
  api.showToolbar(); click('selection'); select(); await accept('First queued note');
  select(); await accept('Second queued note'); click('copyPrompt');
  await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0));
  expect(pending).toHaveLength(1);
  pending[0].done();
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  expect(api.isActive()).toBe(true);
  pending[1].done();
  await vi.waitFor(() => expect(pending).toHaveLength(3));
  pending[2].done();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(clipboard).toContain('First queued note');
  expect(clipboard).toContain('Second queued note');
});

it('drains edit and empty-delete snapshots before ending an empty session', async () => {
  const pending: Array<{ text: string; done: () => void }> = [];
  let clipboard = '';
  vi.mocked(navigator.clipboard.writeText).mockImplementation(text => new Promise<void>(resolve => {
    pending.push({ text, done: () => { clipboard = text; resolve(); } });
  }));
  api.showToolbar(); click('selection'); select(); await accept('Original queued note');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click(); await accept('Edited queued note');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click(); click('copyPrompt');
  expect(pending).toHaveLength(1);
  pending[0].done(); await vi.waitFor(() => expect(pending).toHaveLength(2));
  expect(pending[1].text).toContain('Edited queued note');
  pending[1].done(); await vi.waitFor(() => expect(pending).toHaveLength(3));
  expect(pending[2].text).toBe(''); expect(api.isActive()).toBe(true);
  pending[2].done(); await vi.waitFor(() => expect(pending).toHaveLength(4));
  expect(pending[3].text).toBe(''); pending[3].done();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(clipboard).toBe('');
});

it('retries a failed empty-delete clear on Finish instead of ending with a stale clipboard', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Must not remain on clipboard');
  await new Promise(resolve => setTimeout(resolve, 0));
  vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'));
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2));
  await new Promise(resolve => setTimeout(resolve, 0));
  click('copyPrompt');
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(3));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toBe('');
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
});

it.each(['disable', 'dismiss', 'screenshot', 'hideToolbar'] as const)('suspends marker editing during %s and preserves annotations for explicit resume', async (mode) => {
  api.showToolbar(); click('selection'); select(); await accept('Retained annotation');
  const marker = document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!;
  if (mode === 'disable') api.setOptions({ enabled: false });
  if (mode === 'dismiss') click('dismiss');
  if (mode === 'hideToolbar') api.hideToolbar();
  if (mode === 'screenshot') {
    click('actions');
    [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(button => button.textContent?.includes('Add screenshot'))!.click();
  }
  expect(document.querySelector('#__point-grab-capture-markers__')?.getAttribute('hidden')).toBe('');
  marker.click();
  expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible')).toBe(false);
  expect(api.isActive()).toBe(false);
  if (mode === 'screenshot') document.querySelector('#__point-grab-screen-grab__')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  if (mode === 'disable') api.setOptions({ enabled: true });
  api.showToolbar(); api.activate();
  expect(document.querySelector('#__point-grab-capture-markers__')?.hasAttribute('hidden')).toBe(false);
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  expect(document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value).toBe('Retained annotation');
});

it.each(['deactivate', 'toggle', 'dispose'] as const)('explicit API %s leaves persistent frozen capture and emits onDeactivate once', async (action) => {
  const onDeactivate = vi.fn();
  api.registerPlugin({ name: 'lifecycle-probe', hooks: { onDeactivate } });
  api.showToolbar(); click('selection'); select(); await accept('Keep this reviewed item'); click('freeze');
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', bubbles: true }));
  expect(api.isActive()).toBe(true);
  api[action]();
  expect(api.isActive()).toBe(false);
  expect(onDeactivate).toHaveBeenCalledTimes(1);
  expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible') ?? false).toBe(false);
  if (action !== 'dispose') {
    api.activate();
    document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
    expect(document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value).toBe('Keep this reviewed item');
  }
});

it.each(['actions', 'history', 'freeze'] as const)('hiding an edit with %s clears its identity before Add Comment', async (control) => {
  api.showToolbar(); click('selection'); select(); await accept('Original annotation');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  click(control);
  if (control !== 'actions') click('actions');
  [...document.querySelectorAll<HTMLButtonElement>('#__point-grab-actions-menu__ button')].find(button => button.textContent?.includes('Add Comment'))!.click();
  await accept('New annotation');
  expect(document.querySelectorAll('[data-point-grab-marker]')).toHaveLength(2);
  await vi.waitFor(() => expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('New annotation'));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('Original annotation');
});

it.each(['page', 'marker'] as const)('keeps the draft and original target when selecting another %s with the editor open', async (destination) => {
  const other = document.createElement('button'); other.textContent = 'Other target'; document.body.append(other);
  api.showToolbar(); click('selection'); select(); await accept('First annotation');
  api.setElementFromPoint(() => other); select(); await accept('Other annotation');
  api.setElementFromPoint(() => target);
  if (destination === 'marker') document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  else select();
  const textarea = document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!;
  textarea.value = 'Unaccepted draft';
  if (destination === 'marker') document.querySelector<HTMLButtonElement>('[data-point-grab-marker="2"]')!.click();
  else { api.setElementFromPoint(() => other); select(); }
  expect(textarea.value).toBe('Unaccepted draft');
  const events: any[] = [];
  const listener = (event: Event) => events.push((event as CustomEvent).detail);
  window.addEventListener('point-grab:capture-session', listener);
  try {
    await accept('Accepted draft');
    expect(events.at(-1).target.element).toBe(target);
    expect(events.at(-1).annotationCount).toBe(destination === 'marker' ? 2 : 3);
  } finally { window.removeEventListener('point-grab:capture-session', listener); }
});

it('delivers each surviving annotation once on successful Finish, never on incremental copies or failed Finish', async () => {
  const onCopySuccess = vi.fn();
  api.registerPlugin({ name: 'delivery-probe', hooks: { onCopySuccess } });
  api.showToolbar(); click('selection'); select(); await accept('Annotation A');
  select(); await accept('Annotation B');
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2));
  expect(onCopySuccess).not.toHaveBeenCalled();
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click(); await accept('Annotation A edited');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="2"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
  select(); await accept('Annotation C');
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(5));
  expect(onCopySuccess).not.toHaveBeenCalled();
  vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'));
  click('copyPrompt');
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(6));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(onCopySuccess).not.toHaveBeenCalled();
  expect(api.isActive()).toBe(true);
  click('copyPrompt'); await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(onCopySuccess.mock.calls.map(call => call[2])).toEqual(['Annotation A edited', 'Annotation C']);
});

it('starts a persistent toolbar session with an explicit End control even before accepting anything', () => {
  api.showToolbar(); click('selection');
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', bubbles: true }));
  const finish = document.querySelector<HTMLButtonElement>('[data-point-grab-btn="copyPrompt"]')!;
  expect(finish.style.display).not.toBe('none');
  expect(finish.textContent).toContain('End Capture');
  finish.click();
  expect(api.isActive()).toBe(false);
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
});

it('locks selection and duplicate finishing while the final clipboard write is pending', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Finish snapshot');
  let resolve!: () => void;
  vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  click('copyPrompt'); click('copyPrompt'); select();
  expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible')).toBe(false);
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(2));
  resolve(); await vi.waitFor(() => expect(api.isActive()).toBe(false));
});

it('deleting the final marker removes its comment from the aggregate clipboard', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Delete this note');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
  await vi.waitFor(() => expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toBe(''));
  expect(api.isActive()).toBe(true); click('copyPrompt'); expect(api.isActive()).toBe(false);
});

it('ended is emitted only after the picker settles inactive', async () => {
  const activeAtEnd: boolean[] = [];
  const listener = (event: Event) => { if ((event as CustomEvent).detail.action === 'ended') activeAtEnd.push(api.isActive()); };
  window.addEventListener('point-grab:capture-session', listener);
  try {
    api.showToolbar(); click('selection'); select(); await accept('Settled note'); click('copyPrompt');
    await vi.waitFor(() => expect(activeAtEnd).toEqual([false]));
  } finally { window.removeEventListener('point-grab:capture-session', listener); }
});

it('finishing during an in-flight accept never reactivates capture', async () => {
  let resolve!: () => void;
  vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(() => new Promise<void>(done => { resolve = done; }));
  api.showToolbar(); click('selection'); select(); await accept('Pending note');
  click('copyPrompt'); resolve();
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  await new Promise(done => setTimeout(done, 0));
  expect(api.isActive()).toBe(false);
});

it.each(['textarea', '.point-grab-comment-submit'])('Escape from %s in a frozen comment skips without ending capture or unfreezing', async (selector) => {
  api.showToolbar(); click('selection'); click('freeze'); select();
  const control = document.querySelector<HTMLElement>(`#__point-grab-comment-popover__ ${selector}`)!;
  control.focus(); control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(api.isActive()).toBe(true);
  expect(document.querySelector('[data-point-grab-btn="freeze"]')?.classList.contains('point-grab-btn-active')).toBe(true);
  expect(document.querySelector('#__point-grab-comment-popover__')?.classList.contains('point-grab-comment-visible')).toBe(false);
});

it('edits and deletes numbered markers without appending duplicate annotations', async () => {
  api.showToolbar(); click('selection'); select(); await accept('Original note');
  await vi.waitFor(() => expect(document.querySelector('[data-point-grab-marker="1"]')).not.toBeNull());
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  expect(document.querySelector<HTMLTextAreaElement>('#__point-grab-comment-popover__ textarea')!.value).toBe('Original note');
  await accept('Edited note');
  await vi.waitFor(() => expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('Edited note'));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).not.toContain('Original note');
  select(); await accept('Second note');
  document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!.click();
  document.querySelector<HTMLButtonElement>('.point-grab-comment-delete')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('[data-point-grab-marker]').length).toBe(1));
  expect(document.querySelector('[data-point-grab-marker="1"]')?.getAttribute('aria-label')).toContain('Second note');
  click('copyPrompt'); await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).not.toContain('Edited note');
  expect(document.querySelectorAll('[data-point-grab-marker]').length).toBe(0);
});

it('publishes canonical lifecycle updates and copies the aggregate on accept while keeping work for a failed finish', async () => {
  const events: any[] = [];
  const listener = (event: Event) => events.push((event as CustomEvent).detail);
  window.addEventListener('point-grab:capture-session', listener);
  try {
    api.showToolbar(); click('selection'); select(); await accept('First note');
    await vi.waitFor(() => expect(events.at(-1)?.action).toBe('accepted'));
    expect(events.at(-1).target.element).toBe(target);
    expect(events.at(-1).annotations[0].comment).toBe('First note');
    expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).toContain('First note');
    select(); document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();
    expect(events.at(-1).action).toBe('skipped'); expect(events.at(-1).annotationCount).toBe(1);
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'));
    click('copyPrompt'); await new Promise(resolve => setTimeout(resolve, 0));
    expect(api.isActive()).toBe(true); expect(events.at(-1).action).not.toBe('ended');
    click('copyPrompt'); await vi.waitFor(() => expect(events.at(-1).action).toBe('ended'));
    expect(events.at(-1).annotationCount).toBe(1); expect(api.isActive()).toBe(false);
  } finally { window.removeEventListener('point-grab:capture-session', listener); }
});

it('automatically opens a comment on selection and retains capture after Accept and Skip until finish', async () => {
  api.showToolbar(); click('selection'); select();
  expect(document.querySelector('#__point-grab-comment-popover__')?.getAttribute('role')).toBe('dialog');
  expect(document.querySelector('.point-grab-comment-submit')?.textContent).toBe('Accept');
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  await accept('Make this clearer');
  expect(api.isActive()).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keyup', { key: 'b', bubbles: true }));
  expect(api.isActive()).toBe(true);
  select(); document.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click();
  expect(api.isActive()).toBe(true);
  for (let i = 2; i <= 4; i++) { select(); await accept(`Comment ${i}`); }
  click('copyPrompt');
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  const prompt = vi.mocked(navigator.clipboard.writeText).mock.lastCall![0];
  expect(prompt).toContain('Make this clearer'); expect(prompt).toContain('Comment 4');
  api.showToolbar(); click('selection'); select(); await accept('Fresh session'); click('copyPrompt');
  await vi.waitFor(() => expect(api.isActive()).toBe(false));
  expect(vi.mocked(navigator.clipboard.writeText).mock.lastCall![0]).not.toContain('Make this clearer');
});