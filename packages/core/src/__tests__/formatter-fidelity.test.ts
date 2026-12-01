// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formatCopyItems } from '../clipboard/format-copy';
import { generateSnippet } from '../clipboard/generate-snippet';
import { createPluginRegistry } from '../plugins/plugin-registry';
import type { Annotation, ElementContext, PointGrabAPI } from '../types';

function context(overrides: Partial<ElementContext> = {}): ElementContext {
  return { element: document.createElement('div'), html: '<div>raw Ω 😀</div>', selector: 'div.keep',
    componentName: null, componentStack: [], filePath: null, line: null, column: null,
    cssClasses: ['keep'], textContent: 'raw Ω 😀', ariaLabel: null, role: null, elementDescription: null, ...overrides };
}
const invalidSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u;

describe('I2 independent formatter fidelity', () => {
  it('has exact null/absent metadata and cleaner passthrough, with no invented descriptions', () => {
    const raw = context();
    expect(generateSnippet(raw, 20)).toBe('target: div.keep\n<div>raw Ω 😀</div>');
    expect(formatCopyItems([{ context: raw, comment: 'Keep all\nΩ 😀' }], 20)).toEqual({
      text: '#1 Keep all\nΩ 😀\ntarget: div.keep\n<div>raw Ω 😀</div>',
      items: ['#1 Keep all\nΩ 😀\ntarget: div.keep\n<div>raw Ω 😀</div>'],
    });
    const html = '<div data-noise="x" class="svelte-abc keep">Ω 😀</div>';
    const c = context({ html, filePath: 'src/Only.vue', line: null, column: 9 });
    expect(generateSnippet(c, 20, [{ pattern: / data-noise="x"/g, replacement: '' }]))
      .toBe('target: div.keep\nsource: src/Only.vue\n<div class="svelte-abc keep">Ω 😀</div>');
    expect(c.html).toBe(html);
  });

  it.each([undefined, NaN, Infinity, -5, 256, 511])('bounds generated UTF16 only, after transforms, at %s', (budget) => {
    const comment = 'Exact instructions é 😀\n\nsecond line\n'.repeat(300);
    const raw = context({ html: '<div>' + 'Ω 😀\n'.repeat(1000) + '</div>',
      componentStack: Array.from({ length: 20 }, (_, i) => ({ name: `Deep${i}`, filePath: 'src/Deep.tsx', line: i + 1, column: 2 })) });
    const registry = createPluginRegistry();
    registry.register({ name: 'tail', hooks: { transformCopyContent: s => s + '\n' + 'tail 😀'.repeat(4000) } }, {} as PointGrabAPI);
    const before = { html: raw.html, stack: JSON.stringify(raw.componentStack) };
    const out = formatCopyItems([{ context: raw, comment }], 20, registry, [], { maxContextChars: budget });
    expect(out.text.startsWith('#1 ' + comment + '\n')).toBe(true);
    expect(out.text.length - comment.length).toBeLessThanOrEqual(budget === undefined || !Number.isFinite(budget) ? 12000 : Math.max(256, Math.floor(budget)));
    expect(out.text).toContain('[context omitted]');
    expect(out.text).not.toMatch(invalidSurrogate);
    expect(raw.html).toBe(before.html); expect(JSON.stringify(raw.componentStack)).toBe(before.stack);
    expect(out.items).toEqual([out.text]);
  });

  it('normalizes impossible budgets upward for all numbered instructions and explicit omissions', () => {
    const notes: Annotation[] = Array.from({ length: 400 }, (_, i) => ({ context: context({ html: '😀'.repeat(1000) }), comment: `Instruction ${i} Ω\nfull second line` }));
    const out = formatCopyItems(notes, 20, undefined, [], { maxContextChars: 1 });
    // Each minimum section is header (#N + space + newline), newline, omission;
    // every separator is two code units. This oracle does not import budget helpers.
    const overhead = notes.reduce((n, _, i) => n + `#${i + 1} \n`.length, 0) + 2 * (notes.length - 1);
    const generated = out.text.length - notes.reduce((n, a) => n + a.comment.length, 0);
    expect(generated).toBeLessThanOrEqual(overhead + notes.length * ('[context omitted]'.length + 1));
    expect(out.items).toHaveLength(400);
    for (let i = 0; i < notes.length; i++) expect(out.items[i]).toBe(`#${i + 1} ${notes[i].comment}\n\n[context omitted]`);
    expect(out.text).toBe(out.items.join('\n\n'));
  });

  it('independently expands every multi-digit file/chain reference to exact originals on both surfaces', () => {
    const notes: Annotation[] = Array.from({ length: 144 }, (_, i) => {
      const path = `src/long-and-repeated-directory/Component${String(i % 12).padStart(2, '0')}.tsx`;
      return { comment: `Instruction ${i} 😀\nsecond line`, context: context({ filePath: path, line: 42, column: 9,
        componentStack: [{ name: `Boundary${i % 12}`, filePath: path, line: 7, column: 2 }] }) };
    });
    const out = formatCopyItems(notes, 20, undefined, [], { maxContextChars: 30000 });
    const definitions = new Map([...out.text.matchAll(/^(?:file|chain) (\$[fc]\d+) = (.*)$/gm)].map(m => [m[1], m[2]]));
    expect(definitions.has('$f10')).toBe(true); expect(definitions.has('$c10')).toBe(true);
    const expanded = (s: string) => s.replace(/\$c\d+\b/g, key => { expect(definitions.has(key)).toBe(true); return definitions.get(key)!; })
      .replace(/\$f\d+\b/g, key => { expect(definitions.has(key)).toBe(true); return definitions.get(key)!; });
    const sections = out.text.slice(out.text.indexOf('#1 ')).split(/\n\n(?=#\d+ )/);
    expect(sections).toHaveLength(notes.length);
    notes.forEach((a, i) => {
      const expected = `#${i + 1} ${a.comment}\ntarget: div.keep\nsource: ${a.context.filePath}:42:9\nvia: Boundary${i % 12}@${a.context.filePath}:7:2\n<div>raw Ω 😀</div>`;
      expect(expanded(sections[i])).toBe(expected);
      expect(expanded(out.items[i].slice(out.items[i].indexOf(`#${i + 1} `)))).toBe(expected);
    });
  });
});
