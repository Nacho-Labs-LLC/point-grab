import type { Annotation, ContextFormatOptions, HtmlCleaner } from '../types';
import type { PluginRegistry } from '../plugins/plugin-registry';
import { generateSnippet } from './generate-snippet';
import { boundContext, contextBudget, CONTEXT_OMITTED } from './context-budget';

function shareBatch(bodies: string[], items: Annotation[]): { bodies: string[]; definitions: string } {
  if (bodies.length < 2) return { bodies, definitions: '' };
  const definitions: string[] = [];
  const paths = [...new Set(items.flatMap(({ context }) => [context.filePath, ...context.componentStack.map((frame) => frame.filePath)]))]
    .filter((path): path is string => !!path && !/[\r\n]/.test(path)).sort((a, b) => b.length - a.length);
  let fileId = 0;
  for (const path of paths) {
    const alias = `$f${fileId + 1}`;
    const declaration = `file ${alias} = ${path}`;
    let count = 0;
    const replaced = bodies.map((body) => body.split('\n').map((line) => {
      if (!/^(source(?: \([^)]+\))?: |via: )/.test(line)) return line;
      const segments = line.split(path);
      count += segments.length - 1;
      return segments.join(alias);
    }).join('\n'));
    if (count * (path.length - alias.length) > declaration.length + 1) {
      fileId++; definitions.push(declaration); bodies = replaced;
    }
  }
  const chains = new Map<string, number>();
  for (const body of bodies) for (const line of body.split('\n')) {
    if (line.startsWith('via: ')) chains.set(line.slice(5), (chains.get(line.slice(5)) ?? 0) + 1);
  }
  let chainId = 0;
  for (const [chain, count] of chains) {
    const alias = `$c${chainId + 1}`;
    const declaration = `chain ${alias} = ${chain}`;
    if (count * (chain.length - alias.length) <= declaration.length + 1) continue;
    chainId++; definitions.push(declaration);
    bodies = bodies.map((body) => body.split('\n').map((line) => line === `via: ${chain}` ? `via: ${alias}` : line).join('\n'));
  }
  // Chain sharing changes file reference counts; recheck the final savings.
  for (let i = definitions.length - 1; i >= 0; i--) {
    const match = /^file (\$f\d+) = (.*)$/.exec(definitions[i]);
    if (!match) continue;
    const [, alias, path] = match;
    const pattern = new RegExp('\\' + alias + '(?!\\d)', 'g');
    const others = [...bodies, ...definitions.filter((_, j) => j !== i)];
    const count = others.reduce((n, text) => n + (text.match(pattern)?.length ?? 0), 0);
    if (count * (path.length - alias.length) > definitions[i].length + 1) continue;
    bodies = bodies.map((body) => body.replace(pattern, () => path));
    for (let j = 0; j < definitions.length; j++) if (j !== i) definitions[j] = definitions[j].replace(pattern, () => path);
    definitions.splice(i, 1);
  }
  return { bodies, definitions: definitions.length ? definitions.join('\n') + '\n\n' : '' };
}

/** Instructions are attached after transformations: plugins cannot erase or trim them. */
export function formatCopyItems(
  items: Annotation[], maxLines: number, registry?: PluginRegistry,
  cleaners: HtmlCleaner[] = [], options: ContextFormatOptions = {}, numbered = true,
): { text: string; items: string[] } {
  const bodies = items.map(({ context }) => {
    const generated = generateSnippet(context, maxLines, cleaners, { ...options, maxContextChars: Number.MAX_SAFE_INTEGER });
    return registry ? registry.callTransformHook(generated, context) : generated;
  });
  const headers = items.map(({ comment }, i) => numbered ? `#${i + 1} ${comment}\n` : '');
  const separator = '\n\n';
  const overhead = headers.reduce((n, header, i) => n + header.length - (numbered ? items[i].comment.length : 0), 0)
    + Math.max(0, items.length - 1) * separator.length;
  // Impossible tiny budgets normalize upward to retain every numbered instruction
  // and an explicit omission marker for every item, even for very large batches.
  const budget = Math.max(contextBudget(options), overhead + items.length * (CONTEXT_OMITTED.length + 1));
  let shared = shareBatch(bodies, items);
  // Large declarations must not crowd out the stronger per-item target/source.
  if (shared.definitions.length > (budget - overhead) / 3) shared = { bodies, definitions: '' };
  let remaining = budget - overhead - shared.definitions.length;
  const sections = shared.bodies.map((body, i) => {
    const allowance = Math.floor(remaining / (items.length - i));
    const bounded = boundContext(body, allowance);
    remaining -= bounded.length;
    return headers[i] + bounded;
  });
  return { text: shared.definitions + sections.join(separator), items: sections.map((section) => shared.definitions + section) };
}
