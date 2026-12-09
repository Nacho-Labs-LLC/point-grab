# Writing custom adapters

Use a built-in [framework guide](../README.md#framework-guides) when available. A custom adapter supplies metadata to core; it cannot recover source locations your framework never exposes. This guide describes the current checkout, not an implemented Qwik or other third-party integration.

## The two function types

Import `ComponentResolver` and `SourceResolver` from `@point-grab/core`. They are functions, not resolver classes. Exact types live in [types.ts](../packages/core/src/types.ts).

- Component resolution returns `name`, `hostElement` and an optional closest-first `stack`, or null.
- Source resolution returns nullable `filePath`, `line` and `column`, or null. Preserve the coordinate convention of the metadata provider; adapters do not share a guaranteed universal column base.
- A stack frame can supply `source?: ReturnType<SourceResolver>`. Explicit `source: null` means unknown, not permission to borrow the host's location. Omitted `source` permits core to try the source resolver on that host.

## Wiring up an adapter

The following **browser integration example** uses an explicit metadata contract authored by your app. `data-component-name` and `data-source-file` here are illustrative application attributes, not a claim about any framework's private runtime API.

```typescript
import {
  init,
  type ComponentResolver,
  type SourceResolver,
} from '@point-grab/core';

const resolveSource: SourceResolver = (element) => {
  const filePath = element.getAttribute('data-source-file');
  return filePath ? { filePath, line: null, column: null } : null;
};

const resolveComponent: ComponentResolver = (element) => {
  const stack: Array<{
    name: string;
    hostElement: Element;
    source: ReturnType<SourceResolver>;
  }> = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const name = node.getAttribute('data-component-name');
    if (name) stack.push({ name, hostElement: node, source: resolveSource(node) });
  }
  return {
    name: stack[0]?.name ?? null,
    hostElement: stack[0]?.hostElement ?? null,
    stack,
  };
};

const inspector = init({ mcpWebhook: false });
inspector.setComponentResolver(resolveComponent);
inspector.setSourceResolver(resolveSource);
// Your integration teardown must call inspector.dispose().
```

Initialize once behind your app's development guard, in the browser. Only one resolver of each kind is active per inspector; replacing it overwrites the previous resolver. Use direct frame source metadata when multiple logical components share one host. Names and locations can remain null independently.

## Class filters and HTML cleaners

Filters keep a class only when **every** `ClassFilter` returns true. `HtmlCleaner` regex/replacement pairs run sequentially on captured HTML. This excerpt extends the inspector above:

```typescript
inspector.setOptions({
  classFilters: [(name) => !name.startsWith('fw-')],
  htmlCleaners: [
    { pattern: /\sdata-component-name="[^"]*"/gi, replacement: '' },
    { pattern: /\sdata-source-file="[^"]*"/gi, replacement: '' },
  ],
});
```

`setOptions` replaces arrays. If augmenting an existing adapter, retain its exported default filters/cleaners. Initial built-in adapter setup combines caller filters with its own; a later array replacement does not.

## Example: building a Qwik adapter

No Qwik adapter or verified Qwik debug metadata contract ships in this checkout. Treat framework-private properties as version-specific, not stable APIs. Use the explicit metadata example above as a resolver pattern, then verify the real framework's current debug surface before implementing an integration. Do not present invented `__q_component__` fields or hypothetical source paths as a working guide.

## Testing adapters

Test missing metadata, nested components, repeated names, detached nodes and source fields independently. Assert unknown locations remain null. Then run against a real app: inspect a class-bearing target, Accept a comment, End Capture & Copy and read the actual clipboard. For immediate text use explicit Copy Element; clicking a default target alone opens an editor and is not a clipboard oracle.

### Performance

Hover resolution is a hot path. Keep it synchronous and small; avoid document-wide queries, computed style scans and network calls. If asynchronous metadata loading is needed, return only known hints until it is ready, as the React source-map resolver does.

## Checklist

- Handle unavailable metadata without throwing or inventing coordinates.
- Preserve logical boundaries when available; deduplicate repeated hosts by identity, not globally by display name.
- Keep development metadata and initialization out of production deliberately.
- Define initialization ownership and cleanup. Core init creates independent instances; built-in adapter init helpers use module-level singletons and reset with `disposePointGrab()`.
- Verify native inputs/copy and open-shadow behavior where applicable.
- Test real capture and copy behavior, not only mocked resolver results.

See [architecture](architecture.md#adapter-pattern), [plugin hooks](plugins.md#hook-reference), and the [Solid metadata boundaries](solid-support.md#metadata-boundaries) for the distinction between source instrumentation and full framework ancestry.
