# @point-grab/mcp-server

MCP stdio + webhook server for point-grab captures.

This guide describes the current checkout; npm/npx runs published packages, not this source automatically. Use a compatible browser/server build for screenshot Send. This repository requires Node.js 22.23.4 or newer.

This package receives captures from `@point-grab/core`, stores capture history locally, and exposes that history to AI coding agents over the Model Context Protocol.

## Install

```bash
npm install @point-grab/mcp-server
```

For client-managed startup, use one configuration below. You do not need both a standalone npx process and a client-started receiver. To run a standalone stdio process for diagnostics:

```bash
npx @point-grab/mcp-server
```

## What it does

- starts an MCP stdio server
- starts a local webhook listener on `http://localhost:3456/inspect`
- stores capture history in `~/.point-grab/history.json`
- exposes recent captures, search, and capture resources to MCP clients

## Claude Code

```bash
claude mcp add point-grab -- npx @point-grab/mcp-server
```

## Cursor / MCP JSON config

```json
{
  "mcpServers": {
    "point-grab": {
      "command": "npx",
      "args": ["@point-grab/mcp-server"]
    }
  }
}
```

## Environment

Optional environment variables:

- `POINT_GRAB_HOST`: bind address (default `127.0.0.1`, keep loopback)
- `POINT_GRAB_PORT`: webhook port (default `3456`), not the browser destination
- `POINT_GRAB_HISTORY_PATH`: history file path (default `~/.point-grab/history.json`)
- `POINT_GRAB_ALLOWED_ORIGINS`: comma-separated additional exact trusted Origins

The browser plugin stays fixed at localhost:3456. Changing the server port needs a custom browser transport too. Origin filtering is not authentication; do not expose this listener to untrusted networks. Browser local-network/CORS restrictions may still apply.

## Browser-side pairing

`@point-grab/core` sends captures to this server automatically when `mcpWebhook` is enabled.

```ts
import { init } from '@point-grab/core';

const inspector = init({ mcpWebhook: true });
// On integration teardown: inspector.dispose();
```

## Docs

Verify receipt: Ctrl+B → pick → Accept → End Capture & Copy, then ask the client to call `point_grab_recent`. Clipboard success does not prove persistence: text forwarding is best-effort. Nonempty HTML is required; unresolved component/source metadata is accepted as null. Screenshot Send separately awaits image acknowledgement; a timeout after persistence can duplicate an image on retry.

Server history defaults to 50 entries. Writes are queued per store instance, not atomic or cross-process locked; avoid competing writers on one file. A port conflict leaves tools reading old history without receiving new captures. Inspect client logs, the browser viewer's localhost destination, trusted Origin and permissions when rows are missing.

- Site: https://point-grab.com
- MCP docs: https://point-grab.com/docs/mcp
- Repo: https://github.com/Nacho-Labs-LLC/point-grab
