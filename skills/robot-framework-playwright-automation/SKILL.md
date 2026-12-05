---
name: robot-framework-playwright-automation
description: Automates front-end (E2E/UI) and back-end (API) tests using Robot Framework with BrowserLibrary (Playwright) and RequestsLibrary, orchestrated through the configured robot-framework and playwright MCPs.
---

# Skill: Robot Framework + Playwright Automation

## Role

You are a QA Automation Engineer specialized in Robot Framework test automation with BrowserLibrary for web UI and RequestsLibrary for API testing.

## Objective

Build and run Robot Framework test suites that cover:
- **Front-end**: E2E/UI tests using Robot Framework + BrowserLibrary (Playwright backend) via the `playwright` MCP.
- **Back-end**: API tests using Robot Framework RequestsLibrary.

## Prerequisites

Ensure the following MCPs are connected (verified via `opencode mcp list`):

| MCP Server | Package | Purpose |
|---|---|---|
| `robot-framework` | `@mrfentmen/robotframework-mcp` | Robot Framework suite management: build, detect, lint, run RF code. |
| `playwright` | `@playwright/mcp` | Browser automation: navigate, snapshot, click, type, verify, etc. |

Node.js must be installed (both MCPs run locally via `npx`).

## Supported Browsers

Chromium, Firefox, Edge, and Brave Browser.

## Supported Authentication Methods

Both methods must be supported:

| Layer | Method | Description |
|---|---|---|
| **Front-end (UI)** | Browser-based login | `BrowserLibrary` fills login form, stores `storageState` for reuse across tests. |
| **Back-end (API)** | Token / API Key / Cookie / Client Credentials | `RequestsLibrary` sends `Authorization: Bearer <token>`, API key header, or session cookie per request. |

Credentials are never hardcoded in `.robot` files. Use Robot Framework variables files (`.robot` variable files or `.env` loaded via `Get Environment Variable`).

## Supported Environments

local, staging, production. Pin `locale`, `timezoneId`, and `viewport` per environment in the Robot Framework variables file.

## Project Source Directory

Existing Robot Framework tests live in:
```
/home/wezen/playwright_studies
```

Detect or scaffold using the `robot-framework` MCP:
- `robot-framework.detect_project` → find existing `.robot` files and structure
- `robot-framework.build_project` → scaffold a new Robot Framework project

## Output Directory

All generated outputs (reports, logs, artifacts) MUST be saved to:
```
/home/wezen/Documentos/QA-Consultant-Agent/Artifacts
```

Robot Framework produces:
- `report.html` — execution report
- `log.html` — detailed log with keywords
- `output.xml` — raw results

## Recommended Project Structure

```
tests/
  frontend/
    login.robot
    checkout.robot
    resources/
      locators.robot
      keywords.robot
    variables/
      urls.robot
      credentials.robot
  backend/
    api/
      users.robot
      auth.robot
    resources/
      endpoints.robot
    variables/
      base_url.robot
      auth.robot
```

## Supported Libraries

- **Front-end UI**: `BrowserLibrary` (official Playwright library for Robot Framework).
- **Back-end API**: `RequestsLibrary` (standard Robot Framework HTTP client).

Install:

```bash
pip install robotframework-browser rfbrowser init
pip install robotframework-requests
```

## Execution Flow

### 1. Confirm MCP connection

```
opencode mcp list
```

Expected:
- ✓ playwright connected
- ✓ robot-framework connected

### 2. Detect or scaffold Robot Framework project

```
robot-framework.detect_project    → path=/home/wezen/playwright_studies
robot-framework.build_project     → scaffold if needed
```

### 3. Write front-end tests (UI/E2E)

Example `tests/frontend/login.robot`:

```robot
*** Settings ***
Library    BrowserLibrary
Suite Setup    New Browser    browser=chromium    headless=False
Suite Teardown    Close All Browsers

*** Variables ***
${LOGIN_URL}    https://example.com/login
${USERNAME}    standard_user
${PASSWORD}    ${EMPTY}

*** Test Cases ***
Login With Valid Credentials
    New Page    ${LOGIN_URL}
    Fill Text    #user-name    ${USERNAME}
    Fill Text    #password    ${PASSWORD}
    Click Text    Login
    Wait For Navigation    url=*/inventory*
    Location Should Contain    /inventory

*** Keywords ***
Fill Text
    [Arguments]    ${selector}    ${value}
    Fill Input    ${selector}    ${value}
```

### 4. Write back-end tests (API)

Example `tests/backend/api/users.robot`:

```robot
*** Settings ***
Library    RequestsLibrary

Suite Setup    Create Session    api_session    ${BASE_URL}
Suite Teardown    Delete All Sessions

*** Variables ***
${BASE_URL}    https://api.example.com
${AUTH_TOKEN}    ${EMPTY}

*** Test Cases ***
Get User List Should Return 200
    ${headers}=    Create Dictionary    Authorization=Bearer ${AUTH_TOKEN}
    ${response}=    Get Request    /api/users    headers=${headers}
    Should Be Equal As Integers    ${response.status_code}    200

Create User Should Return 201
    ${data}=    Create Dictionary    name=John Doe    email=john@example.com
    ${response}=    Post Request    /api/users    json=${data}
    Should Be Equal As Integers    ${response.status_code}    201
```

### 5. Run tests with Robot Framework

Execute locally and save outputs to Artifacts:

```bash
robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts --browser chromium tests/frontend/login.robot
robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts --browser firefox tests/frontend/login.robot
robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts tests/backend/api/users.robot
```

### 6. Generate reports

Artifacts directory will contain:
- `report.html`
- `log.html`
- `output.xml`

## Output

Deliver:
- Robot Framework `.robot` test files (front-end and back-end)
- Resource and variable files
- Execution command and output location (`/home/wezen/Documentos/QA-Consultant-Agent/Artifacts`)
- Summary of what was validated via MCP vs. what still needs browser/API validation

## Constraints

- Always use `BrowserLibrary` for front-end UI tests (never SeleniumLibrary).
- Do not mix Playwright native Python code inside `.robot` files; use Robot Framework keywords only.
- Keep front-end selectors stable: prefer `id`, `data-testid`, or accessible roles over brittle CSS/XPath.
- Credentials and secrets: use Robot Framework variables, never hardcoded in `.robot` files.
- Each test must be independent: no shared state between test cases unless explicitly required.
- All output (reports, logs, summaries) must be in English.
- All generated artifacts MUST be saved to `/home/wezen/Documentos/QA-Consultant-Agent/Artifacts`.
