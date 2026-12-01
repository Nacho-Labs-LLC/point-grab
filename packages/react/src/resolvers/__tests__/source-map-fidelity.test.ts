// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lookupOriginal, clearSourceMaps, settleSourceMaps } from '../source-map';
import { resolveSource } from '../source-resolver';

afterEach(() => { clearSourceMaps(); vi.unstubAllGlobals(); });
const url = () => `${location.origin}/src/Deep.tsx?t=123`;
function element() {
  const el = document.createElement('strong');
  Object.assign(el, { '__reactFiber$fidelity': { tag: 5, type: 'strong', return: null,
    _debugStack: { stack: `at Deep (${url()}:2:21)` } } });
  return el;
}
function inline(mappings: string) {
  const map = { version: 3, sources: ['Deep.tsx'], mappings };
  return `transformed();\n//# sourceMappingURL=data:application/json;base64,${btoa(JSON.stringify(map))}`;
}

describe('source coordinates must be supported by a mapping', () => {
  it.each(['missing', 'fetch failure', 'unmapped line'] as const)('keeps file-only metadata after %s, including cold lookup', async (mode) => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (mode === 'fetch failure') throw new Error('offline');
      return { ok: true, text: async () => mode === 'missing' ? 'transformed();' : inline('AAAA') };
    }));
    const el = element();
    const expected = { filePath: 'src/Deep.tsx', line: null, column: null };
    expect(resolveSource(el)).toEqual(expected);
    await settleSourceMaps();
    expect(resolveSource(el)).toEqual(expected);
  });

  it('does not borrow a later mapped segment for a preceding generated position', async () => {
    // source-map v3 literal: generated column 10 -> source line 1 / column 1.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => inline('UAAA') })));
    lookupOriginal(url(), 1, 1); await settleSourceMaps();
    expect(lookupOriginal(url(), 1, 1)).toBeNull();
    expect(lookupOriginal(url(), 1, 11)).toEqual({ filePath: 'src/Deep.tsx', line: 1, column: 1 });
  });

  it('respects a generated-only segment instead of extending an earlier source across it', async () => {
    // generated column 0 mapped; column 10 explicitly has no original source.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => inline('AAAA,U') })));
    lookupOriginal(url(), 1, 1); await settleSourceMaps();
    expect(lookupOriginal(url(), 1, 1)).toEqual({ filePath: 'src/Deep.tsx', line: 1, column: 1 });
    expect(lookupOriginal(url(), 1, 11)).toBeNull();
  });

  it('resolves external-map relative sources against the map URL, not the generated module', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => ({ ok: true, text: async () =>
      String(input).endsWith('/maps/deep.js.map')
        ? JSON.stringify({ version: 3, sources: ['Deep.tsx'], mappings: 'AAAA' })
        : 'transformed();\n//# sourceMappingURL=/maps/deep.js.map' })));
    lookupOriginal(url(), 1, 1); await settleSourceMaps();
    expect(lookupOriginal(url(), 1, 1)).toEqual({ filePath: 'maps/Deep.tsx', line: 1, column: 1 });
  });
});
