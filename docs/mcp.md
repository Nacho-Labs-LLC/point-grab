# MCP server

Connect an MCP client to browser captures through `@point-grab/mcp-server`: the client launches a **stdio** server, and the browser sends HTTP payloads to its local receiver. Clipboard use does not need this server.

This guide describes the **current checkout**. npm/npx resolve published packages; saved demos use **0.2.0**, not automatically these working-tree changes. Pair compatible browser/server builds for image Send. Setup snippets below are client configuration, not a claim that a particular installed client was tested here.

## Setup

Prerequisites: Node.js **22.23.4 or newer** for this repository, an installed MCP-capable client, and Point Grab running in your browser app with `mcpWebhook: true` (default). Choose **one** client setup. It starts both stdio and the receiver; do not also start a competing standalone listener on port 3456.

### Claude Code

```bash
claude mcp add point-grab -- npx @point-grab/mcp-server
```

### Cursor

Add this JSON to `.cursor/mcp.json`:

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

### Windsurf

Use the same `mcpServers` entry in your client's MCP configuration. Check its current configuration location; no second server process is required just because another editor is open.

### Install

The npx configurations above do not require a separate global install. If you need a pinned local build instead, configure the client's command to run that build's `dist/index.js` with Node rather than assuming npx runs this checkout.

### Browser side

The built-in plugin posts to fixed **`http://localhost:3456/inspect`**. Localhost means the **browser viewer's machine**, not a hosted preview, container or remote development host. Server environment variables do not change this URL.

To opt out at initialization:

```typescript
import { init } from '@point-grab/core';

const inspector = init({ mcpWebhook: false });
// On integration teardown: inspector.dispose();
```

