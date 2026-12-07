# @point-grab/web-components

Web Components adapter for point-grab.

## Install

```bash
npm install @point-grab/core @point-grab/web-components
```

## Usage

```ts
import { initPointGrabWebComponents } from '@point-grab/web-components';

const inspector = initPointGrabWebComponents();
// On integration teardown: disposePointGrab() from this package.
```

## What it adds

- traverses open Shadow DOM for inspection; closed roots remain inaccessible
- maps custom element tags back to constructors when possible
- helps capture custom element structure more cleanly

Initialize once in a browser development entry point; use `disposePointGrab()` from this package to dispose and reset its singleton. Repeat init returns the existing API without applying new options. The guard checks `globalThis.__POINT_GRAB_DEV__` (absent means enabled), not NODE_ENV; keep your own development-only initialization guard.

Source paths/coordinates require supplied `Constructor.__source` or `__POINT_GRAB_WC_SOURCE_MAP__`; registering a custom element does not itself reveal its source. A serialization utility is exported, but ordinary core HTML context uses the selected element's `outerHTML`, not a guaranteed serialization of every shadow subtree.

Try Ctrl+B → pick → Accept/Skip → End Capture & Copy. Clicking alone opens the editor, not a copy. Clipboard failure retains reviewed notes for retry. Current checkout behavior may be newer than published packages.

Docs: https://point-grab.com/docs/install#web-components
