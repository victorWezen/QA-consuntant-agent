# QA Consultant Agent — Installation Guide

This project provides QA automation skills orchestrated by the **QA Consultant Agent**, including Robot Framework + Playwright automation for front-end (UI/E2E) and back-end (API) testing.

## 1. System Requirements

- Node.js (v18 or newer) — required for MCP servers (`npx`)
- Python 3.10+ — required for Robot Framework and libraries
- pip (Python package manager)
- Browsers: Chromium, Firefox, Edge, Brave Browser

## 2. Install Node.js Dependencies (MCP Servers)

The OpenCode MCP servers are installed on-demand via `npx`, no global install needed:

```bash
# Robot Framework MCP (suite management)
npx -y @mrfentmen/robotframework-mcp

# Playwright MCP (browser automation)
npx -y @playwright/mcp
```

Verify MCP servers are connected:

```bash
opencode mcp list
```

Expected output:
```
✓ robot-framework  connected
✓ playwright       connected
```

## 3. Install Python Dependencies (Robot Framework)

```bash
# Robot Framework core
pip install robotframework

# BrowserLibrary (Playwright backend for Robot Framework)
pip install robotframework-browser
rfbrowser init

# RequestsLibrary (API testing for Robot Framework)
pip install robotframework-requests
```

`rfbrowser init` installs the browser binaries needed by BrowserLibrary (Chromium, Firefox, WebKit).

## 4. Install Browsers

Ensure the following browsers are installed on your machine:

| Browser | Install |
|---|---|
| Chromium | `rfbrowser init` (bundled) or system package |
| Firefox | `rfbrowser init` (bundled) or system package |
| Edge | Download from https://edge.microsoft.com |
| Brave | Download from https://brave.com |

## 5. Project Structure

```
/home/wezen/Documentos/QA-Consultant-Agent/
├── Agent/
│   └── qa-consultant.md
├── skills/
│   ├── playwright-frontend-testing/
│   ├── playwright-backend-testing/
│   ├── robot-framework-playwright-automation/
│   └── ... (other skills)
├── Artifacts/          ← All generated outputs go here
│   ├── report.html
│   ├── log.html
│   └── output.xml
├── mcp.json            ← (legacy, not used by OpenCode V2)
└── README.md           ← this file
```

Existing Robot Framework tests source:
```
/home/wezen/playwright_studies
```

## 6. Run Robot Framework Tests

### Front-end (UI/E2E)

```bash
robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts \
  --browser chromium \
  /home/wezen/playwright_studies/tests/frontend/login.robot
```

### Back-end (API)

```bash
robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts \
  /home/wezen/playwright_studies/tests/backend/api/users.robot
```

### Run all browsers

```bash
for browser in chromium firefox edge brave; do
  robot --outputdir /home/wezen/Documentos/QA-Consultant-Agent/Artifacts \
    --browser "$browser" \
    /home/wezen/playwright_studies/tests/frontend/login.robot
done
```

## 7. Authentication Setup

### Front-end (BrowserLibrary)

Create a variables file (never commit credentials):

```robot
*** Variables ***
${LOGIN_URL}    https://example.com/login
${USERNAME}    your_test_user
${PASSWORD}    your_test_password
```

Use `storageState` to persist login session between tests.

### Back-end (RequestsLibrary)

Create a variables file:

```robot
*** Variables ***
${BASE_URL}    https://api.example.com
${API_TOKEN}    your_bearer_token
${API_KEY}      your_api_key
```

Pass via headers:

```robot
${headers}=    Create Dictionary    Authorization=Bearer ${API_TOKEN}    X-API-Key=${API_KEY}
${response}=    Get Request    /api/users    headers=${headers}
```

## 8. Environment Variables (.env.example)

Create a `.env` file in the project root (do not commit real credentials):

```ini
# Front-end
LOGIN_URL=https://example.com/login
USERNAME=test_user
PASSWORD=test_pass

# Back-end API
BASE_URL=https://api.example.com
API_TOKEN=your_bearer_token
API_KEY=your_api_key
```

Load in Robot Framework using `Get Environment Variable` from `OperatingSystem` library.

## 9. Verify Installation

```bash
# Check Robot Framework version
robot --version

# Check BrowserLibrary
rfbrowser browsers

# Check MCP servers
opencode mcp list
```

## 9. Escolha da Melhor Abordagem — Justificativa

### Front-end: BrowserLibrary (sempre)

**Escolha:** `BrowserLibrary` (Playwright backend para Robot Framework).

**Justificativa:**
- É a **biblioteca oficial** do Playwright para Robot Framework, mantida pela comunidade Robot Framework e compatível com as versões mais recentes do Playwright.
- Suporta **todos os navegadores exigidos** (Chromium, Firefox, Edge, Brave) via `rfbrowser init`, sem necessidade de drivers externos (ex.: ChromeDriver, GeckoDriver).
- Executa no mesmo engine do MCP `@playwright/mcp` já configurado, garantindo consistência entre a exploração (MCP) e a automação (`.robot`).
- Alternativas como `SeleniumLibrary` exigem drivers separados por navegador, são mais lentas e não têm a mesma cobertura de recursos modernos do Playwright (shadow DOM, iframes, network interception, acessibilidade tree).

### Back-end: RequestsLibrary

**Escolha:** `RequestsLibrary` (cliente HTTP padrão do ecossistema Robot Framework).

**Justificativa:**
- É a biblioteca mais madura e amplamente usada para testes REST/HTTP em Robot Framework.
- Suporta todos os métodos HTTP, autenticação por Bearer token, API Key, cookies e client credentials — cobrindo "ambas as formas" exigidas.
- Integra nativamente com variáveis do Robot Framework, permitindo que credenciais venham de `.env` ou variáveis de ambiente, nunca hardcoded.

### Autenticação: Variáveis de ambiente + Robot Framework variables files

**Escolha:** Credenciais via `.env` carregadas com `Get Environment Variable` (biblioteca `OperatingSystem`) e repassadas para variáveis do Robot Framework.

**Justificativa:**
- Nunca expõe segredos no código-fonte (`.robot` files podem ser versionados com segurança).
- Suporta **ambas as formas** de autenticação: token JWT / API Key / cookie para back-end, e login via formulário para front-end.
- Permite alternar entre ambientes (local, staging, produção) apenas trocando o `.env`, sem alterar os testes.

## 10. Output Location

All test reports and logs are saved to:

```
/home/wezen/Documentos/QA-Consultant-Agent/Artifacts/
```

## 11. Troubleshooting

| Issue | Solution |
|---|---|
| `rfbrowser: command not found` | Run `pip install robotframework-browser && rfbrowser init` |
| Browser not found | Install browser via system package manager or download installer |
| MCP server not connected | Run `opencode mcp list` and verify both `robot-framework` and `playwright` show `connected` |
| `BrowserLibrary` import fails | Ensure `rfbrowser init` was run successfully |
