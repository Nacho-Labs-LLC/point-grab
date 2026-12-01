import type { Annotation } from '../types';
import { Z_INDEX_TOAST } from '../constants';

/** Session markers are tool UI, excluded from both picking and freeze rollback. */
export function createCaptureMarkers(onEdit: (index: number) => void) {
  let container: HTMLDivElement | null = null;
  let entries: readonly Annotation[] = [];
  let visible = true;
  let disposed = false;
  // Observe only accepted targets and their ancestor chains, not a document-wide
  // subtree. Host replacement can detach a target without a scroll/resize.
  const observer = new MutationObserver(() => {
    if (disposed || !container) return;
    position();
    observeTargets();
  });
  function observeTargets(): void {
    observer.disconnect();
    const ancestors = new Set<Element>([document.body]);
    for (const entry of entries) {
      for (let element: Element | null = entry.context.element; element; element = element.parentElement) ancestors.add(element);
    }
    for (const element of ancestors) observer.observe(element, {
      childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'],
    });
  }
  function position(): void {
    if (disposed || !container) return;
    const placed: Array<{ x: number; y: number }> = [];
    // Reserve the visible toolbar/receipt footprint, not just other badges.
    // Stacking below controls is also required: a menu/receipt may open without
    // a marker render, and later DOM order must never steal its pointer target.
    const reserved = ['__point-grab-toolbar__', '__point-grab-toast__'].flatMap(id => {
      const element = document.getElementById(id);
      if (!element || element.hidden) return [];
      const rect = element.getBoundingClientRect();
      return rect.width && rect.height ? [rect] : [];
    });
    const occupied = (x: number, y: number) =>
      placed.some(point => Math.abs(point.x - x) < 32 && Math.abs(point.y - y) < 32) ||
      reserved.some(rect => x < rect.right + 4 && x + 28 > rect.left - 4 && y < rect.bottom + 4 && y + 28 > rect.top - 4);
    container?.querySelectorAll<HTMLButtonElement>('button').forEach((button, index) => {
      const element = entries[index].context.element;
      const rect = element.getBoundingClientRect();
      button.hidden = !element.isConnected || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth;
      if (button.hidden) return;
      let x = Math.max(0, Math.min(innerWidth - 28, rect.right - 14));
      let y = Math.max(0, Math.min(innerHeight - 28, rect.top - 14));
      // Repeated annotations on one element must remain individually clickable.
      const slots = Math.ceil(innerWidth / 32) * Math.ceil(innerHeight / 32);
      for (let attempt = 0; attempt < slots && occupied(x, y); attempt++) {
        y += 32;
        if (y > innerHeight - 28) { y = 0; x = Math.max(0, x - 32); }
      }
      placed.push({ x, y });
      button.style.left = `${x}px`;
      button.style.top = `${y}px`;
    });
  }
  function clear(): void { observer.disconnect(); container?.remove(); container = null; entries = []; }
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  return {
    render(annotations: readonly Annotation[]) {
      if (disposed) return;
      clear(); entries = annotations;
      if (!entries.length) return;
      container = document.createElement('div'); container.id = '__point-grab-capture-markers__';
      container.hidden = !visible;
      for (const [index, annotation] of entries.entries()) {
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.pointGrabMarker = String(index + 1);
        button.textContent = String(index + 1); button.setAttribute('aria-label', `Edit comment ${index + 1}: ${annotation.comment}`);
        button.style.cssText = `position:fixed;z-index:${Z_INDEX_TOAST - 1};width:28px;height:28px;border:2px solid white;border-radius:50%;background:#2563eb;color:white;font:600 12px sans-serif;cursor:pointer;pointer-events:auto`;
        button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); onEdit(index); });
        container.append(button);
      }
      document.body.append(container); position(); observeTargets();
    },
    setVisible(value: boolean) {
      if (disposed) return;
      visible = value;
      // Refresh while still hidden: resumption must never expose cached geometry.
      if (value) { position(); if (container) observeTargets(); }
      if (container) container.hidden = !value;
    },
    isMarkerElement(element: Element) { return !!container?.contains(element); },
    clear,
    dispose() { disposed = true; clear(); window.removeEventListener('scroll', position, true); window.removeEventListener('resize', position); },
  };
}