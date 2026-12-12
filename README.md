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
./
├── AGENTS.md                        ← Cross-platform Swarm Coordinator rules
├── .agents/
│   ├── skills.json                  ← Registers ./skills for auto-discovery
│   └── skills/
│       └── qa-swarm-orchestrator/   ← Swarm orchestration skill (2 Go/No-Go gates)
├── Agent/
│   ├── qa-consultant.md             ← Senior QA Lead / Swarm Coordinator persona
│   └── qa-swarm-workflow.md         ← Full Swarm runbook, templates & adapters
├── docs/
│   └── USAGE_GUIDE.md               ← Complete Swarm & TUI usage guide
├── electron/                        ← Desktop Electron UI & Node.js Swarm engine
│   ├── main.js                      ← Electron main process & IPC streaming
│   ├── preload.js                   ← Secure contextBridge API
│   ├── core/                        ← Async adapters, slash parser, git inspector, storage
│   └── renderer/                    ← Fast DOM renderer (HTML/CSS/JS + Markdown)
├── tests/
│   └── electron/                    ← Automated Electron & core test suite (node --test)
├── skills/                          ← 13 specialized QA skills
│   ├── playwright-frontend-testing/
│   ├── playwright-backend-testing/
│   ├── robot-framework-playwright-automation/
│   └── ... (other skills)
├── Artifacts/                       ← Robot Framework execution outputs
├── output/                          ← Generated Markdown QA deliverables (gitignored)
├── qa-tui                           ← Electron desktop launcher script
├── mcp.json                         ← (legacy, not used by OpenCode V2)
└── README.md                        ← this file
```

Existing Robot Framework tests source:
```
<caminho-do-repositorio-de-testes>
```

> ⚠️ Substitua `<caminho-do-repositorio-de-testes>` pelo caminho real do repositório de testes em sua máquina (ex.: `~/projetos/playwright_studies`). Você também pode definir a variável de ambiente `QA_TEST_REPO_PATH` e usá-la nos comandos de execução abaixo.

## 6. Run Robot Framework Tests

Defina a variável de ambiente `QA_TEST_REPO_PATH` com o caminho do seu repositório de testes antes de executar os comandos abaixo:

```bash
export QA_TEST_REPO_PATH=<caminho-do-repositorio-de-testes>
```

### Front-end (UI/E2E)

```bash
robot --outputdir ./Artifacts \
  --browser chromium \
  $QA_TEST_REPO_PATH/tests/frontend/login.robot
```

### Back-end (API)

```bash
robot --outputdir ./Artifacts \
  $QA_TEST_REPO_PATH/tests/backend/api/users.robot
```

### Run all browsers

```bash
for browser in chromium firefox edge brave; do
  robot --outputdir ./Artifacts \
    --browser "$browser" \
    $QA_TEST_REPO_PATH/tests/frontend/login.robot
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

## 10. Escolha da Melhor Abordagem — Justificativa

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

## 11. Output Location

All test reports and logs are saved to:

```
./Artifacts/
```

## 12. Troubleshooting

| Issue | Solution |
|---|---|
| `rfbrowser: command not found` | Run `pip install robotframework-browser && rfbrowser init` |
| Browser not found | Install browser via system package manager or download installer |
| MCP server not connected | Run `opencode mcp list` and verify both `robot-framework` and `playwright` show `connected` |
| `BrowserLibrary` import fails | Ensure `rfbrowser init` was run successfully |

---

## 13. Agent Swarm & Interface Desktop Electron (`./qa-tui`)

O agente foi adaptado para operar no modelo **QA Agent Swarm** multiplataforma (compatível com **Antigravity `agy`**, **OpenCode**, **Claude Code** e **Gemini CLI**), cobrindo todas as **13 skills** em `skills/` organizadas em 4 squads paralelos com **2 gates obrigatórios de aprovação (`GO / NO-GO`)**:

1. **Fase 0 & 0.5 (Descoberta & Dúvidas):** lê histórias no Jira (MCP), documentos/OpenAPI, prompt ou repositórios de código em paralelo e faz perguntas caso haja ambiguidades.
2. **Gate 1 (`GO / NO-GO`):** apresenta o Plano de Execução do Swarm e aguarda sua aprovação.
3. **Fase 2 (Swarm Paralelo de Design):** workers paralelos sem colisão de arquivos geram casos de teste, edge cases, análises de cobertura/regressão, test plans e rascunhos em `./output/`.
4. **Gate 2 (`GO / NO-GO`):** apresenta o Manifesto de Execução & Alterações (arquivos a criar/editar, comandos/browsers/ambientes e ações externas) e aguarda sua aprovação antes de executar automações ou alterar repositórios.
5. **Fase 3 (Execução Paralela & Consolidação):** executa os fluxos aprovados em paralelo, realiza triagem (`root-cause-analysis` + `bug-reporting`) se houver falhas e consolida os resultados (`test-reports`).

### Como iniciar a Interface Electron

```bash
# Instalar dependências (primeira vez):
npm install

# Iniciar a interface Electron:
./qa-tui
# ou:
npm start
```

### Principais recursos da Interface Electron

- **Contexto Híbrido (`F1`):** formulário estruturado (Backend CLI, Ambiente, Stack, Modo, Jira Key/Sprint, Repositório Alvo com seletor de pasta, Doc/OpenAPI com seletor de arquivo, URL, Modelo, Prompt) + chat com comandos `/slash` e autocompletar (`/jira`, `/repo`, `/doc`, `/url`, `/env`, `/stack`, `/backend`, `/mode`, `/attach`, `/start`, `/go`, `/nogo`, `/revise`, `/clear`, `/help`).
- **Monitoramento do Swarm (`F2`):** tabela ao vivo dos workers/subagentes (atualização incremental) e stream de chamadas de ferramentas com filtro.
- **Revisão, Diffs & Aprovações (`F3`):** visualizador rápido sob demanda de diffs Git e arquivos em `./output/` e `./Artifacts/`, preview em Markdown/código, abertura no editor externo (`F9`), caixa de revisão (`F7`) e botões/atalhos `GO` (`F6`) e `NO-GO` (`F8`).
- **Histórico & Skills (`F4`):** retomada de sessões salvas em `.qa-tui/sessions/` e leitura das 14 skills disponíveis.

### Testes da Interface e Módulos Core

```bash
npm test
```

📘 **Guia completo passo a passo:** consulte [docs/USAGE_GUIDE.md](./docs/USAGE_GUIDE.md).
