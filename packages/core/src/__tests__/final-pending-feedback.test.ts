// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { init } from '../grab';
import type { PointGrabAPI } from '../types';
let api: PointGrabAPI;
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const click = (name: string) => document.querySelector<HTMLButtonElement>(`[data-point-grab-btn="${name}"]`)!.click();
const status = () => document.querySelector('#__point-grab-toast__ .point-grab-toast-title')?.textContent;
afterEach(() => { api?.dispose(); document.body.innerHTML = ''; vi.restoreAllMocks(); });
it.each(['success', 'denial'] as const)('final pending stays authoritative after earlier incremental %s, then denial/retry is truthful', async outcome => {
  const writes: Array<{text: string; resolve(): void; reject(): void}> = [];
  Object.assign(navigator, { clipboard: { writeText: vi.fn((text: string) => new Promise<void>((resolve, reject) => writes.push({ text, resolve, reject: () => reject(new Error('denied')) }))) } });
  const target = document.createElement('button'); target.textContent = 'Target'; document.body.append(target);
  api = init({ devOnly: false, mcpWebhook: false }); api.setElementFromPoint(() => target); api.showToolbar(); click('selection');
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); target.click();
  document.querySelector<HTMLTextAreaElement>('textarea')!.value = 'Exact note';
  document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
  expect(writes).toHaveLength(1); click('copyPrompt');
  expect(status()).toBe('Copying reviewed prompt… Please wait');
  if (outcome === 'success') writes[0].resolve(); else writes[0].reject();
  await tick();
  expect(writes).toHaveLength(2);
  // Check the complete actual displayed status, not a body substring also present in the toolbar.
  expect(status()).toBe('Copying reviewed prompt… Please wait');
  expect(document.querySelector('#__point-grab-toast__ .point-grab-toast-icon')).toBeNull();
  expect(api.isActive()).toBe(true);
  writes[1].reject(); await tick();
  expect(status()).toBe('Copy failed; review notes kept. Use End Capture to retry');
  expect(api.isActive()).toBe(true);
  click('copyPrompt'); expect(writes).toHaveLength(3);
  const expected = '#1 Exact note\ntarget: button\n<button>Target</button>';
  expect(writes.map(w => w.text)).toEqual([expected, expected, expected]);
  writes[2].resolve(); await tick();
  expect(status()).toBe('Capture ended; prompt copied'); expect(api.isActive()).toBe(false);
});
it('ordinary incremental success is still presented when no final request owns status', async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  const target = document.createElement('button'); target.textContent = 'Target'; document.body.append(target);
  api = init({ devOnly: false, mcpWebhook: false }); api.setElementFromPoint(() => target); api.showToolbar(); click('selection');
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); target.click();
  document.querySelector<HTMLTextAreaElement>('textarea')!.value = 'Ordinary'; document.querySelector<HTMLButtonElement>('.point-grab-comment-submit')!.click();
  await tick(); expect(status()).toBe('Review prompt copied'); expect(api.isActive()).toBe(true);
});
