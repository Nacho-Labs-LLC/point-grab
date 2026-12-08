// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { createCaptureMarkers } from '../overlay/capture-markers';
import { Z_INDEX_TOAST, Z_INDEX_TOOLBAR } from '../constants';
import type { Annotation } from '../types';
let markers: ReturnType<typeof createCaptureMarkers>;
afterEach(() => { markers?.dispose(); document.body.replaceChildren(); vi.restoreAllMocks(); });
test('crowded markers exclude the toolbar and remain below controls and receipts', () => {
  const toolbar = document.createElement('div'); toolbar.id = '__point-grab-toolbar__'; document.body.append(toolbar);
  vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue({ left: 276, right: 724, top: 638, bottom: 680, width: 448, height: 42 } as DOMRect);
  const target = document.createElement('h3'); document.body.append(target);
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ left: 258, right: 487, top: 350, bottom: 370, width: 229, height: 20 } as DOMRect);
  const onEdit = vi.fn(); markers = createCaptureMarkers(onEdit);
  const notes: Annotation[] = Array.from({length: 51}, (_, i) => ({ comment: `Note ${i + 1}`, context: { element: target, html: '<h3></h3>', componentName: null, filePath: null, line: null, column: null, componentStack: [], selector: 'h3', cssClasses: [], textContent: null, ariaLabel: null, role: null, elementDescription: null } }));
  markers.render(notes);
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-point-grab-marker]')];
  expect(buttons).toHaveLength(51);
  const positions = new Set<string>();
  for (const [i, button] of buttons.entries()) {
    expect(button.hidden).toBe(false); expect(button.dataset.pointGrabMarker).toBe(String(i + 1));
    expect(button.getAttribute('aria-label')).toBe(`Edit comment ${i + 1}: Note ${i + 1}`);
    expect(Number(button.style.zIndex)).toBeLessThan(Z_INDEX_TOOLBAR);
    expect(Number(button.style.zIndex)).toBeLessThan(Z_INDEX_TOAST);
    const x = parseFloat(button.style.left), y = parseFloat(button.style.top);
    expect(x + 28 <= 276 || x >= 724 || y + 28 <= 638 || y >= 680).toBe(true);
    positions.add(`${x},${y}`); button.click(); expect(onEdit).toHaveBeenLastCalledWith(i);
  }
  expect(positions.size).toBe(51);
  markers.setVisible(false); expect(document.querySelector<HTMLElement>('#__point-grab-capture-markers__')!.hidden).toBe(true);
  markers.setVisible(true); target.remove(); window.dispatchEvent(new Event('resize'));
  expect(buttons.every(button => button.hidden)).toBe(true);
});
