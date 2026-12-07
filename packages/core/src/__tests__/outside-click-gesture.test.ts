// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';

let api: ReturnType<typeof init> | undefined;
afterEach(() => { api?.dispose(); api = undefined; document.body.innerHTML = ''; vi.useRealTimers(); vi.restoreAllMocks(); });

function editor() {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  api = init({ devOnly: false, mcpWebhook: false });
  const target = document.createElement('button'); target.textContent = 'host target'; document.body.append(target);
  api.setElementFromPoint(() => target); api.showToolbar();
  document.querySelector<HTMLButtonElement>('[data-point-grab-btn="selection"]')!.click();
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); target.click();
  const dialog = document.querySelector<HTMLElement>('#__point-grab-comment-popover__')!;
  const field = dialog.querySelector('textarea')!; field.value = 'Unaccepted draft Ω'; field.focus();
  // At native resize release the hit-test resolves to toolbar UI, so the active
  // picker lets the BODY-retargeted click reach the outside-dismiss listener.
  const selection = document.querySelector<HTMLButtonElement>('[data-point-grab-btn="selection"]')!;
  api.setElementFromPoint(() => selection);
  return { dialog, field, target };
}
function pointer(node: EventTarget, type: string, pointerId = 1) {
  // jsdom lacks native layout/resize. Preserve the actual recorded browser event
  // sequence: textarea down, toolbar up, common BODY click after anchor movement.
  const e = new MouseEvent(type, { bubbles: true, composed: true, button: 0 });
  Object.defineProperties(e, { pointerId: { value: pointerId }, isPrimary: { value: true } });
  node.dispatchEvent(e);
}
function click(node: EventTarget, detail = 1) { node.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail })); }
const visible = (dialog: HTMLElement) => expect(dialog.classList.contains('point-grab-comment-visible'));

it('I3-NATIVE-RESIZE-01 keeps a draft on BODY-retargeted click from native editor resize', () => {
  const { dialog, field } = editor();
  pointer(field, 'pointerdown');
  pointer(document.querySelector('[data-point-grab-btn="selection"]')!, 'pointerup');
  click(document.body);
  visible(dialog).toBe(true); expect(field.value).toBe('Unaccepted draft Ω');
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  // A later separately initiated outside pointer click must still dismiss.
  pointer(document.body, 'pointerdown'); pointer(document.body, 'pointerup'); click(document.body);
  visible(dialog).toBe(false);
});
it('a genuine outside pointer gesture still dismisses and does not save', () => {
  const { dialog } = editor(); pointer(document.body, 'pointerdown'); pointer(document.body, 'pointerup'); click(document.body);
  visible(dialog).toBe(false); expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
});
it('a retargeted click is consumed once, not a global ignore flag', () => {
  const { dialog, field } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerup'); click(document.body);
  visible(dialog).toBe(true); click(document.body); visible(dialog).toBe(false);
});
it('keyboard/programmatic outside activation is not swallowed by an internal pointer gesture', () => {
  const { dialog, field } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerup'); click(document.body, 0);
  visible(dialog).toBe(false);
});
it('pointer cancellation clears a gesture with no click', () => {
  const { dialog, field } = editor(); pointer(field, 'pointerdown'); pointer(field, 'pointercancel'); click(document.body);
  visible(dialog).toBe(false);
});
it('a pointerup without click expires before an unrelated later click', async () => {
  const { dialog, field } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerup');
  await new Promise(resolve => setTimeout(resolve, 10)); click(document.body); visible(dialog).toBe(false);
});
it('a new outside pointerdown replaces an unfinished internal gesture', () => {
  const { dialog, field } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerdown'); pointer(document.body, 'pointerup'); click(document.body);
  visible(dialog).toBe(false);
});
it('Escape and a later new editor do not inherit gesture suppression', () => {
  const { dialog, field, target } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerup');
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); visible(dialog).toBe(false);
  api!.setElementFromPoint(() => target);
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); target.click(); visible(dialog).toBe(true);
  api!.setElementFromPoint(() => document.querySelector('[data-point-grab-btn="selection"]'));
  click(document.body); visible(dialog).toBe(false);
});
it('internal pointer clicks still validate and keyboard Cancel still works', () => {
  const { dialog, field } = editor(); field.value = '';
  const accept = dialog.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!;
  pointer(accept, 'pointerdown'); pointer(accept, 'pointerup'); accept.click();
  visible(dialog).toBe(true); expect(field.getAttribute('aria-invalid')).toBe('true');
  dialog.querySelector<HTMLButtonElement>('.point-grab-comment-cancel')!.click(); visible(dialog).toBe(false);
});
it('disposal removes gesture listeners and cancels queued expiry without affecting a new instance', async () => {
  const { field } = editor(); pointer(field, 'pointerdown'); pointer(document.body, 'pointerup');
  const remove = vi.spyOn(document, 'removeEventListener'); api!.dispose();
  for (const type of ['pointerdown', 'pointerup', 'pointercancel']) expect(remove.mock.calls.some(call => call[0] === type)).toBe(true);
  const next = editor(); await new Promise(resolve => setTimeout(resolve, 10)); click(document.body); visible(next.dialog).toBe(false);
});
