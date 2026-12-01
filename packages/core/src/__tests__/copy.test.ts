// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { buildElementContext, copyElement } from '../clipboard/copy';
import { createPluginRegistry } from '../plugins/plugin-registry';
import type { PointGrabAPI } from '../types';
import type { ComponentResolver, SourceResolver, ClassFilter } from '../types';

describe('buildElementContext', () => {
  it('bounds the default copy path after transformation using live formatting options', async () => {
    const element = document.createElement('button'); element.textContent = '😀'.repeat(1000);
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const registry = createPluginRegistry(); const success = vi.fn();
    const transform = vi.fn((text: string) => text + 'x'.repeat(20000));
    registry.register({ name: 'test', hooks: { transformCopyContent: transform, onCopySuccess: success } }, {} as PointGrabAPI);
    const result = await copyElement(element, { getComponentResolver: () => null, getSourceResolver: () => null,
      getMaxContextLines: () => 20, getContextFormatOptions: () => ({ maxContextChars: 256, maxHtmlPreviewChars: 100 }), pluginRegistry: registry });
    expect(result!.snippet.length).toBeLessThanOrEqual(256);
    expect(result!.snippet).toContain('[context omitted]');
    expect(result!.context.html).toBe(element.outerHTML);
    expect(transform).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledWith(result!.snippet, result!.context, undefined);
  });
  it('uses explicit frame sources and never borrows host locations for unknown frames', () => {
    const el = document.createElement('button');
    const host = document.createElement('section');
    const componentResolver: ComponentResolver = () => ({
      name: 'Child', hostElement: null,
      stack: [
        { name: 'Child', hostElement: null, source: { filePath: 'Parent.tsx', line: 7, column: 2 } },
        { name: 'Parent', hostElement: host, source: null },
      ],
    });
    const sourceResolver: SourceResolver = vi.fn(() => ({ filePath: 'Selected.tsx', line: 99, column: 1 }));
    expect(buildElementContext(el, componentResolver, sourceResolver).componentStack).toEqual([
      { name: 'Child', filePath: 'Parent.tsx', line: 7, column: 2 },
      { name: 'Parent', filePath: null, line: null, column: null },
    ]);
    expect(sourceResolver).toHaveBeenCalledTimes(1);
  });

  it('builds basic element context without resolvers', () => {
    const el = document.createElement('div');
    el.id = 'test-id';
    el.className = 'class1 class2';
    el.textContent = '  Some   text  ';

    const context = buildElementContext(el, null, null);

    expect(context.element).toBe(el);
    expect(context.selector).toBe('div#test-id.class1.class2');
    expect(context.cssClasses).toEqual(['class1', 'class2']);
    expect(context.html).toBe('<div id="test-id" class="class1 class2">  Some   text  </div>');
    expect(context.textContent).toBe('Some text');
    expect(context.componentName).toBeNull();
    expect(context.filePath).toBeNull();
    expect(context.componentStack).toEqual([]);
  });

  it('integrates with component and source resolvers', () => {
    const el = document.createElement('button');
    const componentResolver: ComponentResolver = vi.fn().mockReturnValue({
      name: 'MyButton',
      stack: []
    });
    const sourceResolver: SourceResolver = vi.fn().mockReturnValue({
      filePath: 'src/components/Button.tsx',
      line: 10,
      column: 5
    });

    const context = buildElementContext(el, componentResolver, sourceResolver);

    expect(componentResolver).toHaveBeenCalledWith(el);
    expect(sourceResolver).toHaveBeenCalledWith(el);
    expect(context.componentName).toBe('MyButton');
    expect(context.filePath).toBe('src/components/Button.tsx');
    expect(context.line).toBe(10);
    expect(context.column).toBe(5);
  });

  it('builds component stack with source info', () => {
    const el = document.createElement('div');
    const host1 = document.createElement('section');
    const host2 = document.createElement('article');

    const componentResolver: ComponentResolver = vi.fn().mockReturnValue({
      name: 'Leaf',
      stack: [
        { name: 'Child', hostElement: host1 },
        { name: 'Parent', hostElement: host2 },
        { name: 'Root', hostElement: null }
      ]
    });

    const sourceResolver: SourceResolver = vi.fn((element) => {
      if (element === el) return { filePath: 'el.ts', line: 1, column: 1 };
      if (element === host1) return { filePath: 'host1.ts', line: 10, column: 2 };
      if (element === host2) return { filePath: 'host2.ts', line: 20, column: 3 };
      return null;
    });

    const context = buildElementContext(el, componentResolver, sourceResolver);

    expect(context.componentStack).toEqual([
      { name: 'Child', filePath: 'host1.ts', line: 10, column: 2 },
      { name: 'Parent', filePath: 'host2.ts', line: 20, column: 3 },
      { name: 'Root', filePath: null, line: null, column: null }
    ]);
  });

  it('collapses adjacent entries for the same component to the innermost one', () => {
    const el = document.createElement('span');
    const hosts = [1, 2, 3, 4].map(() => document.createElement('div'));
    const componentResolver: ComponentResolver = vi.fn().mockReturnValue({
      name: 'NoteCard',
      stack: [
        { name: 'NoteCard', hostElement: hosts[0] }, { name: 'NoteCard', hostElement: hosts[1] },
        { name: 'App', hostElement: hosts[2] }, { name: 'App', hostElement: hosts[3] },
      ],
    });
    const sourceResolver: SourceResolver = vi.fn((element) => ({ filePath: 'x.svelte', line: hosts.indexOf(element as HTMLDivElement) + 1, column: 0 }));
    expect(buildElementContext(el, componentResolver, sourceResolver).componentStack).toEqual([
      { name: 'NoteCard', filePath: 'x.svelte', line: 1, column: 0 },
      { name: 'App', filePath: 'x.svelte', line: 3, column: 0 },
    ]);
  });

  it('applies class filters', () => {
    const el = document.createElement('div');
    el.className = 'keep-me remove-me ng-binding';

    const classFilters: ClassFilter[] = [
      (c) => c !== 'remove-me',
      (c) => !c.startsWith('ng-')
    ];

    const context = buildElementContext(el, null, null, classFilters);

    expect(context.cssClasses).toEqual(['keep-me']);
    expect(context.selector).toBe('div.keep-me');
  });

  it('truncates long text content', () => {
    const el = document.createElement('div');
    el.textContent = 'a'.repeat(300);

    const context = buildElementContext(el, null, null);

    expect(context.textContent?.length).toBe(201); // 200 + '…'
    expect(context.textContent?.endsWith('…')).toBe(true);
  });

  it('extracts ARIA attributes and element description', () => {
    const el = document.createElement('button');
    el.setAttribute('aria-label', 'Submit Form');
    el.setAttribute('role', 'button');
    el.textContent = 'Click me';

    const context = buildElementContext(el, null, null);

    expect(context.ariaLabel).toBe('Submit Form');
    expect(context.role).toBe('button');
    expect(context.elementDescription).toBe("Button: 'Submit Form'");
  });

  it('handles null textContent', () => {
    const el = document.createElement('div');
    // element with no children has null or empty textContent depending on implementation,
    // but JSDOM usually returns ""

    const context = buildElementContext(el, null, null);
    expect(context.textContent).toBeNull();
  });
});
