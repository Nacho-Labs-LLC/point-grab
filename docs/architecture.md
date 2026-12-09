# Architecture

Point Grab has three boundaries: browser capture, optional framework metadata, and optional agent transport. This document describes the current checkout. For setup use the [quick start](../README.md#quick-start); for exact public signatures use [types.ts](../packages/core/src/types.ts).

## System overview

```text
Browser app
  optional framework adapter -> core picker/context/comment session
                               | clipboard text
                               | optional plugin transport
                               v
                        HTTP /inspect or /grab
                               |
                        MCP server history file
                               |
                        stdio tools/resources -> AI client
```

Clipboard success, HTTP acknowledgement and retrieval by an AI client are separate outcomes. Text forwarding is best-effort; screenshot Send waits for an image-capable acknowledgement. Neither path provides exactly-once delivery.

## Core engine

Core is DOM code without a UI-framework dependency. `init()` creates an independent instance, not a global singleton. Its default `devOnly` checks `globalThis.__POINT_GRAB_DEV__`; absent means enabled. Keep initialization behind your application's development-only guard. Framework adapters add their own checks.

### Module breakdown

| Concern | Current source |
|---|---|
| Instance/options and capture orchestration | [`grab.ts`](../packages/core/src/grab.ts) |
| Public exports/types | [`index.ts`](../packages/core/src/index.ts), [`types.ts`](../packages/core/src/types.ts) |
| Picker and hit testing | [`picker/element-picker.ts`](../packages/core/src/picker/element-picker.ts) |
| Visible DOM/animation Freeze | [`overlay/freeze-overlay.ts`](../packages/core/src/overlay/freeze-overlay.ts) |
| Context construction | [`clipboard/copy.ts`](../packages/core/src/clipboard/copy.ts) |
| Compact batch formatting and budgets | [`clipboard/format-copy.ts`](../packages/core/src/clipboard/format-copy.ts), [`clipboard/context-budget.ts`](../packages/core/src/clipboard/context-budget.ts) |
| Comment editor and markers | [`toolbar/comment-popover.ts`](../packages/core/src/toolbar/comment-popover.ts), [`overlay/capture-markers.ts`](../packages/core/src/overlay/capture-markers.ts) |
| Explicit copy operations | [`toolbar/copy-actions.ts`](../packages/core/src/toolbar/copy-actions.ts) |
| Screenshot UI and renderer | [`screen-grab.ts`](../packages/core/src/screen-grab.ts), [`page-capture.ts`](../packages/core/src/page-capture.ts) |
| Optional transport | [`plugins/mcp-webhook-plugin.ts`](../packages/core/src/plugins/mcp-webhook-plugin.ts) |

## How the picker works

Hold activation starts on keydown (after optional `keyHoldDuration`); toggle mode toggles on keyup. The picker resolves the hovered DOM target, skips tool UI, obtains available component/source hints, and renders an overlay. A custom `setElementFromPoint` can replace hit testing, as the Web Components adapter does for open shadow roots.

A default pick builds context and opens the comment editor. Accept adds a note, Skip discards the draft, markers edit/delete notes, and End finalizes. Comment capture persists after hold-key release. Incremental updates share a serialized clipboard lane; successful End emits copy-success hooks per survivor, then clears the accepted session. Failed copying retains reviewed notes for retry. An untouched empty End performs no clipboard write.

Explicit Copy Element instead runs the selection/before-copy hooks, formatting/transforms and clipboard write, then adds a local history row on success. HTML/Styles/history use distinct paths. [Plugin hook coverage](plugins.md#hook-reference) is action-specific, not a universal click lifecycle.

### Freeze mode

Freeze preserves supported visible DOM and pauses CSS/Web Animations; it does not stop application timers/state, network activity or canvas/video. Escape inside the editor discards the draft but retains Freeze. Outside-editor Escape suspends capture and releases Freeze. See [full Freeze boundaries](screen-grab.md#freeze-lifecycle-separate-from-rasterization), including shadow roots, hover preservation and screenshot transitions.

## Adapter pattern

Adapters install a component resolver, source resolver and framework cleaners onto core. `ComponentResolver` may attach explicit source metadata per stack frame; explicit null means unknown, whereas omitted source permits a host lookup. This prevents a component frame from silently inheriting an unrelated host location.

### How each adapter works

| Adapter | Metadata source and boundary |
|---|---|
| Angular | `window.ng` names/ancestry; source requires a supplied `__POINT_GRAB_SOURCE_MAP__` keyed by component name, not exact template positions |
| React | Fiber components; React 18 `_debugSource` or React 19 debug stacks and asynchronous dev source maps; unmapped coordinates stay null |
| Vue | Instance ancestry and SFC `type.__file`; no runtime line/column guarantee |
| Svelte | Available `__svelte_meta` / `__svelte_component`; source from `__svelte_meta.loc` |
| Solid | Serve-only JSX transform before Solid compilation; lexical names and annotated DOM ancestry, not a complete logical owner graph |
| Web Components | Registered custom elements across open shadow boundaries; source only from supplied `Constructor.__source` or `__POINT_GRAB_WC_SOURCE_MAP__` |

Missing metadata remains null. Manually supplied maps are not automatically stripped by production builds. [Installation prerequisites](https://point-grab.com/docs/install#build-plugins) and [Solid boundaries](solid-support.md#metadata-boundaries) cover integration details.

### Adapter registration pattern

Adapter `initPointGrab*()` functions keep one module-level instance and return it on repeated calls; later init options do not reconfigure it. `disposePointGrab()` disposes and resets that singleton. Calling its returned API's `dispose()` alone does not reset the adapter's module-level reference. Core `init()` is different: each call creates a new instance.

Use one root React hook, Vue plugin or Svelte action rather than mounting multiple owners of the same singleton. [Custom adapters](adapters.md) shows the resolver contract without asserting an unverified third-party debug surface.

## State management

[`store.ts`](../packages/core/src/store.ts) uses a Proxy to notify subscribers when top-level state properties change. Nested values are updated by replacing their top-level container. The accepted annotations, live element references and write barriers also have per-instance state in `grab.ts`; they are not all fields of the reactive store.

Browser history retains up to 50 successful explicit Element texts and acknowledged screenshot text summaries. It is separate from accepted annotations and the server's persistent history. Clear History removes local rows and last target, not accepted notes or server records.

## Plugin lifecycle

Registration applies options/theme and setup; unregister/replacement/dispose run cleanup. Synchronous dispatched hook/transform errors are warned and isolated; ordinary void hooks are not awaited. `onScreenGrab` is separately awaited. See [plugin guide](plugins.md) for the action-by-action sequence and limits.

### Built-in MCP webhook plugin

`mcpWebhook` is read when core initializes. Runtime `setOptions({ mcpWebhook: false })` does not remove an existing plugin; unregister `mcp-webhook` explicitly. Its fixed endpoint is `http://localhost:3456/inspect`. Server host/port environment variables do not reconfigure the browser.

## Build pipeline

The repository uses pnpm workspaces and Turborepo; browser package bundles use tsup. Site production builds also rebuild the canonical Vanilla demo through [`prepare-site-demo.mjs`](../scripts/prepare-site-demo.mjs), disabling localhost probes and automatic delivery for the marketing embed.

### Core package build outputs

| Format | Output | Use |
|---|---|---|
| ESM | `dist/index.js` | Bundler imports |
| CJS | `dist/index.cjs` | CommonJS consumers |
| IIFE | `dist/index.global.js` | `PointGrab` global; explicit init required |
| Types | `dist/index.d.ts`, `dist/index.d.cts` | TypeScript declarations |

### Dependency graph

Browser adapters peer-depend on `@point-grab/core` and their framework where applicable. `@point-grab/mcp-server` is standalone Node code using `@modelcontextprotocol/sdk`; it receives browser payloads via HTTP, not by importing a browser instance.

## Source location strategies

Use the adapter table above. Source hints may identify declarations/creation sites rather than the selected DOM element's exact source. Do not fabricate unavailable coordinates or equate a DOM ancestry stack with a complete framework owner graph.

## Browser -> webhook -> MCP pipeline

Successful Finish sends one text item per surviving annotation; explicit Element/HTML also forward. Incremental Accept/edit/delete, Styles and history re-copy do not. The built-in text payload includes raw HTML/ancestry and formatted snippet but not `framework`/`sessionId`. Nonempty HTML is required; componentName may be null.

The server binds loopback by default, validates capture Origins and payload limits, stores up to 50 rows by default, and exposes tools/resources over stdio. Writes are queued **within one store instance** and use direct `writeFile`, not atomic rename or cross-process locking. History reads are cached; do not run competing writers against one history file or assume external file edits are immediately visible. See [MCP setup, tools, access policy and troubleshooting](mcp.md).

Image Send uses a separate payload/acknowledgement and may time out after persistence; retry can duplicate the image. [Screen Grab](screen-grab.md) defines rendering, privacy and transport limits. Architecture prose is not product acceptance or a release report.
