// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { copyAnnotationsAsPrompt, copyWithComment, copyElementHtml, copyElementSnippet } from '../toolbar/copy-actions';
import { createPluginRegistry } from '../plugins/plugin-registry';
import { createMcpWebhookPlugin } from '../plugins/mcp-webhook-plugin';
import type { ElementContext, PointGrabAPI } from '../types';

function makeContext(overrides: Partial<ElementContext> = {}): ElementContext {
  return { element: document.createElement('button'), html: '<button>Save</button>',
    componentName: 'Button', filePath: 'src/components/Button.tsx', line: 24, column: 3,
    componentStack: [{ name: 'CheckoutForm', filePath: 'src/components/CheckoutForm.tsx', line: 8, column: 1 }],
    selector: 'button.save', cssClasses: ['save'], textContent: 'Save', ariaLabel: null, role: 'button', elementDescription: 'Button: Save', ...overrides };
}

describe('compact copy actions', () => {
  beforeEach(() => {
    vi.restoreAllMocks(); document.documentElement.innerHTML = '<head></head><body></body>';
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  });

  it('delivers full instructions and untouched raw context through the existing MCP payload', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true } as Response);
    const registry = createPluginRegistry();
    registry.register(createMcpWebhookPlugin(), {} as PointGrabAPI);
    const html = '<button>' + 'raw'.repeat(5000) + '</button>';
    const context = makeContext({ html, componentStack: Array.from({ length: 20 }, (_, i) => ({ name: `Component${i}`, filePath: 'src/Full.tsx', line: i + 1, column: 1 })) });
    const comment = 'Full instruction 😀\n'.repeat(200);
    await copyAnnotationsAsPrompt([{ context, comment }], 20, registry, [], true, { maxContextChars: 256 });
    const payload = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    expect(payload.html).toBe(html);
    expect(payload.componentStack).toEqual(context.componentStack);
    expect(payload.snippet).toContain('#1 ' + comment);
    expect(payload.snippet.length - comment.length).toBeLessThanOrEqual(256);
    expect(payload.selector).toBe(context.selector);
  });

  it('puts a full instruction first and preserves raw data', async () => {
    const context = makeContext();
    expect(await copyWithComment(context, 'Disable while saving.\nKeep this line.', 20)).toBe(true);
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[0][0]).toMatch(/^#1 Disable while saving\.\nKeep this line\.\ntarget: button.save\nsource:/);
    expect(context.html).toBe('<button>Save</button>');
  });

  it('keeps explicit Copy HTML complete', async () => {
    const html = `<section data-private="remove">${'x'.repeat(10000)}</section>`;
    const context = makeContext({ html });
    const cleaners = [{ pattern: / data-private="remove"/g, replacement: '' }];
    await copyElementSnippet(context, 1, undefined, cleaners);
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[0][0]).toContain('[HTML omitted]');
    await copyElementHtml(context, undefined, cleaners);
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[1][0]).toBe(`<section>${'x'.repeat(10000)}</section>`);
    expect(context.html).toBe(html);
  });

  it('shares repeated files and identical lineage only when declarations save space', async () => {
    const registry = createPluginRegistry();
    const success = vi.fn();
    registry.register({ name: 'capture', hooks: { onCopySuccess: success } }, {} as PointGrabAPI);
    const path = 'src/components/very-long-feature-directory/CheckoutForm.tsx';
    const annotations = [1, 2, 3, 4].map((i) => ({ comment: `Change ${i}`, context: makeContext({ filePath: path,
      componentStack: [{ name: 'CheckoutForm', filePath: path, line: 8, column: 1 }, { name: 'Application', filePath: path, line: 3, column: 2 }] }) }));
    await copyAnnotationsAsPrompt(annotations, 20, registry, [], true, { maxContextChars: 1200 });
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    expect(copied).toContain(`file $f1 = ${path}`);
    expect(copied).toContain('chain $c1 = CheckoutForm@$f1:8:1 > Application@$f1:3:2');
    expect(copied.match(/via: \$c1/g)).toHaveLength(4);
    expect(copied.match(/very-long-feature-directory/g)).toHaveLength(1);
    expect(copied.indexOf('file $f1')).toBeLessThan(copied.indexOf('chain $c1'));
    expect(copied.indexOf('chain $c1')).toBeLessThan(copied.indexOf('#1'));
    expect(copied.length - annotations.reduce((n, a) => n + a.comment.length, 0)).toBeLessThanOrEqual(1200);
    for (const [text] of success.mock.calls) {
      expect(text).toContain(`file $f1 = ${path}`);
      expect(text).toContain('chain $c1 =');
      expect(text).toContain('via: $c1');
    }
    await copyAnnotationsAsPrompt([{ comment: 'x', context: makeContext({ filePath: 'x', componentStack: [] }) }], 20);
    expect(vi.mocked(navigator.clipboard.writeText).mock.calls[1][0]).not.toContain('file $f');
  });

  it.each([12000, 20000])('keeps shared references faithful in a transformed batch and every callback at budget %i', async (budget) => {
    const registry = createPluginRegistry();
    const success = vi.fn();
    registry.register({ name: 'prefix', hooks: {
      transformCopyContent: text => 'x'.repeat(18) + '\n' + text,
      onCopySuccess: success,
    } }, {} as PointGrabAPI);
    const paths = Array.from({ length: 12 }, (_, i) => `src/components/repeated-long-feature-directory/Component${String(i).padStart(2, '0')}.tsx`);
    const annotations = Array.from({ length: 200 }, (_, i) => ({ comment: `Change ${i}`, context: makeContext({
      filePath: paths[i % paths.length], selector: '',
      componentStack: [{ name: 'CheckoutForm', filePath: paths[i % paths.length], line: 8, column: 1 }],
    }) }));
    await copyAnnotationsAsPrompt(annotations, 20, registry, [], true, { maxContextChars: budget });
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    const files = new Map([...copied.matchAll(/^file (\$f\d+) = (.*)$/gm)].map(match => [match[1], match[2]]));
    const chains = new Map([...copied.matchAll(/^chain (\$c\d+) = CheckoutForm@(\$f\d+):8:1$/gm)].map(match => [match[1], match[2]]));
    expect(files.has('$f10')).toBe(true);
    expect(chains.has('$c10')).toBe(true);
    expect(success).toHaveBeenCalledTimes(200);
    let retainedSources = 0;
    for (let i = 0; i < annotations.length; i++) {
      const callback = success.mock.calls[i][0] as string;
      expect(callback).toContain(`#${i + 1} ${annotations[i].comment}\n`);
      // Read both delivery surfaces: aggregate clipboard section and standalone callback.
      const section = copied.split(`#${i + 1} ${annotations[i].comment}\n`)[1].split(/\n\n#\d+ /)[0];
      for (const body of [section, callback.split(`#${i + 1} ${annotations[i].comment}\n`)[1]]) {
        for (const line of body.split('\n')) {
          if (line.startsWith('via:')) {
            const match = /^via: (\$c\d+)$/.exec(line);
            expect(match, line).not.toBeNull();
            expect(files.get(chains.get(match![1])!), line).toBe(annotations[i].context.filePath);
          }
          if (!line.startsWith('source:')) continue;
          retainedSources++;
          const match = /^source: (\$f\d+):24:3$/.exec(line);
          expect(match, line).not.toBeNull();
          expect(files.get(match![1]), line).toBe(annotations[i].context.filePath);
        }
        expect(body).not.toMatch(/\$[fc]?(?:…)?\n/);
      }
    }
    if (budget === 20000) expect(retainedSources).toBeGreaterThan(0);
    expect(copied.length - annotations.reduce((n, annotation) => n + annotation.comment.length, 0)).toBeLessThanOrEqual(budget);
  });

  it('does not keep file declarations that stop saving space after chain sharing', async () => {
    const path = 'src/components/very-long-feature-directory/CheckoutForm.tsx';
    const annotations = [1, 2, 3, 4].map((i) => ({ comment: `Change ${i}`, context: makeContext({ filePath: null,
      componentStack: [{ name: 'CheckoutFormLongComponentName', filePath: path, line: 8, column: 1 }] }) }));
    await copyAnnotationsAsPrompt(annotations, 20);
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    expect(copied).not.toContain('file $f');
    expect(copied).toContain(`chain $c1 = CheckoutFormLongComponentName@${path}:8:1`);
  });

  it('budgets after plugins, never trims instructions, and emits each final item exactly once', async () => {
    const registry = createPluginRegistry();
    const transform = vi.fn((text: string) => text + '\n' + '😀'.repeat(10000));
    const success = vi.fn();
    registry.register({ name: 'test', hooks: { transformCopyContent: transform, onCopySuccess: success } }, {} as PointGrabAPI);
    const annotations = [1, 2].map((n) => ({ context: makeContext({ selector: `button.b${n}` }), comment: `${n}: ${'instruction😀\n'.repeat(100)}` }));
    await copyAnnotationsAsPrompt(annotations, 20, registry, [], true, { maxContextChars: 512 });
    const copied = vi.mocked(navigator.clipboard.writeText).mock.calls[0][0];
    expect(copied.length - annotations.reduce((sum, a) => sum + a.comment.length, 0)).toBeLessThanOrEqual(512);
    expect(copied).toContain('#1 ' + annotations[0].comment);
    expect(copied).toContain('#2 ' + annotations[1].comment);
    expect(copied).toContain('target: button.b1');
    expect(copied).toContain('target: button.b2');
    expect(copied).toContain('[context omitted]');
    expect(transform).toHaveBeenCalledTimes(2);
    expect(success).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 2; i++) {
      const [text, context, comment] = success.mock.calls[i];
      expect(text).toContain(`#${i + 1} ${annotations[i].comment}`);
      expect(text.length - annotations[i].comment.length).toBeLessThanOrEqual(512);
      expect(context).toBe(annotations[i].context);
      expect(comment).toBe(annotations[i].comment);
      expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u);
    }
    await copyAnnotationsAsPrompt(annotations, 20, registry, [], false, { maxContextChars: 512 });
    expect(success).toHaveBeenCalledTimes(2);
    expect(transform).toHaveBeenCalledTimes(4);
  });
});
