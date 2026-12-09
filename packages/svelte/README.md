# @point-grab/svelte

Svelte adapter for point-grab.

## Install

```bash
npm install @point-grab/core @point-grab/svelte
```

## Usage

```svelte
<script>
  import { pointGrab } from '@point-grab/svelte';
</script>

<div use:pointGrab>...</div>
```

## What it adds

- resolves Svelte component metadata when available
- reads source locations from compiler metadata in dev builds
- keeps captured HTML cleaner by removing Svelte-specific noise

Attach the action once at the root of your browser development app. Its node does not scope the inspector to that subtree. Destruction disposes the shared adapter singleton; there is no action update handler to apply changing options. For later updates, get the API with `getPointGrabApi()` and call `setOptions()`.

Manual initialization uses `initPointGrabSvelte()` / `disposePointGrab()` from this package. The production check uses `process.env.NODE_ENV` when available plus core's `__POINT_GRAB_DEV__`; absent flags do not guarantee exclusion. Metadata depends on what the compiler exposes (`__svelte_meta.loc` for source); missing fields remain null.

Try Ctrl+B → pick → Accept/Skip → End Capture & Copy. Clicking alone opens the editor, not a copy. Clipboard failure retains reviewed notes for retry. Current checkout behavior may be newer than published packages.

Docs: https://point-grab.com/docs/install#svelte
