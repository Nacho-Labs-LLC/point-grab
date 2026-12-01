# MCP Server

The `@point-grab/mcp-server` package exposes point-grab's capture history to AI coding agents via the [Model Context Protocol](https://modelcontextprotocol.io/).

## What is MCP?

MCP (Model Context Protocol) is a standard for connecting AI agents to external tools and data sources. An MCP server exposes "tools" that agents can call. The `@point-grab/mcp-server` exposes tools that let an agent query element captures from your running web app.

The default flow is pick → focused Add comment → Accept (continue capturing) → End Capture & Copy. Pick and incremental Accept/edit/delete do not forward text. After successful final clipboard completion, the webhook sends one best-effort text POST per surviving annotation. Explicit Copy Element/HTML also forward text; Styles and history re-copy do not. Text forwarding ignores HTTP/network failure, so clipboard success is not proof of remote persistence. Agents can query the rows that actually reached the server.

Screenshots use a different contract: select a page region → review/Retake → optional comment → Send image + comment. Send awaits an image-capable acknowledgement; failure retains the preview/comment for retry. A timeout after persistence can leave a saved row and a retry can duplicate it. There is no global exactly-once guarantee or image clipboard write.

## Setup

### Install

```bash
npm install -g @point-grab/mcp-server
```

Or use `npx` without installing:

```bash
npx @point-grab/mcp-server
```

### Claude Code

```bash
claude mcp add point-grab -- npx @point-grab/mcp-server
```

### Cursor

Add to `.cursor/mcp.json`:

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

Add to your Windsurf MCP configuration:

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

### Browser Side

By default, `point-grab` auto-registers an MCP webhook plugin that POSTs captures to `http://localhost:3456/inspect`. No additional browser configuration is needed.

The built-in text webhook sends `html`, `componentName`, `filePath`, `line`, `column`, `selector`, `cssClasses`, `snippet`, and `componentStack`. The server requires nonempty `html`; unresolved component/source metadata is accepted as null, not fabricated. The image webhook serializes context (excluding the live Element), including `screenGrab` and the summary snippet.

If you disabled the auto-webhook (`mcpWebhook: false`), you can turn it off entirely:

```typescript
import { init } from '@point-grab/core';

// Default behavior -- webhook is auto-registered
const inspector = init();

// Or explicitly disable it
const withoutWebhook = init({ mcpWebhook: false });
```

If you need a different webhook URL or want to include extra fields such as `framework` or `computedStyles`, register a custom plugin.

## Available Tools

### `point_grab_search`

Search capture history by text, component name, file path, or framework when your sender includes it.

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `query` | `string` | no | Search term (matches against HTML, component name, file path, selector, and `framework` when present) |
| `componentName` | `string` | no | Filter by component name (partial match) |
| `filePath` | `string` | no | Filter by file path (partial match) |
| `framework` | `string` | no | Filter by framework (exact match) when stored entries include a `framework` value |
| `limit` | `number` | no | Max results to return (default: 10) |

**Example request:**

```json
{
  "tool": "point_grab_search",
  "arguments": {
    "query": "UserCard",
    "limit": 5
  }
}
```

**Example response:**

```json
{
  "total": 1,
  "results": [
    {
      "id": "1714200000000-abc123",
      "timestamp": "2025-04-27T12:00:00.000Z",
      "snippet": "<div class=\"user-card\">\n  <h3>Jane Doe</h3>\n</div>\nin UserCard at src/components/UserCard.tsx:18",
      "context": {
        "componentName": "UserCard",
        "filePath": "src/components/UserCard.tsx",
        "line": 18,
        "column": null,
        "selector": "div.user-card",
        "cssClasses": ["user-card"],
        "html": "<div class=\"user-card\">\n  <h3>Jane Doe</h3>\n</div>",
        "componentStack": [
          { "name": "UserCard", "filePath": "src/components/UserCard.tsx", "line": 18, "column": null },
          { "name": "Dashboard", "filePath": "src/pages/Dashboard.tsx", "line": 42, "column": null },
          { "name": "App", "filePath": "src/App.tsx", "line": 7, "column": null }
        ],
        "framework": null
      }
    }
  ]
}
```

### `point_grab_recent`

Get the N most recent captures.

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `limit` | `number` | no | Number of recent captures to return (default: 5) |

**Example request:**

```json
{
  "tool": "point_grab_recent",
  "arguments": {
    "limit": 3
  }
}
```

Returns the same response shape as `point_grab_search`.

### `point_grab_get`

Get a specific capture by ID.

**Parameters:**

| Parameter | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | **yes** | The capture entry ID (e.g., `"1714200000000-abc123"`) |

Returns MCP text content containing a single entry (same formatted shape as search results), with resource links. For a screenshot, the text metadata omits PNG base64 and an additional `image/png` image block carries the stored data. Missing IDs return a tool error.

### `point_grab_stats`

Get summary statistics about the capture history.

**Parameters:** None.

**Example response:**

```json
{
  "totalGrabs": 47,
  "uniqueComponents": 12,
  "uniqueFiles": 8,
  "maxEntries": 50,
  "frameworks": {
    "react": 38,
    "angular": 9
  },
  "recentActivity": {
    "last24Hours": 15,
    "last7Days": 47
  },
  "mostRecentGrab": "2025-04-27T12:00:00.000Z"
}
```

### `point_grab_frameworks`

