# @point-grab/react

React adapter for point-grab.

## Install

```bash
npm install @point-grab/core @point-grab/react
```

## Usage

```tsx
import { usePointGrab } from '@point-grab/react';

export function App() {
  usePointGrab();
  return <main>...</main>;
}
```

## What it adds

- resolves component names from the React fiber tree
- reads React 18 `_debugSource` or React 19 debug stacks; dev-server positions need source maps, and missing/unmapped coordinates stay null
- strips React-specific attributes from captured HTML

Mount the hook once in a root browser component, in a development-only integration. It returns `PointGrabAPI | null`: null on first render, then the API after mount. It disposes on unmount. Options are captured at mount, not reactively applied; use `api?.setOptions(...)` for later updates.

Manual initialization uses `initPointGrabReact()` and `disposePointGrab()` from this package. The adapter is a module-level singleton, not one instance per hook. Its production check uses `process.env.NODE_ENV` when available plus core's `__POINT_GRAB_DEV__` flag; absent flags do not guarantee exclusion.

Try Ctrl+B → pick → Accept/Skip → End Capture & Copy. Clicking alone opens the editor, not a copy. Clipboard failure retains reviewed notes for retry. Current checkout behavior may be newer than published packages. Source hints can describe creation sites rather than the selected template element.

Docs: https://point-grab.com/docs/install#react
