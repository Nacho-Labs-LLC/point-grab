# @point-grab/vue

Vue adapter for point-grab.

## Install

```bash
npm install @point-grab/core @point-grab/vue
```

## Usage

```ts
import { createApp } from 'vue';
import App from './App.vue';
import { PointGrabPlugin } from '@point-grab/vue';

const app = createApp(App);
app.use(PointGrabPlugin);
app.mount('#app');
```

## What it adds

- resolves Vue component ancestry via instance metadata
- reads SFC source paths from `type.__file` when available; line/column are not supplied by that runtime field
- strips scoped style hashes from captured HTML

Install once in a browser development entry point. The plugin provides the API as `'$point-grab'` and disposes on `app.unmount()`. In a component's setup (partial excerpt):

```ts
import { inject } from 'vue';
import type { PointGrabAPI } from '@point-grab/core';

const api = inject<PointGrabAPI>('$point-grab');
api?.setThemeMode('system');
```

Manual integrations can use `initPointGrabVue()` / `disposePointGrab()` instead. They own one adapter singleton; repeat init does not apply new options. The adapter's production check uses `process.env.NODE_ENV` when available plus core's `__POINT_GRAB_DEV__`; keep your own development-only initialization guard.

Try Ctrl+B → pick → Accept/Skip → End Capture & Copy. Clicking alone opens the editor, not a copy. Clipboard failure retains reviewed notes for retry. Current checkout behavior may be newer than published packages.

Docs: https://point-grab.com/docs/install#vue
