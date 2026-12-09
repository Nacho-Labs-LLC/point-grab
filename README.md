# point-grab

**Inspect a web element, add an instruction, and copy context for your coding agent.**

[![npm version](https://img.shields.io/npm/v/%40point-grab%2Fcore)](https://www.npmjs.com/package/@point-grab/core)
[![license](https://img.shields.io/npm/l/%40point-grab%2Fcore)](./LICENSE)

Point Grab runs in your browser. Core captures HTML, a selector and classes; optional adapters add the component and source metadata they can resolve. Clipboard use needs no AI backend. The optional [MCP server](docs/mcp.md) receives captures for agent retrieval.

This checkout documents current working behavior, including comment-first capture and acknowledged image Send. Saved StackBlitz projects use published **0.2.0** packages, which may not include these working-tree changes. See [demo delivery boundaries](examples/README.md#stackblitz-delivery-status-and-constraints). This is not a release announcement.

## Quick start

In an existing browser app with a bundler:

```bash
npm install @point-grab/core
```

```typescript
// main.ts: initialize once in the browser, not during server rendering.
import { init } from '@point-grab/core';

const inspector = init({ mcpWebhook: false });
// Call inspector.dispose() when this integration is torn down.
```

1. Hold **Ctrl+B** (Control on macOS too), hover a target, then click. A comment editor opens; clicking alone does not copy.
2. Enter an instruction and **Accept**, or **Skip** the draft. Capture continues after key release. Select more targets; use numbered markers to edit or delete accepted notes.
3. **End Capture & Copy** finishes the combined prompt. If clipboard access fails, keep the page open and retry End; reviewed notes remain available. Use HTTPS or localhost and allow clipboard access.

For a copy without comments, use **Actions → Copy Element**, **Copy HTML**, or **Copy Styles**. Outside the editor, Escape suspends selection and releases Freeze without deleting accepted notes. Resume selection to finish them. Inside the editor, Escape discards only the draft.

### Script tag (simplest)

Use this alternative on a development page without a bundler:

```html
<script src="https://unpkg.com/@point-grab/core/global"></script>
<script>
  const inspector = PointGrab.init({ mcpWebhook: false });
</script>
```

The IIFE exposes `PointGrab`; it does not auto-initialize. CDN/npm commands fetch published packages, not this checkout. Keep inspection out of production initialization: core's `devOnly` guard checks `globalThis.__POINT_GRAB_DEV__` and treats an absent flag as development. It does not infer production from your bundler.

## Framework guides

Use **one** adapter instead of separately initializing core. Each package guide includes installation, lifecycle and metadata limits:

| Framework | Start here | Integration |
|---|---|---|
| Vanilla JS | [Core guide](packages/core/README.md) | `init()`; dispose your instance |
| Angular | [Angular guide](packages/angular/README.md) | bootstrap init or `providePointGrab()` for DI |
| React | [React guide](packages/react/README.md) | one root `usePointGrab()` hook |
| Vue | [Vue guide](packages/vue/README.md) | `app.use(PointGrabPlugin)` |
| Svelte | [Svelte guide](packages/svelte/README.md) | one root `use:pointGrab` action |
| Solid | [Solid setup](docs/solid-support.md) | Vite pre-transform plus runtime init |
| Web Components | [Web Components guide](packages/web-components/README.md) | runtime init and open-shadow picking |

The seven runnable apps in [examples/](examples/README.md) are the canonical demo sources. For task-first setup on the site, choose a framework in [Installation](https://point-grab.com/docs/install).

## What gets captured

Copied text puts your instruction first, then the target, available source hint, nearest component lineage and an HTML excerpt. Unknown metadata is omitted, not invented. Example **format**, not output from a particular app:

```text
#1 Make this label easier to scan.
target: h3.user-name
source: src/UserCard.tsx:18
via: UserCard
<h3 class="user-name">Jane Doe</h3>
```

The source hint may be a component declaration or creation site, not the exact selected template element. Raw context and explicit Copy HTML are not the same as the budgeted text preview. See [core capture and formatting](packages/core/README.md#quick-start).

## MCP integration

Enable `mcpWebhook: true` (the default) only when you want the built-in transport. It posts to fixed `http://localhost:3456/inspect`; changing the server port does not change the browser destination. Text forwarding is best-effort after successful Finish or explicit Element/HTML copy; clipboard success does not prove persistence. Unresolved component names are accepted by the current server.

[Connect one MCP client, verify received captures, and troubleshoot](docs/mcp.md). Images use a separate awaited acknowledgement, not the text-copy contract.

## Configuration

Pass options at initialization or update them with `inspector.setOptions(...)`. [Site configuration](https://point-grab.com/docs/install#configuration) lists defaults; [current public types](packages/core/src/types.ts) are the exact checkout reference. Arrays passed to `setOptions` replace existing filters/cleaners, so retain adapter defaults if changing them later.

## Keyboard shortcuts

`activationKey` defaults to `Ctrl+B`, with exact modifier matching. Hold mode activates on keydown; toggle mode toggles on keyup. Comment capture persists after hold-key release. `keyHoldDuration` applies only to hold mode. Native Ctrl/Cmd+C remains normal copy with the default shortcut; editable targets do not activate by default.

`freezeKey` defaults to `F`. Freeze preserves visible DOM/animation state within its supported boundaries, not JavaScript timers or application state. [Freeze and screenshot boundaries](docs/screen-grab.md#freeze-lifecycle-separate-from-rasterization) explain transient UI, recovery and privacy limits.

## Plugin system

[Write a plugin](docs/plugins.md) for copy transformations, setup/cleanup or an acknowledged image transport. Do not use copy hooks as proof that an agent received a capture.

## Theming

Use `inspector.setThemeMode('light')`, `'dark'` (default), or `'system'`. Plugins can override [theme properties](https://point-grab.com/docs/api#types).

## API reference

- [API methods, types, hooks and adapter examples](https://point-grab.com/docs/api)
- [Exact current exports](packages/core/src/index.ts) and [types](packages/core/src/types.ts)
- [Custom adapters](docs/adapters.md) and [architecture](docs/architecture.md)
- [Add screenshot: rendering, redaction and transport](docs/screen-grab.md)

## Packages

Browser packages live under `packages/{core,angular,react,vue,svelte,solid,web-components}`. [@point-grab/mcp-server](packages/mcp-server/README.md) is a separate Node stdio server and HTTP receiver, not a browser dependency.

## Contributing

Use Node **22.23.4 or newer** and pnpm **9.15.0** from the repository root:

```bash
git clone https://github.com/Nacho-Labs-LLC/point-grab.git
cd point-grab
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm lint
```

See [local example development](examples/README.md#local-development-and-verification) for a single app. A docs build or local demo pass is not full library, hosted StackBlitz, or release acceptance.

## License

[MIT](LICENSE)
