import type { ElementContext, HtmlCleaner, ContextFormatOptions } from '../types';
import { boundContext, contextBudget, finiteLimit, safePrefix } from './context-budget';
import { cleanFrameworkAttrs } from '../utils';

function location(file: string | null, line: number | null, column: number | null): string {
  return file ? file + (line != null ? `:${line}` + (column != null ? `:${column}` : '') : '') : '';
}

export function generateSnippet(context: ElementContext, maxContextLines: number, htmlCleaners: HtmlCleaner[] = [], options: ContextFormatOptions = {}): string {
  const parts: string[] = [];
  if (context.selector) parts.push(`target: ${context.selector}`);
  const source = location(context.filePath, context.line, context.column);
  if (source) parts.push(`source: ${source}`);
  const frames = context.componentStack.filter((frame) => frame.name || frame.filePath);
  const maxFrames = finiteLimit(options.maxComponentFrames, 3);
  const lineage = frames.slice(0, maxFrames).map((frame) => {
    const loc = location(frame.filePath, frame.line, frame.column);
    return frame.name + (loc ? `@${loc}` : '');
  });
  if (!frames.length && context.componentName) lineage.push(maxFrames > 0 ? context.componentName : '[1 frame omitted]');
  if (frames.length > maxFrames) lineage.push(`[${frames.length - maxFrames} frame${frames.length - maxFrames === 1 ? '' : 's'} omitted]`);
  if (lineage.length) parts.push(`via: ${lineage.join(' > ')}`);
  const html = cleanFrameworkAttrs(context.html, htmlCleaners);
  const preview = safePrefix(html.split('\n').slice(0, finiteLimit(maxContextLines, 20)).join('\n'), finiteLimit(options.maxHtmlPreviewChars, 800));
  if (preview) parts.push(preview);
  if (preview.length < html.length) parts.push('[HTML omitted]');
  return boundContext(parts.join('\n'), contextBudget(options));
}
