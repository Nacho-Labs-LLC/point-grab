# @point-grab/angular

Angular adapter for point-grab.

## Install

```bash
npm install @point-grab/core @point-grab/angular
```

## Usage

```ts
import { isDevMode } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { initPointGrabAngular } from '@point-grab/angular';
import { appConfig } from './app/app.config';
import { App } from './app/app';

if (isDevMode()) initPointGrabAngular();
bootstrapApplication(App, appConfig).catch((err) => console.error(err));
```

### Screenshot renderer warning

**Add screenshot** lazy-loads `html2canvas`. If Angular CLI warns about this CommonJS dependency, you may allow it in the existing build options. This is a partial `angular.json` excerpt, not a complete configuration:

```json
{ "build": { "options": { "allowedCommonJsDependencies": ["html2canvas"] } } }
```

## What it adds

- resolves component ancestry via `window.ng` debug APIs
- source hints require your supplied `__POINT_GRAB_SOURCE_MAP__`, keyed by component name; debug APIs alone do not supply exact template positions
- strips Angular-specific classes and attributes from captured HTML

Direct init in the browser does not register an injection provider. To inject `POINT_GRAB_API`, use `providePointGrab()` in bootstrap providers instead. For example, in your existing bootstrap configuration (partial excerpt):

```ts
import { providePointGrab } from '@point-grab/angular';

const providers = isDevMode() ? [providePointGrab()] : [];
// Merge providers into your bootstrapApplication options/appConfig.
```

Use one initialization owner. `initPointGrabAngular()` returns the existing adapter singleton on repeat calls; use `disposePointGrab()` from this package on teardown to reset it. Its default guard checks `ngDevMode` when present; `devOnly: false` bypasses it. Keep initialization in development rather than relying on missing runtime flags.

Try Ctrl+B → pick → Accept/Skip → End Capture & Copy. Clicking alone opens the editor, not a copy. Clipboard failure retains reviewed notes for retry. Current checkout behavior may be newer than published packages. [Capture and transport guide](https://point-grab.com/docs/features#comment-mode).

Docs: https://point-grab.com/docs/install#angular
