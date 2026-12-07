import type { OverlayRenderer } from '../overlay/overlay-renderer';
import type { Crosshair } from '../overlay/crosshair';
import type { ComponentResolver, SourceResolver, ClassFilter } from '../types';
import { filterFrameworkClasses } from '../utils';

export interface ElementPicker {
  activate(): void;
  deactivate(): void;
  getHoveredElement(): Element | null;
  dispose(): void;
}

export interface ElementPickerDeps {
  overlay: OverlayRenderer;
  crosshair: Crosshair;
  getComponentResolver: () => ComponentResolver | null;
  getSourceResolver: () => SourceResolver | null;
  getClassFilters?: () => ClassFilter[];
  isToolbarElement?: (el: Element) => boolean;
  getFreezeElement?: () => HTMLElement | null;
  getElementFromPoint?: () => ((x: number, y: number) => Element | null) | null;
  onHover: (element: Element | null) => void;
  onSelect: (element: Element) => void;
}

export function createElementPicker(deps: ElementPickerDeps): ElementPicker {
  let hoveredElement: Element | null = null;
  let listening = false;
  let disposed = false;
  let generation = 0;
  // A callback can deactivate and explicitly reactivate synchronously. That does not
  // grant the old event permission to continue in the new activation.
  const isCurrent = (turn: number): boolean => listening && !disposed && turn === generation;

  function resolveComponentName(el: Element, turn: number): string | null {
    const resolver = deps.getComponentResolver();
    if (!isCurrent(turn) || !resolver) return null;
    const result = resolver(el);
    return isCurrent(turn) ? result?.name ?? null : null;
  }

  function resolveSourcePath(el: Element, turn: number): string | null {
    const resolver = deps.getSourceResolver();
    if (!isCurrent(turn) || !resolver) return null;
    const result = resolver(el);
    if (!isCurrent(turn) || !result?.filePath) return null;
    let path = result.filePath;
    if (result.line != null) path += `:${result.line}`;
    return path;
  }

  function elementAtPoint(x: number, y: number, turn: number): Element | null {
    // Temporarily hide freeze overlay so elementFromPoint can see through it.
    const freezeEl = deps.getFreezeElement?.();
    if (!isCurrent(turn)) return null;
    if (freezeEl) freezeEl.style.pointerEvents = 'none';
    const customFn = deps.getElementFromPoint?.();
    if (!isCurrent(turn)) return null;
    const target = customFn ? customFn(x, y) : document.elementFromPoint(x, y);
    if (!isCurrent(turn)) return null;
    if (freezeEl) freezeEl.style.pointerEvents = 'auto';
    return target;
  }

  function handleMouseMove(e: MouseEvent): void {
    const turn = generation;
    if (!isCurrent(turn)) return;
    const target = elementAtPoint(e.clientX, e.clientY, turn);
    if (!isCurrent(turn) || !target || deps.overlay.isOverlayElement(target)) return;
    if (deps.crosshair.isCrosshairElement(target)) return;
    if (deps.isToolbarElement?.(target)) return;
    if (!isCurrent(turn) || target === hoveredElement) return;

    hoveredElement = target;
    const componentName = resolveComponentName(target, turn);
    if (!isCurrent(turn)) return;
    const sourcePath = resolveSourcePath(target, turn);
    if (!isCurrent(turn)) return;
    const filters = deps.getClassFilters?.() ?? [];
    if (!isCurrent(turn)) return;
    // Also stop callbacks inside the shared utility's multi-class/filter iteration.
    const cssClasses = filterFrameworkClasses(target.classList, filters.map(filter =>
      name => isCurrent(turn) && filter(name)));
    if (!isCurrent(turn)) return;
    deps.overlay.show(target, componentName, sourcePath, cssClasses);
    if (!isCurrent(turn)) return;
    deps.onHover(target);
  }

  function isOwnUI(el: Element): boolean {
    return !!deps.isToolbarElement?.(el) || deps.crosshair.isCrosshairElement(el);
  }

  function handleClick(e: MouseEvent): void {
    const turn = generation;
    if (!isCurrent(turn)) return;
    // The real event target is authoritative; hit-testing may disagree during a fade.
    // The freeze layer covers the page and must still permit picks through it.
    const hit = e.composedPath()[0];
    const freezeEl = deps.getFreezeElement?.();
    if (!isCurrent(turn)) return;
    if (hit instanceof Element && !freezeEl?.contains(hit) && isOwnUI(hit)) return;
    if (!isCurrent(turn)) return;
    const target = elementAtPoint(e.clientX, e.clientY, turn);
    if (!isCurrent(turn)) return;
    if (target && isOwnUI(target)) return;
    if (!isCurrent(turn)) return;

    e.preventDefault();
    e.stopPropagation();
    if (hoveredElement) deps.onSelect(hoveredElement);
  }

  return {
    activate(): void {
      if (disposed || listening) return;
      generation++;
      listening = true;
      deps.crosshair.activate();
      document.addEventListener('mousemove', handleMouseMove, true);
      document.addEventListener('click', handleClick, true);
    },
    deactivate(): void {
      if (!listening) return;
      listening = false;
      generation++;
      hoveredElement = null;
      deps.crosshair.deactivate();
      document.removeEventListener('mousemove', handleMouseMove, true);
      document.removeEventListener('click', handleClick, true);
      deps.overlay.hide();
      deps.onHover(null);
    },
    getHoveredElement(): Element | null {
      return hoveredElement;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      this.deactivate();
    },
  };
}
