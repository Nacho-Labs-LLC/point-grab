# @point-grab/core

Platform-agnostic web element inspector for AI coding agents.

Point at any element in a running app, capture cleaned HTML plus source context, copy it to the clipboard, and optionally forward it to an MCP agent workflow.

## Install

```bash
npm install @point-grab/core
```

## Quick start

```ts
import { init } from '@point-grab/core';

const pointGrab = init();
// On integration teardown: pointGrab.dispose();
```

Default flow:
- hold `Ctrl+B`
- hover an element
- click to capture it
- write a comment and **Accept**, or **Skip** this target
- continue selecting targets without holding the shortcut
- choose **End Capture & Copy** to finish with one combined prompt

Initialize once in a browser development entry point, not during SSR. Core `init()` creates a new independent instance on every call. `devOnly: true` checks `globalThis.__POINT_GRAB_DEV__`; an absent flag enables it. Core does not inspect NODE_ENV or ngDevMode. Keep your own app's development guard. This guide describes the current checkout; npm/CDN and saved demos may use older published behavior. Use HTTPS or localhost and allow clipboard permission.

The toolbar's selection button also starts a persistent capture session. Accepted
comments update the aggregate clipboard immediately; numbered markers let you edit
or delete a comment. There is no fixed item limit. If copying fails, the reviewed
items stay available so you can retry finishing. **End Capture** also closes an
empty session. **Actions → Copy Element / Copy HTML / Copy Styles** remain available
for copying without a comment. Freeze and screenshot capture remain separate actions.

Incremental review updates are clipboard-only. Successful Finish calls
`onCopySuccess` once per surviving annotation, so MCP integrations do not receive
incremental records as notes are accepted or edited (delivery itself is not exactly-once). Disabling, dismissing, or
starting a screenshot suspends marker editing; reactivate capture to resume.

Copied context is terse plain text for an LLM: numbered instruction first, then
`target:`, available `source:`, `via:` lineage, and an HTML excerpt. Empty fields
and redundant descriptions are omitted. Batches share repeated file paths and
ancestry through `file $fN = …` and `chain $cN = …` definitions when this saves space.

Defaults: `maxContextChars: 12000` generated UTF-16 characters per copy/batch,
`maxComponentFrames: 3`, and `maxHtmlPreviewChars: 800`, also subject to
`maxContextLines`. Instructions are preserved in full and excluded from that
budget. Definitions, separators and omission markers count against it, including
after plugin transformations. Finite budgets below 256 normalize to 256; very
large batches reserve enough numbered-item/omission scaffolding to keep every
instruction identifiable even if that minimum exceeds the requested budget.
`[context omitted]`, `[HTML omitted]`, and frame counts make omissions explicit.

Explicit **Copy HTML** and raw MCP HTML/ancestry remain complete. Locations depend
on framework metadata: `source:` is the best available source hint, not a promise
of an exact template-element position. Unknown locations are omitted, not invented.

### Capture lifecycle events

Listen on `window` for `point-grab:capture-session` to integrate a walkthrough or
preview. Its `CustomEvent<CaptureSessionEventDetail>` detail contains `action`
(`accepted`, `skipped`, `updated`, or `ended`), `annotationCount`, the complete
`annotations` snapshot, and the selected `target` context for item actions.
Replace preview state from the snapshot rather than appending per-copy callbacks:
edits and deletes rewrite the aggregate. `ended` fires after successful finishing
and after selection has stopped; clipboard failure never emits `ended`.

## Global script usage

```html
<script src="https://unpkg.com/@point-grab/core/global"></script>
<script>
  PointGrab.init();
</script>
```

## Basic configuration

```ts
import { init } from '@point-grab/core';

const pointGrab = init({
  activationMode: 'toggle',
  themeMode: 'system',
  maxContextLines: 40,
  mcpWebhook: true,
});
```

## Screen Grab

Choose **Actions → Add screenshot** and drag directly on the current live webpage. Release to render that region, inspect the mandatory preview/privacy warnings, add a comment, and explicitly **Send image + comment**. This is DOM rasterization, not OS/compositor pixels; no upload, clipboard intake or sharing session is required. Editable fields are redacted in the clone, not the live page. Open shadow content and exportable 2D canvas are supported with limits; filters/blending carry approximation warnings. Intersecting media/iframes, cross-origin images and non-exportable canvases reject visibly. Nothing is sent before **Send**; image clipboard copying is not implemented. Send awaits an image-capable transport acknowledgement; failure retains the preview/comment. A 15-second timeout may occur after persistence, so retry can create another stored image. See [screenshot flow](../../docs/screen-grab.md) for rendering boundaries, transport and limits.

Screenshot entry suspends comment capture and retains accepted notes. Cancel or successful Send releases the screenshot's freeze; it does not automatically restore the previous active/frozen comment state. Explicitly resume selection to edit retained notes and finish. Freeze pauses only the motion Point Grab owns, not application timers/state; editor Escape discards that draft without ending or unfreezing.

### Local history versus delivery

Browser history keeps at most 50 successful explicit **Copy Element** entries and acknowledged screenshot **text summaries**, newest first. Re-copy uses saved text; screenshot rows contain metadata, not PNG/base64. Comment batches, HTML and Styles add no history row. Clear History resets last-target/history, not accepted annotations or remote records.

Text forwarding is best-effort: a successful clipboard write/Finish is not remote acknowledgement, and HTTP/network/partial delivery failures do not undo that copy. It has no automatic remote retry. Image Send instead waits for acknowledgement and an image ID; server image storage is separate from browser text history.

## What gets captured

A capture can include:
- cleaned element HTML
- selector and CSS classes
- component name
- source file path and line number
- ancestor component stack
- framework metadata when an adapter provides it

## Related packages

Framework adapters build on top of `@point-grab/core`:
- `@point-grab/react`
- `@point-grab/angular`
- `@point-grab/vue`
- `@point-grab/svelte`
- `@point-grab/solid`
- `@point-grab/web-components`

## MCP integration

By default, core can POST captures to a local MCP webhook on `http://localhost:3456/inspect`.
Use `@point-grab/mcp-server` to receive and expose those captures to coding agents.

## Docs

- Site: https://point-grab.com
- MCP docs: https://point-grab.com/docs/mcp
- Repo: https://github.com/Nacho-Labs-LLC/point-grab
