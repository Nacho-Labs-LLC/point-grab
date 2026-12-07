import type { ElementContext, HtmlCleaner, Annotation, ContextFormatOptions, ComponentResolver, SourceResolver, ClassFilter } from '../types';
import { buildElementContext } from '../clipboard/copy';
import type { PluginRegistry } from '../plugins/plugin-registry';
import { formatCopyItems } from '../clipboard/format-copy';
import { showToast } from '../overlay/toast';
import { cleanFrameworkAttrs } from '../utils';

export function showCaptureStatus(message: string): void {
  showToast(message);
  document.querySelector('#__point-grab-toast__ .point-grab-toast-icon')?.remove();
}

export interface LiveElementDeps {
  getComponentResolver: () => ComponentResolver | null;
  getSourceResolver: () => SourceResolver | null;
  getMaxContextLines: () => number;
  getContextFormatOptions?: () => ContextFormatOptions;
  getClassFilters?: () => ClassFilter[];
  getHtmlCleaners?: () => HtmlCleaner[];
  pluginRegistry: PluginRegistry;
}

/**
 * Lifecycle-safe live Element copy. Mirrors clipboard/copy.ts copyElement (same context, hooks,
 * format, toast, history result) but re-checks disposal after every synchronous callback before
 * dispatch and before every completion side effect (toast/hooks/result).
 */
export async function copyLiveElement(
  element: Element,
  deps: LiveElementDeps,
  isDisposed: () => boolean,
): Promise<{ context: ElementContext; snippet: string } | null> {
  if (isDisposed()) return null;
  const htmlCleaners = deps.getHtmlCleaners?.() ?? [];
  const context = buildElementContext(element, deps.getComponentResolver(), deps.getSourceResolver(), deps.getClassFilters?.() ?? [], htmlCleaners);
  if (isDisposed()) return null;
  deps.pluginRegistry.callHook('onElementSelect', context);
  if (isDisposed()) return null;
  deps.pluginRegistry.callHook('onBeforeCopy', context);
  if (isDisposed()) return null;
  const { text: snippet } = formatCopyItems([{ context, comment: '' }], deps.getMaxContextLines(), deps.pluginRegistry, htmlCleaners, deps.getContextFormatOptions?.(), false);
  if (isDisposed()) return null;
  try {
    await navigator.clipboard.writeText(snippet);
    if (isDisposed()) return null;
    showToast('Copied to clipboard', {
      componentName: context.componentName, filePath: context.filePath,
      line: context.line, column: context.column, cssClasses: context.cssClasses,
    });
    deps.pluginRegistry.callHook('onCopySuccess', snippet, context, undefined);
    return { context, snippet };
  } catch (err) {
    if (isDisposed()) return null;
    deps.pluginRegistry.callHook('onCopyError', err instanceof Error ? err : new Error(String(err)));
    return null;
  }
}

export async function copyElementSnippet(
  context: ElementContext,
  maxLines: number,
  pluginRegistry?: PluginRegistry,
  htmlCleaners: HtmlCleaner[] = [],
  options: ContextFormatOptions = {},
): Promise<boolean> {
  const { text: snippet } = formatCopyItems([{ context, comment: '' }], maxLines, pluginRegistry, htmlCleaners, options, false);
  const ok = await writeAndToast(snippet, 'Copied to clipboard', context);
  if (ok) pluginRegistry?.callHook('onCopySuccess', snippet, context, undefined);
  return ok;
}

export async function copyElementHtml(
  context: ElementContext,
  pluginRegistry?: PluginRegistry,
  htmlCleaners: HtmlCleaner[] = [],
  isDisposed: () => boolean = () => false,
): Promise<boolean> {
  const cleaned = cleanFrameworkAttrs(context.html, htmlCleaners);
  const ok = await writeAndToast(cleaned, 'HTML copied to clipboard', context, isDisposed);
  if (ok && !isDisposed()) pluginRegistry?.callHook('onCopySuccess', cleaned, context, undefined);
  return ok;
}

