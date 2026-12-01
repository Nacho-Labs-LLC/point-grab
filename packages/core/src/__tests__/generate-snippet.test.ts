// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { generateSnippet } from '../clipboard/generate-snippet';
import type { ElementContext } from '../types';

export function makeContext(overrides: Partial<ElementContext> = {}): ElementContext {
  return { element: document.createElement('button'), html: '<button>Save</button>',
    componentName: null, filePath: null, line: null, column: null, componentStack: [],
    selector: 'button.save', cssClasses: [], textContent: 'Save', ariaLabel: null,
    role: null, elementDescription: "Button: 'Save'", ...overrides };
}

describe('compact snippet', () => {
  it('counts a name-only component against a zero-frame limit', () => {
    expect(generateSnippet(makeContext({ componentName: 'Button' }), 20, [], { maxComponentFrames: 0 }))
      .toBe('target: button.save\nvia: [1 frame omitted]\n<button>Save</button>');
  });

  it('keeps source and target recognizable when identifiers themselves exhaust the budget', () => {
    const context = makeContext({ selector: 'button.' + 'long'.repeat(300), filePath: 'src/Button.tsx', line: 9 });
    const result = generateSnippet(context, 20, [], { maxContextChars: 256 });
    expect(result.length).toBeLessThanOrEqual(256);
    expect(result).toContain('target: button.');
    expect(result).toContain('source: src/Button.tsx:9');
    expect(result).toContain('[context omitted]');
  });

  it('bounds all generated text with explicit omissions and keeps Unicode intact', () => {
    const context = makeContext({ html: '😀'.repeat(1000), selector: 'button.save',
      filePath: 'src/Button.tsx', line: 9 });
    const result = generateSnippet(context, 20, [], { maxContextChars: 256, maxHtmlPreviewChars: 801, maxComponentFrames: 0 });
    expect(result.length).toBeLessThanOrEqual(256);
    expect(result).toMatch(/^target: button.save\nsource: src\/Button.tsx:9/);
    expect(result).toContain('[context omitted]');
    expect(result).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
    expect(generateSnippet(context, NaN, [], { maxContextChars: NaN })).toContain('😀');
    expect(generateSnippet(context, 20, [], { maxContextChars: -1 }).length).toBeLessThanOrEqual(256);
  });

  it('honors frame and HTML limits without changing raw input or emitting empty descriptions', () => {
    const context = makeContext({ html: '<div>\nline two\n</div>', selector: '', componentName: '',
      componentStack: [{ name: 'Child', filePath: null, line: null, column: null }] });
    expect(generateSnippet(context, 1, [], { maxComponentFrames: 0 })).toBe('via: [1 frame omitted]\n<div>\n[HTML omitted]');
    expect(generateSnippet(makeContext({ selector: '', elementDescription: 'ignored' }), 20)).toBe('<button>Save</button>');
    expect(context.html).toContain('line two');
  });
  it('puts target and strongest known source before bounded lineage and HTML without redundant descriptions', () => {
    const context = makeContext({ filePath: 'src/App.tsx', line: 98, column: 7,
      componentStack: ['Child', 'Parent', 'App', 'Root'].map((name, i) => ({ name, filePath: 'src/App.tsx', line: i + 1, column: null })) });
    expect(generateSnippet(context, 20)).toBe('target: button.save\nsource: src/App.tsx:98:7\nvia: Child@src/App.tsx:1 > Parent@src/App.tsx:2 > App@src/App.tsx:3 > [1 frame omitted]\n<button>Save</button>');
    expect(context.componentStack).toHaveLength(4);
  });
});
