// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { createCaptureMarkers } from '../overlay/capture-markers';
import type { Annotation } from '../types';

let markers: ReturnType<typeof createCaptureMarkers>;
afterEach(() => { markers?.dispose(); document.body.replaceChildren(); vi.restoreAllMocks(); });
const rect = (left = 100, top = 100) => ({ left, right: left + 100, top, bottom: top + 30, width: 100, height: 30 } as DOMRect);
function setup() {
  const host = document.createElement('section'), target = document.createElement('h3');
  host.append(target); document.body.append(host);
  const geometry = vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(rect());
  const note: Annotation = { comment: 'Original Ω', context: { element: target, html: '<h3>Original</h3>', selector: 'h3', componentName: null, filePath: null, line: null, column: null, componentStack: [], cssClasses: [], textContent: 'Original', ariaLabel: null, role: null, elementDescription: null } };
  const onEdit = vi.fn(); markers = createCaptureMarkers(onEdit); markers.render([note]);
  const button = document.querySelector<HTMLButtonElement>('[data-point-grab-marker="1"]')!;
  return { host, target, geometry, note, button, onEdit };
}
const mutations = async () => { await Promise.resolve(); await Promise.resolve(); };

test('resume synchronously hides a detached original without retargeting its snapshot', () => {
  const { host, target, note, button } = setup(); markers.setVisible(false);
  const replacement = document.createElement('h3'); host.replaceChildren(replacement);
  markers.setVisible(true); // No scroll, resize, or mutation microtask required.
  expect(button.hidden).toBe(true); expect(target.isConnected).toBe(false);
  expect(note.context.element).toBe(target); expect(note.context.html).toBe('<h3>Original</h3>');
  expect(document.querySelector('[data-point-grab-marker="1"]')).toBe(button);
});

test('active host replacement hides its stale badge after mutation delivery', async () => {
  const { host, button, note, target } = setup(); host.replaceChildren(document.createElement('h3'));
  await mutations(); expect(button.hidden).toBe(true); expect(note.context.element).toBe(target);
});

test('removing an ancestor hides the original; reattachment restores the same marker and focus identity', async () => {
  const { host, button } = setup(); button.focus(); expect(document.activeElement).toBe(button);
  host.remove(); await mutations(); expect(button.hidden).toBe(true);
  document.body.append(host); await mutations(); expect(button.hidden).toBe(false);
  expect(document.querySelector('[data-point-grab-marker="1"]')).toBe(button);
});

test('resume refreshes offscreen geometry on both axes before exposing markers', () => {
  const { geometry, button } = setup();
  for (const r of [rect(100, -100), rect(100, innerHeight + 1), rect(-200, 100), rect(innerWidth + 1, 100)]) {
    markers.setVisible(false); geometry.mockReturnValue(r); markers.setVisible(true); expect(button.hidden).toBe(true);
  }
  geometry.mockReturnValue(rect()); markers.setVisible(true); expect(button.hidden).toBe(false);
});

test('relevant ancestor class mutation refreshes position without rebuilding buttons or stealing focus', async () => {
  const { host, geometry, button, onEdit } = setup(); button.focus();
  geometry.mockReturnValue(rect(100, innerHeight + 1)); host.className = 'moved'; await mutations(); expect(button.hidden).toBe(true);
  geometry.mockReturnValue(rect(200, 120)); host.className = ''; await mutations(); expect(button.hidden).toBe(false);
  expect(button.style.left).toBe('286px'); expect(button.style.top).toBe('106px');
  expect(document.activeElement).toBe(button); button.click(); expect(onEdit).toHaveBeenCalledExactlyOnceWith(0);
});

test('clear disconnects old host observations and a new render preserves repeat identity and renumbering', async () => {
  const { host, note, button, onEdit } = setup(); markers.clear(); host.remove(); await mutations();
  expect(document.querySelector('[data-point-grab-marker]')).toBeNull();
  document.body.append(host); markers.render([note, { ...note, comment: 'Repeat' }]);
  const repeat = [...document.querySelectorAll<HTMLButtonElement>('[data-point-grab-marker]')];
  expect(repeat).toHaveLength(2); expect(repeat[0]).not.toBe(button);
  expect(repeat[0].style.top).not.toBe(repeat[1].style.top); repeat[1].click(); expect(onEdit).toHaveBeenLastCalledWith(1);
  markers.render([{ ...note, comment: 'Repeat' }]);
  expect(document.querySelector('[data-point-grab-marker="1"]')?.getAttribute('aria-label')).toBe('Edit comment 1: Repeat');
});

test('queued host mutation and public calls cannot revive disposed markers', async () => {
  const { host, note } = setup(); host.remove(); markers.dispose(); markers.dispose();
  await mutations(); markers.setVisible(true); markers.render([note]); window.dispatchEvent(new Event('resize'));
  expect(document.querySelector('#__point-grab-capture-markers__')).toBeNull();
});