For an already initialized core instance, `unregisterPlugin('mcp-webhook')` removes the transport. Merely setting `mcpWebhook: false` later with `setOptions` does not unregister it. Another endpoint requires a custom plugin; see [plugin guide](plugins.md#reference-implementation-built-in-mcp-webhook-plugin).

## Typical workflow

1. Start your app in development mode and enable the MCP server in your client.
2. Hold Ctrl+B in the browser, hover a target and click. Enter an instruction and Accept; Skip discards only the draft. Continue selecting targets without holding the shortcut.
3. End Capture & Copy. If clipboard access fails, allow it on HTTPS or localhost and retry End; reviewed notes remain available.
4. Ask the agent to call `point_grab_recent`. Inspect the returned row to verify receipt. A clipboard success toast is **not** proof of server persistence or client retrieval.

Pick and incremental Accept/edit/delete do not forward text. Successful Finish forwards one item per surviving note; explicit Copy Element/HTML also forward, not Styles or history re-copy. Text delivery is best-effort: HTTP/network failure does not undo a successful copy, and there is no automatic remote retry.

Images are separate: Actions → Add screenshot → drag → review/Retake → optional comment → Send image + comment. Send waits for an image-capable acknowledgement; failure retains preview/comment. A timeout can follow persistence, so check history before retrying to avoid duplicates. No image clipboard or exactly-once delivery is promised.

## Available tools

Call these through your MCP client, not as HTTP endpoints:

| Tool | Arguments | Result |
|---|---|---|
| `point_grab_search` | optional `query`, `componentName`, `filePath`, `framework`, `limit` (default 10) | `{ total, results }`, newest first; total counts returned rows after limit |
| `point_grab_recent` | optional `limit` (default 5) | same shape as search |
| `point_grab_get` | required string `id` | one formatted entry; missing ID is a tool error |
| `point_grab_stats` | none | totals, distinct components/files, history capacity, framework breakdown, recent activity |
| `point_grab_frameworks` | none | `{ totalGrabs, frameworks }`; absent framework counts as `unknown` |

### `point_grab_search`

Query matches HTML, screenshot comment, component name, file path, selector, framework and sender-defined session ID, case-insensitively. It does not search all arbitrary text fields or the saved snippet. Component/file filters are case-insensitive partial matches; framework is a case-insensitive exact match. `sessionId` is not a separate search argument. The built-in text sender omits framework and session ID, so these filters need custom sender metadata.

### `point_grab_recent`

For example, ask your client to invoke `point_grab_recent` with arguments `{"limit": 3}`. The JSON payload is encoded in MCP `content[0].text`, with resource links also in `content`. It is not a bare HTTP JSON response.

### `point_grab_get`

Use an actual returned ID. Text contains the formatted entry, with ISO timestamp and nullable source fields. For screenshots, base64 is omitted from text metadata and an additional `image/png` image content block carries the stored PNG.

### `point_grab_stats`

Counts refer to retained server history, not lifetime usage or the separate browser history. The default retention is 50 entries.

### `point_grab_frameworks`

Framework is sender-supplied, not auto-detected by the server. The default text webhook leaves it null, which appears as `unknown` in breakdowns.

Clients can also browse `pointgrab://captures`, latest/by-ID capture resources and sender-defined session resources. Capture resource reads include an image/png blob for screenshots. Client image rendering and installed stdio packaging require their own end-to-end verification.

## Configuration

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `POINT_GRAB_HOST` | `127.0.0.1` | Bind address; keep loopback unless deliberately authorizing wider access |
| `POINT_GRAB_PORT` | `3456` | HTTP receiver port, not the browser destination |
| `POINT_GRAB_HISTORY_PATH` | `~/.point-grab/history.json` | Server's persistent JSON file |
| `POINT_GRAB_ALLOWED_ORIGINS` | empty | Additional exact trusted Origins, comma-separated |

### Example with custom configuration

A client configuration excerpt (merge into the server entry above):

```json
{
  "env": {
    "POINT_GRAB_HOST": "127.0.0.1",
    "POINT_GRAB_PORT": "3456",
    "POINT_GRAB_ALLOWED_ORIGINS": "https://your-trusted-preview.example"
  }
}
```

Replace the illustrative Origin with the exact trusted preview Origin, including its port if present. Changing server port alone breaks default browser pairing. For another destination, disable the built-in webhook and register a real text/image transport, not a fake acknowledgement.

## How the pipeline works

```text
Browser -> clipboard success -> best-effort text POST -> server persistence
                                                        |
AI client <-------------- stdio tools/resources ---------+

Screenshot Send -> awaited image POST acknowledgement -> local text summary
```

### Webhook endpoint

`POST /inspect` and legacy alias `POST /grab` accept JSON. **Only nonempty `html` is required for text**; missing component/source metadata normalizes to null. This valid request is illustrative, not a recorded capture:

```json
{
  "html": "<button class=\"save\">Save</button>",
  "componentName": null,
  "filePath": null,
  "line": null,
  "column": null,
  "componentStack": [],
  "selector": "button.save",
  "cssClasses": ["save"],
  "snippet": "target: button.save"
}
```

The built-in text webhook sends those fields, including raw HTML/ancestry plus formatted snippet. Custom senders can supply `framework`, `sessionId` and `computedStyles`; do not claim these are always sent by core.

| Status | Meaning |
|---|---|
| `200` | `{ "success": true, "id": "..." }`; image success additionally has `imageAccepted: true` |
| `400` | Missing nonempty HTML or invalid screenshot metadata/data |
| `403` | Capture Origin is disallowed |
| `413` | HTTP body exceeds 4 MiB |
| `500` | Other processing errors (including malformed JSON in the current implementation) |

`GET /health` reports `imageSupport: true`; it is not proof that a subsequent POST is permitted. Screenshot limits: PNG up to 2 MiB decoded, 8192 per dimension, 16,777,216 pixels and 10,000 UTF-16 comment units. The default image plugin has a 15-second timeout. See [full image payload/acknowledgement contract](screen-grab.md#transport-and-local-access-policy).

### Persistent history

The server creates its history directory/file at startup. Default shape is `{ entries: [], maxEntries: 50 }`. Writes are queued **within one store instance** and use direct `writeFile`, not atomic rename or cross-process locking. Reads are cached. Do not run multiple writers against one file or assume another process's edits appear immediately. A write failure may leave later queued writes failing until restart; preserve the file and inspect logs rather than treating the queue as guaranteed recovery. Browser Clear History does not delete these records.

### CORS

Allowed capture Origins include absent Origin, localhost/loopback, `.localhost`, `.local`, `.test`, `.internal` and private IPv4 ranges. Additional exact Origins need `POINT_GRAB_ALLOWED_ORIGINS`. Allowed responses reflect Origin (or `*` without one); OPTIONS returns 204 even when a later POST is rejected. These hostname-based checks are **not authentication or DNS ownership verification**. Non-browser callers can omit/spoof Origin. Do not expose the receiver to untrusted networks; captures enter agent context and may contain sensitive data. Browser local-network and mixed-content restrictions still apply.

### Port conflicts

If the port is occupied, the server warns and continues stdio tools/resources without its receiver. It can show old history while receiving no new captures. Inspect the existing listener; do not start more copies. Changing the server port requires changing the browser transport too. For missing images, verify a compatible image-capable server and exact trusted Origin; for uncertain Send timeout, inspect history before retrying.

## What is MCP?

MCP is the client-to-server tool/resource protocol. Point Grab uses stdio for that connection and HTTP only for browser-to-server delivery. Neither an HTTP health response nor a clipboard toast establishes a working MCP client connection.
