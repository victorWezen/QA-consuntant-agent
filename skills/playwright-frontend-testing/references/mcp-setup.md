# Playwright MCP Configuration (front-end)

Official package: `@playwright/mcp` (Microsoft). Documentation: https://playwright.dev/mcp/introduction

Requirement: Node.js installed on the user's computer (the MCP runs locally via `npx`).

## Contents

- Base configuration
- By client
- Useful flags
- Capabilities (opt-in tool groups)
- Alternative: Playwright CLI
- Server names when two MCPs are present

## Base configuration

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["@playwright/mcp@latest"]
    }
  }
}
```

For reproducible tests, **pin the version** (`@playwright/mcp@x.y.z`) instead of `@latest`: a package update may rename tools or parameters mid-project.

Recommended configuration for writing tests:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": [
        "@playwright/mcp@latest",
        "--isolated",
        "--caps=testing,network,storage,devtools"
      ]
    }
  }
}
```

## By client

- **Claude Code**: `claude mcp add playwright npx @playwright/mcp@latest` (add flags at the end of the command).
- **Claude Desktop**: paste the JSON above in *Settings → Developer → Edit Config* and restart the app.
- **Cursor / Windsurf / VS Code**: use the JSON in `mcpServers` of the editor's MCP file (see https://playwright.dev/mcp/installation).
- **Docker** (headless Chromium only): `docker run -i --rm --init --pull=always mcr.microsoft.com/playwright/mcp`.

## Useful flags

Confirm your version's list with `npx @playwright/mcp@latest --help`.

| Flag | Purpose |
|---|---|
| `--isolated` | Clean session, no cookie/profile reuse from previous runs. |
| `--storage-state=./auth-state.json` | Starts already logged in (combine with `--isolated`). |
| `--caps=a,b` | Enables extra tool groups (below). |
| `--browser=chromium\|firefox\|webkit\|msedge` | Chooses the browser. |
| `--headless` | No window (default is windowed, good for following along). |

## Capabilities

Tools in the **core** group are always on: `browser_navigate`, `browser_snapshot`, `browser_find`, `browser_click`, `browser_type`, `browser_fill_form`, `browser_select_option`, `browser_press_key`, `browser_hover`, `browser_drag`, `browser_tabs`, `browser_handle_dialog`, `browser_file_upload`, `browser_console_messages`, `browser_network_requests`, `browser_evaluate`, `browser_run_code_unsafe`, `browser_wait_for`, `browser_take_screenshot`, `browser_resize`, `browser_close`.

Opt-in via `--caps=`:

| Cap | What it enables |
|---|---|
| `testing` | `browser_generate_locator`, `browser_verify_element_visible`, `browser_verify_text_visible`, `browser_verify_list_visible`, `browser_verify_value`. Useful for writing tests. |
| `network` | `browser_route` (request mocking), `browser_network_state_set` (offline/online). |
| `storage` | Cookies, localStorage, sessionStorage, `browser_storage_state` / `browser_set_storage_state`. |
| `devtools` | Tracing, video, action-to-code recording, element highlighting. |
| `vision` | Mouse by coordinates. Only when the accessibility tree can't reach the element. |
| `pdf` | Export page as PDF. |

Lists change between versions; the source of truth is the tool list your MCP client shows.

## Alternative: Playwright CLI

For code agents working in large repositories, `@playwright/cli` (`npm install -g @playwright/cli`) uses less context than MCP, because it returns concise command-line output instead of tool schemas and snapshots. MCP is better for exploratory loops. Details: https://playwright.dev/agent-cli/introduction

## When there are two Playwright MCPs

If the user also uses the `playwright-backend-testing` skill, name this server `playwright` and the API one `playwright-api`. That way tool names don't collide.