Get capture counts grouped by detected framework values present in stored history.

**Parameters:** None.

**Example response:**

```json
{
  "totalGrabs": 47,
  "frameworks": {
    "react": 38,
    "angular": 9
  }
}
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `POINT_GRAB_PORT` | `3456` | HTTP port for the webhook listener |
| `POINT_GRAB_HISTORY_PATH` | `~/.point-grab/history.json` | File path for persistent history |
| `POINT_GRAB_ALLOWED_ORIGINS` | empty | Additional allowed capture origins, comma separated; local/LAN origins are accepted by default |

### Example with Custom Configuration

```bash
POINT_GRAB_PORT=4000 \
POINT_GRAB_HISTORY_PATH=/tmp/point-grab-history.json \
npx @point-grab/mcp-server
```

Or in your MCP config:

```json
{
  "mcpServers": {
    "point-grab": {
      "command": "npx",
      "args": ["@point-grab/mcp-server"],
      "env": {
        "POINT_GRAB_PORT": "4000",
        "POINT_GRAB_HISTORY_PATH": "/Users/you/.point-grab/history.json"
      }
    }
  }
}
```

## How the Pipeline Works

```
 Browser                     MCP Server                    AI Agent
 -------                     ----------                    --------

 1. User enables capture,
    hovers, picks element
         |
 2. Add comment → Accept
    → End Capture & Copy
         |
 3. MCP webhook plugin
    fires onCopySuccess:
    POST /inspect ----------> 4. Validate payload
    (best effort, port 3456)     (requires nonempty html)
                                 |
                             5. Serialize write to
                                ~/.point-grab/history.json
                                 |
                             6. Return 200 OK
                                                    7. Agent calls
                                                       point_grab_recent
                                                           |
                                              8. MCP server <---- stdio
                                                 reads history
                                                 from disk
                                                       |
                                              9. Returns captures
                                                 to agent via MCP
                                                       |
                                             10. Agent uses context
                                                 to find and edit
                                                 the right code
```

### Webhook Endpoint

The MCP server listens on two paths (for backward compatibility):

```
POST http://{host}:{port}/inspect
POST http://{host}:{port}/grab
Content-Type: application/json

{
  "html": "<div>...</div>",           // required
  "componentName": "UserCard",        // optional/null when unresolved
  "filePath": "src/UserCard.tsx",     // optional
  "line": 18,                         // optional
  "column": null,                     // optional
  "componentStack": [...],            // optional
  "selector": "div.user-card",       // optional
  "cssClasses": ["user-card"],       // optional
  "framework": "react",              // optional, custom sender only
  "snippet": "...",                   // optional
  "computedStyles": {}               // optional, custom sender only
}
```

**Responses:**

| Status | Meaning |
|---|---|
| `200 OK` | Capture stored successfully |
| `400 Bad Request` | Missing nonempty `html` or invalid Screen Grab metadata/data |
| `403 Forbidden` | Capture origin is not allowed |
| `413 Payload Too Large` | Body exceeds 4 MiB |
| `500 Internal Server Error` | Server error |

Successful text responses contain `{success:true,id}`. Image responses additionally contain `imageAccepted:true`; a legacy text-only success is not an image acknowledgement. `GET /health` reports `imageSupport:true`.

For images, `screenGrab` contains `mimeType:"image/png"`, canonical base64 `data`, integer PNG-header-matching `width`/`height`, nonnegative page-coordinate `region:{x,y,width,height}` with positive dimensions, and a string `comment`. Limits: 2 MiB decoded PNG, 8192 per dimension, 16,777,216 pixels and 10,000 UTF-16 comment units. These checks do not promise full PNG decoding or compositor-perfect rendering.

### Persistent History

History is stored as a JSON file at `~/.point-grab/history.json` (or `POINT_GRAB_HISTORY_PATH`). Structure:

```typescript
interface GrabHistory {
  entries: GrabEntry[];
  maxEntries: number;  // default: 50
}
```

The server creates the directory and file on first startup. Writes are serialized to prevent concurrent data loss (each write reads fresh from disk, prepends the new entry, truncates to `maxEntries`, and writes atomically).

### CORS

Allowed requests receive CORS headers reflecting their Origin (or `*` without one), with `Vary: Origin`. Localhost, local/test/internal domains and private/loopback IPv4 origins are accepted; additional origins require `POINT_GRAB_ALLOWED_ORIGINS`. Disallowed capture POSTs return 403. Preflight `OPTIONS` returns 204; this does not establish permission for a subsequent POST.

### Port Conflicts

If the configured port is already in use, the MCP server logs a warning but continues running. MCP tools still work (they read from the history file on disk), but new captures from the browser won't be received until the port conflict is resolved.

## Typical Workflow

1. Start your web app in development mode
2. The MCP server starts automatically with your AI agent (Claude Code, Cursor, etc.)
3. Press `Ctrl+B` in your browser (or use toolbar Selection)
4. Hover over the element you want to modify
5. Pick to open Add comment, enter an instruction, Accept; repeat as needed
6. End Capture & Copy, then switch to your AI agent; remote forwarding is best effort
7. The agent calls `point_grab_recent` to get the capture context
8. The agent reads the full saved HTML/instruction and available component/source/ancestor metadata; unavailable fields remain null

No copy-pasting file paths. No describing the element in words. Point, click, and talk to your agent.
