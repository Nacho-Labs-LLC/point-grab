import { expect } from '@playwright/test';

/** Independent reader for the public clipboard grammar, not the production formatter. */
export function expandContextReferences(text: string): string {
  const definitions = new Map<string, string>();
  const lines = text.split('\n');
  while (/^(file|chain) \$[fc]\d+ = /.test(lines[0] ?? '')) {
    const [, alias, value] = /^(?:file|chain) (\$[fc]\d+) = (.*)$/.exec(lines.shift()!)!;
    expect(definitions.has(alias), `duplicate reference ${alias}`).toBe(false);
    definitions.set(alias, value);
  }
  while (lines[0] === '') lines.shift();
  const expand = (value: string, visited = new Set<string>()): string => value.replace(/\$[fc]\d+/g, (alias) => {
    expect(definitions.has(alias), `undefined reference ${alias}`).toBe(true);
    expect(visited.has(alias), `cyclic reference ${alias}`).toBe(false);
    return expand(definitions.get(alias)!, new Set([...visited, alias]));
  });
  for (const alias of definitions.keys()) expand(alias);
  return lines.map((line) => /^(source: |via: )/.test(line) ? expand(line) : line).join('\n');
}
