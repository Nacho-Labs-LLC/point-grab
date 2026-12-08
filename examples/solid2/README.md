# Solid 2 consumer regression

This is a real Solid **2.0.4** consumer of the same storefront as `../solid` (which remains Solid 1). It uses released `@solidjs/web` and `@solidjs/vite-plugin`, not Solid 1's `solid-js/web` or `vite-plugin-solid`. The adapter still supports Solid 1; its source instrumentation does not depend on Solid internals.

`src/main.tsx` supplies Solid 2's native `onSettled` setup/cleanup hook. Solid 1 supplies `onMount`/`onCleanup`. ARIA pressed states use explicit string values valid in both JSX type systems. Vite deduplication resolves the shared storefront's bare Solid imports from this consumer while preserving browser/development export conditions. TypeScript likewise resolves the shared file against this consumer's Solid types. The instrumentation root intentionally points at the shared source, so `src/App.tsx` metadata refers to the actual `../solid/src/App.tsx`, not a generated copy.

From the repository root:

```sh
pnpm --filter './packages/**' --workspace-concurrency=1 run build
pnpm --filter point-grab-example-solid lint
pnpm --filter point-grab-example-solid2 lint
pnpm --filter point-grab-example-solid build
pnpm --filter point-grab-example-solid2 build
pnpm exec playwright test --config examples/solid/playwright.config.ts
pnpm exec node scripts/verify-framework-matrix.mjs solid solid2
```

The storefront config runs its unchanged assertions against both real consumers by default, on ports 5290/5291 with one worker. `POINT_GRAB_SOLID_VERSION=1` or `2` selects one. The ordinary full framework runner also includes both consumers by default, each on its own sequential strict-port server. It retains all source-grab, native clipboard, comment/history, Freeze, screenshot transport/recovery, and responsive assertions. No network model/service is needed; the framework harness owns a disposable local MCP server.

Production builds deliberately omit development instrumentation. This fixture is not a website/deployment or package release.