export async function copyElementStyles(element: Element, isDisposed: () => boolean = () => false): Promise<boolean> {
  if (!element.isConnected) {
    showToast('Element is no longer on the page');
    return false;
  }

  // Picker cursor styling is tool UI, not an authored style to export. Suspend
  // its stylesheet while reading, without changing DOM/classes or painting a frame.
  const pickerSheet = (document.getElementById('__point-grab-crosshair-styles__') as HTMLStyleElement | null)?.sheet;
  const wasDisabled = pickerSheet?.disabled ?? false;
  if (pickerSheet) pickerSheet.disabled = true;
  try {
    const computed = window.getComputedStyle(element);
    const tag = element.tagName.toLowerCase();
    const lines: string[] = [`/* Computed styles for <${tag}> */`, `${tag} {`];

    const props = [
      'display', 'position', 'top', 'right', 'bottom', 'left',
      'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
      'margin', 'padding',
      'border', 'border-radius',
      'background', 'background-color',
      'color', 'font', 'font-size', 'font-weight', 'font-family', 'line-height',
      'text-align', 'text-decoration', 'text-transform',
      'opacity', 'overflow', 'z-index',
      'flex-direction', 'justify-content', 'align-items', 'gap',
      'grid-template-columns', 'grid-template-rows',
      'box-shadow', 'cursor', 'transition', 'transform',
    ];

    for (const prop of props) {
      const value = computed.getPropertyValue(prop);
      if (value && value !== 'none' && value !== 'normal' && value !== 'auto' && value !== '0px' && value !== 'visible') {
        lines.push(`  ${prop}: ${value};`);
      }
    }

    lines.push('}');
    const css = lines.join('\n');

    return writeAndToast(css, 'Styles copied to clipboard', undefined, isDisposed);
  } finally {
    if (pickerSheet) pickerSheet.disabled = wasDisabled;
  }
}

export async function copyWithComment(
  context: ElementContext,
  comment: string,
  maxLines: number,
  pluginRegistry?: PluginRegistry,
  htmlCleaners: HtmlCleaner[] = [],
  options: ContextFormatOptions = {},
): Promise<boolean> {
  const { text: full } = formatCopyItems([{ context, comment }], maxLines, pluginRegistry, htmlCleaners, options);
  const ok = await writeAndToast(full, 'Copied commented grab', context);
  if (ok) pluginRegistry?.callHook('onCopySuccess', full, context, comment);
  return ok;
}

export async function copyAnnotationsAsPrompt(
  annotations: Annotation[],
  maxLines: number,
  pluginRegistry?: PluginRegistry,
  htmlCleaners: HtmlCleaner[] = [],
  emitHooks = true,
  options: ContextFormatOptions = {},
  isDisposed: () => boolean = () => false,
  shouldPresent: () => boolean = () => true,
): Promise<boolean> {
  if (annotations.length === 0) return false;

  const { text: full, items } = formatCopyItems(annotations, maxLines, pluginRegistry, htmlCleaners, options);
  const ok = await writeAndToast(
    full,
    emitHooks ? 'Capture ended; prompt copied' : 'Review prompt copied',
    undefined,
    isDisposed,
    'Copy failed; review notes kept. Use End Capture to retry',
    shouldPresent,
  );
  // Incremental review snapshots update the clipboard; only Finish delivers to plugins.
  if (ok && pluginRegistry && emitHooks && !isDisposed()) {
    for (const [i, { context, comment }] of annotations.entries()) {
      pluginRegistry.callHook('onCopySuccess', items[i], context, comment);
    }
  }
  return ok;
}

async function writeAndToast(text: string, message: string, context?: ElementContext, isDisposed: () => boolean = () => false, failure = 'Failed to copy to clipboard', shouldPresent: () => boolean = () => true): Promise<boolean> {
  // User formatting callbacks may dispose synchronously before dispatch.
  if (isDisposed()) return false;
  try {
    await navigator.clipboard.writeText(text);
    if (isDisposed() || !shouldPresent()) return true; // Started I/O settles without superseding newer status.
    showToast(message, context ? {
      componentName: context.componentName,
      filePath: context.filePath,
      line: context.line,
      column: context.column,
      cssClasses: context.cssClasses,
    } : undefined);
    return true;
  } catch {
    if (!isDisposed() && shouldPresent()) showCaptureStatus(failure);
    return false;
  }
}
