import type { ContextFormatOptions } from '../types';

export const CONTEXT_OMITTED = '[context omitted]';

export function finiteLimit(value: number | undefined, fallback: number, minimum = 0): number {
  return value === undefined || !Number.isFinite(value) ? fallback : Math.max(minimum, Math.floor(value));
}

export function contextBudget(options: ContextFormatOptions = {}): number {
  return finiteLimit(options.maxContextChars, 12000, 256);
}

/** UTF-16 character budget, without cutting a surrogate pair. */
export function safePrefix(text: string, limit: number): string {
  let end = Math.max(0, Math.floor(limit));
  if (end < text.length && end > 0 && /[\uD800-\uDBFF]/.test(text[end - 1]) && /[\uDC00-\uDFFF]/.test(text[end])) end--;
  return text.slice(0, end);
}

/** Context references and location fields must never become plausible but wrong prefixes. */
function contextPrefix(text: string, limit: number): string {
  let end = safePrefix(text, limit).length;
  const lineStart = text.lastIndexOf('\n', end - 1) + 1;
  const lineEnd = text.indexOf('\n', lineStart);
  const fullLineEnd = lineEnd < 0 ? text.length : lineEnd;
  if (end < fullLineEnd && /^(source(?: \([^)]+\))?: |via: )/.test(text.slice(lineStart, fullLineEnd))) {
    end = Math.max(0, lineStart - 1);
  }
  for (const reference of text.matchAll(/\$[fc]\d+/g)) {
    if (reference.index >= end) break;
    if (reference.index + reference[0].length > end) {
      end = reference.index;
      break;
    }
  }
  return text.slice(0, end);
}

export function boundContext(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const available = limit - CONTEXT_OMITTED.length - 1;
  const [target, source] = text.split('\n', 2);
  if (available >= 40 && target.startsWith('target: ') && source?.startsWith('source: ') && target.length + source.length + 1 > available) {
    const targetLimit = Math.min(target.length, Math.max(Math.floor(available / 2), available - source.length - 1));
    const compactTarget = target.length > targetLimit ? contextPrefix(target, targetLimit - 1) + '…' : target;
    const sourceLimit = available - compactTarget.length - 1;
    const compactSource = source.length > sourceLimit ? '' : '\n' + source;
    return `${compactTarget}${compactSource}\n${CONTEXT_OMITTED}`;
  }
  return contextPrefix(text, available) + '\n' + CONTEXT_OMITTED;
}
