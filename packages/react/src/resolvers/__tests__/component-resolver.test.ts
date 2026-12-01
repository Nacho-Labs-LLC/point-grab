// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ComponentResolver, ElementContext, SourceResolver } from '@point-grab/core';
import { resolveComponent } from '../component-resolver';
import { resolveSource } from '../source-resolver';

// Runtime source fixtures keep this cross-package regression inside React's rootDir.
const { buildElementContext } = await vi.importActual<{
  buildElementContext: (element: Element, component: ComponentResolver, source: SourceResolver) => ElementContext;
}>('../../../../core/src/clipboard/copy');
const { generateSnippet } = await vi.importActual<{
  generateSnippet: (context: ElementContext, maxLines: number) => string;
}>('../../../../core/src/clipboard/generate-snippet');

function capture(components: object[]) {
  const element = document.createElement('button');
  element.textContent = 'Save';
  let parent: object | null = null;
  for (const component of [...components].reverse()) {
    parent = { stateNode: null, return: parent, ...component };
  }
  Object.assign(element, {
    '__reactFiber$test': {
      tag: 5, type: 'button', stateNode: element, return: parent,
      _debugSource: { fileName: 'src/Button.tsx', lineNumber: 12, columnNumber: 7 },
    },
  });
  return buildElementContext(element, resolveComponent, resolveSource);
}

describe('React component ancestry context', () => {
  it.each([
    { tag: 11, type: { render: function ForwardedButton() {} }, name: 'ForwardedButton' },
    { tag: 14, type: { type: function MemoButton() {} }, name: 'MemoButton' },
    { tag: 15, type: function SimpleMemoButton() {}, name: 'SimpleMemoButton' },
    { tag: 14, type: { displayName: 'NamedMemo', type: function Inner() {} }, name: 'NamedMemo' },
  ])('keeps the name and source of a null-host wrapper ($name)', ({ tag, type, name }) => {
    const context = capture([
      { tag, type, _debugSource: { fileName: 'src/Form.tsx', lineNumber: 20, columnNumber: 4 } },
    ]);
    expect(context.componentName).toBe(name);
    expect(context.componentStack).toEqual([
      { name, filePath: 'src/Form.tsx', line: 20, column: 4 },
    ]);
  });

  it('retains distinct same-named component boundaries in the lineage', () => {
    const context = capture([
      { tag: 0, type: function Panel() {}, _debugSource: { fileName: 'src/Panel.tsx', lineNumber: 20 } },
      { tag: 0, type: function Panel() {}, _debugSource: { fileName: 'src/App.tsx', lineNumber: 40 } },
    ]);
    expect(context.componentStack).toEqual([
      { name: 'Panel', filePath: 'src/Panel.tsx', line: 20, column: null },
      { name: 'Panel', filePath: 'src/App.tsx', line: 40, column: null },
    ]);
  });

  it('keeps null-host function component sources distinct from the selected DOM source', () => {
    const context = capture([
      { tag: 0, type: function SaveButton() {}, _debugSource: { fileName: 'src/Form.tsx', lineNumber: 30, columnNumber: 5 } },
      { tag: 0, type: function Form() {}, _debugStack: { stack: 'at App (src/App.tsx:40:3)' } },
      { tag: 0, type: function App() {} },
    ]);

    expect(context.componentStack).toEqual([
      { name: 'SaveButton', filePath: 'src/Form.tsx', line: 30, column: 5 },
      { name: 'Form', filePath: 'src/App.tsx', line: 40, column: 3 },
      { name: 'App', filePath: null, line: null, column: null },
    ]);
    expect(generateSnippet(context, 20).split('\n')).toEqual([
      'target: button',
      'source: src/Button.tsx:12:7',
      'via: SaveButton@src/Form.tsx:30:5 > Form@src/App.tsx:40:3 > App',
      '<button>Save</button>',
    ]);
  });
});
