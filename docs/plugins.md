# Plugin development guide

Plugins extend an existing inspector with hooks, option/theme overrides and cleanup. This guide describes the **current checkout**, not guaranteed availability in older published packages. Start with [installation](../README.md#quick-start); exact signatures live in [types.ts](../packages/core/src/types.ts) and the [site API reference](https://point-grab.com/docs/api#plugins).

## Registration

Initialize once in a development-only browser entry point:

```typescript
import { init, type Plugin } from '@point-grab/core';

const logger: Plugin = {
  name: 'local-logger',
  setup(api) {
    const listener = () => console.log('Active:', api.isActive());
    window.addEventListener('focus', listener);
    return () => window.removeEventListener('focus', listener);
  },
  hooks: {
    onCopySuccess(text, context, prompt) {
      console.log('Copied:', context.selector, prompt, text);
    },
  },
};

const inspector = init({ mcpWebhook: false });
inspector.registerPlugin(logger);
// On integration teardown: inspector.dispose();
```

`registerPlugin` shallow-merges `options`, applies `theme`, then registers the plugin and calls `setup(api)`. Replacing a plugin with the same name runs its old cleanup first. `unregisterPlugin(name)` and `dispose()` also run cleanup. Unregister does not roll back already merged options or theme overrides. Keep one initialization owner; adapters expose their existing API rather than needing another core instance.

## Plugin interface

All fields except `name` are optional. `hooks` implements `PluginHooks`; `theme` is `Partial<Theme>`; `options` is `Partial<PointGrabOptions>`. `setup` returns a cleanup function or nothing. All these types are exported by `@point-grab/core`.

## Hook reference

Hooks differ by action. A default pick opens a comment editor, **not** the explicit Copy Element sequence.

| Hook | Current call path |
|---|---|
| `onActivate()` / `onDeactivate()` | Enter / leave picking |
| `onElementHover(element)` | Hovered target; keep synchronous work small |
| `onElementSelect(context)` | Explicit Copy Element context construction, not default comment picks |
| `onBeforeCopy(context)` | Explicit Copy Element before formatting/write |
| `transformCopyContent(text, context)` | Explicit Element or each comment item during snapshot formatting; return a string |
| `onCopySuccess(text, context, prompt?)` | Successful explicit Element/HTML, or successful Finish once per surviving annotation; `prompt` is that item's comment |
| `onCopyError(error)` | Explicit Copy Element clipboard failure, not every copy path |
| `onScreenGrab(context, snippet): Promise<void>` | Explicit screenshot Send; exactly one image transport required |

### Hook execution order

```text
Explicit Copy Element:
  build context -> onElementSelect -> onBeforeCopy
  -> format/transform -> clipboard write
  -> onCopySuccess or onCopyError

Comment capture:
  pick -> editor
  Accept/edit/delete -> transform each item -> combined clipboard snapshot
  successful End -> onCopySuccess(itemText, context, comment) per survivor
  failed End -> keep notes for retry, no onCopyError hook on this path

Copy HTML -> clipboard -> onCopySuccess (no transform)
Copy Styles / history re-copy -> clipboard (no copy hooks)
Screenshot Send -> await one onScreenGrab (no text-copy hooks)
```

Ordinary hooks and transforms execute in registration order. The registry catches synchronous hook/transform exceptions and warns; it does not await promises returned from ordinary void hooks. Handle async failures yourself. `setup` is not wrapped by that dispatcher. Image Send is separately awaited, and rejection retains the preview/comment.

For walkthroughs that need Accept/Skip/edit/delete/End events rather than delivery callbacks, use [`point-grab:capture-session`](../packages/core/README.md#capture-lifecycle-events). An `accepted` event is not proof that its asynchronous clipboard write succeeded.

## The setup function

Return cleanup for every listener, timer or DOM node your plugin owns, as in the registration example. Do not treat cleanup as a remote rollback: already-started clipboard or network I/O may still settle after disposal.

## Option overrides

`options` shallow-merges at registration. A later `setOptions` can override it; arrays replace rather than concatenate existing adapter filters/cleaners. Keep required adapter defaults when updating arrays.

## Theme overrides

Supply a `theme` object with only the colors you need, for example `theme: { overlayBorderColor: '#22c55e' }`. [Theme properties](https://point-grab.com/docs/api#types) list all 12 fields; no duplicate theme schema is maintained here.

## The transformCopyContent hook

Use it to format generated context, not to deliver it. The following is a **plugin excerpt** for the initialized `inspector` above:

```typescript
inspector.registerPlugin({
  name: 'selector-label',
  hooks: {
    transformCopyContent(text, context) {
      return `Selected: ${context.selector}\n${text}`;
    },
  },
});
```

Transforms chain across plugins. Generated output is budgeted after transforms; full user instructions remain outside that budget. Do not promise an unbounded JSON/raw-output mode through this hook. Copy HTML bypasses compact formatting and transforms.

## Reference implementation: built-in MCP webhook plugin

The default `mcpWebhook: true` registers `mcp-webhook` at initialization. Text `onCopySuccess` posts to fixed `http://localhost:3456/inspect` and ignores HTTP/network failure. It does not send `framework`, `sessionId` or `computedStyles`. Successful clipboard completion is not remote acknowledgement. See [MCP setup and troubleshooting](mcp.md) and [the actual plugin](../packages/core/src/plugins/mcp-webhook-plugin.ts), rather than a second copied implementation.

To stop an already registered built-in plugin, use `inspector.unregisterPlugin('mcp-webhook')`. `setOptions({ mcpWebhook: false })` does not unregister it at runtime; the option is read at initialization.

## Example: building a screenshot plugin

Use the built-in **Add screenshot** flow for selection, privacy review, Retake and Send. An image transport receives `context.screenGrab` and a text summary. For another destination, initialize with `mcpWebhook: false` and register **exactly one** `onScreenGrab` plugin. Resolve only after the destination acknowledges persistence; reject on failure. See the [transport contract](screen-grab.md#transport-and-local-access-policy) for the payload and acknowledgement checks.

Do not attach a second screenshot side effect to `onCopySuccess`: Finish calls it per survivor, it is not awaited, and it bypasses the built-in screenshot review. Images are not copied to the clipboard.

## Example: analytics plugin

For local analysis, the registration example logs actual successful copy callbacks. For target-selection walkthroughs use capture-session events instead; `onElementSelect` is not a universal pick counter. Do not send page content to a remote service without an explicit data-handling decision.

## Guidelines

Keep hover hooks fast, handle async failures, clean up on teardown and distinguish copy, transport acknowledgement and agent retrieval. The plugin API does not make these three outcomes equivalent.
