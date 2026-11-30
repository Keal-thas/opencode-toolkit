# playwright mcp server

The official [`@playwright/mcp`](https://github.com/microsoft/playwright-mcp) package, unmodified: about 90 browser tools, too many to hand-roll. This directory holds only deployment notes. Scope is localhost and intranet targets, so bot detection on public sites is not a concern. Not yet in `deploy/opencode.jsonc.example`.

## Install and browser

```
npm install -g @playwright/mcp
```

No admin rights are needed. Its `playwright` dependency downloads a bundled Chromium from Microsoft's CDN in a `postinstall` hook (skipped when `ignore-scripts` is set; the target machine runs it). Whether that CDN is reachable from the target machine is unknown, so use `--browser=msedge` (or `chrome`) there to drive the installed browser instead. Failing that, copy an `ms-playwright` cache from another machine and point `PLAYWRIGHT_BROWSERS_PATH` at it.

The Linux sandbox has neither browser and uses the bundled Chromium. `--browser` is read once at startup, so switching means restarting the server.

## Configuration

Under `mcp.servers`:

```json
"playwright": {
  "type": "local",
  "codemode": false,
  "command": [
    "playwright-mcp",
    "--browser", "msedge",
    "--headless",
    "--isolated",
    "--caps", "core,tabs,config,network,storage,devtools,vision,pdf,testing",
    "--image-responses", "omit"
  ]
}
```

Launch flags: `--headless` (it drives a browser unattended), `--isolated` (no login state kept; load a test account with `--storage-state` when needed), `--image-responses omit` (the text snapshot covers most needs; call `browser_take_screenshot` for a visual check). Set `--output-dir` and `--output-max-size`, or snapshot files land in `.playwright-mcp/` under the working directory. `--shared-browser-context` and `--secrets` are not needed.

## Permissions

The package has no read-only mode, so opencode's rules do the split: a `playwright_*` `ask` catch-all first, then `allow` for the read-only tools. The last matching rule wins.

Plus, appended to the top-level `permissions` list, in this order:

```json
{ "action": "playwright_*", "resource": "*", "effect": "ask" },
{ "action": "playwright_browser_snapshot", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_take_screenshot", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_console_messages", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_find", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_get_config", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_network_request*", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_route_list", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_cookie_get", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_cookie_list", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_*storage_get", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_*storage_list", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_storage_state", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_pdf_save", "resource": "*", "effect": "allow" },
{ "action": "playwright_browser_generate_locator", "resource": "*", "effect": "allow" }
```

## Status

`tests/integration/mcp-playwright/playwright.test.mjs` (part of `tests/run-all.sh`) drives a real headless Chromium: tool names matching the split above, navigate and snapshot, a click verified through `browser_evaluate`, console messages, and `--allowed-origins` refusing a navigation. Not verified: the Windows target, the `msedge`/`chrome` channels and these opencode settings in a running opencode.

Two traps, both handled in the sandbox:

- The package pins a different Chromium revision than `npx playwright install chromium` fetches. Run both that (with `--with-deps`, for the Linux libraries) and `npx @playwright/mcp install-browser chrome-for-testing` (see `docker/Dockerfile`).
- The MCP SDK's `StdioClientTransport` does not pass the environment on, so `PLAYWRIGHT_BROWSERS_PATH` needs `env: process.env`.
