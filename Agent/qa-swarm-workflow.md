# QA Consultant Swarm Workflow Runbook

Canonical orchestration workflow for `Agent/qa-consultant.md`. Designed to work across **Antigravity (`agy`)**, **Claude Code**, **OpenCode**, **Gemini CLI**, and any agent runtime supporting subagents or parallel task execution.

---

## 1. End-to-End Swarm Flow (Two-Gate Model)

```mermaid
flowchart TD
    A["User Request (Jira / Docs / Prompt / Repo)"] --> B["Phase 0: Parallel Discovery (Read-Only)"]
    B --> C{"Phase 0.5: Any Ambiguity?"}
    C -- Yes --> D["Ask Clarifying Questions to User"]
    D --> B
    C -- No --> E["Phase 1: Build Swarm Execution Plan"]
    E --> F{"GATE 1: User Approval (GO / NO-GO)"}
    F -- "Adjust / No-Go" --> E
    F -- "GO" --> G["Phase 2: Parallel Design & Draft Swarm (Non-Destructive)"]
    G --> H["Collect Artifacts & Build Execution Manifest"]
    H --> I{"GATE 2: Execution & Mutation Approval (GO / NO-GO)"}
    I -- "Docs Only / No-Go" --> L["Deliver Phase 2 Artifacts & Summary"]
    I -- "GO" --> J["Phase 3: Parallel Execution Swarm (Isolated Workers)"]
    J --> K{"Failures Found?"}
    K -- Yes --> T["Parallel Triage: RCA + Bug Reporting"]
    K -- No --> M["Consolidation & Executive Report (test-reports)"]
    T --> M
    M --> L
```

---

## 2. Phase-by-Phase Execution Protocol

### Phase 0 — Intake & Parallel Discovery (Read-Only)
Before planning, the Coordinator inspects all available context sources in parallel using read-only workers or direct read-only tool calls:

| Source Type | Discovery Actions |
| :--- | :--- |
| **Jira Stories / Bugs / Sprints** | Call Jira MCP (`mcp_jira_get_issue_bq` or sprint BigQuery tools) to extract Summary, Description, Acceptance Criteria, linked bugs, and sprint metadata. If Jira MCP is unavailable, warn the user and ask for exported text/MD or issue details. |
| **Project Documentation** | Read referenced `.md`, architecture specs, Postman collections, or OpenAPI/Swagger files. When an OpenAPI spec is present, run `skills/playwright-backend-testing/scripts/openapi_to_matrix.py <file>` (read-only analysis). |
| **Direct Prompt** | Extract business rules, target flows, URLs, environments (`local`, `staging`, `production`), browsers, and constraints. |
| **Code & Test Repositories** | Inspect local workspace or referenced test repos (e.g., `/home/wezen/playwright_studies`), routes/controllers, UI pages/components, `playwright.config.*`, `.robot` suites, `maestro/` flows, and `.env.example` (never read/expose real secrets). |

### Phase 0.5 — Clarification Check (Mandatory Before Planning)
Never guess critical parameters. Pause and ask the user if any of the following is unclear:
- Missing or contradictory acceptance criteria in a story/doc.
- Target environment (`local` vs `staging` vs `production`) or base URL not specified (when automation is requested).
- Authentication mechanism unknown (form login, JWT Bearer, API key, cookie, client credentials) or test account availability unclear.
- Multiple automation frameworks could apply and user preference isn't stated:
  - TypeScript UI (`playwright-frontend-testing`) vs. Robot Framework UI (`robot-framework-playwright-automation`)
  - TypeScript API (`playwright-backend-testing`) vs. Robot Framework API (`robot-framework-playwright-automation`)
  - Mobile YAML (`maestro-automation`)
- Target output repository path is ambiguous (e.g., current workspace vs. `/home/wezen/playwright_studies`).

---

### Phase 1 & 🚦 GATE 1 — Execution Plan Presentation (GO / NO-GO)

Present the plan in the **user's language** using this exact structure, then **STOP**:

```markdown
## 📋 Plano de Execução do Swarm QA (Gate 1 — Aguardando GO / NO-GO)

### 1. Contexto & Fontes Analisadas
- **Fontes lidas:** [Jira Keys / Docs / Prompt / Repositórios]
- **Escopo resumido:** [Resumo objetivo das funcionalidades/mudanças]
- **Pré-requisitos / MCPs detectados:** [playwright, playwright-api, robot-framework, jira, etc.]

### 2. Topologia do Swarm (Execução Paralela após GO)
| Worker / Squad | Skill Ativada | Escopo / Módulo | Tipo | Output Esperado |
| :--- | :--- | :--- | :--- | :--- |
| Worker A | `test-case-creation` | Story X | Paralelo | `./output/test-cases/X.md` |
| Worker B | `edge-case-generation` | Story X | Paralelo | `./output/test-cases/X_edge_cases.md` |
| Worker C | `playwright-frontend-testing` | Fluxo Login (draft) | Paralelo | Draft / Action Manifest |

### 3. Premissas & Riscos
- [Ex.: MCP Playwright desconectado → modo browserless; necessário `.env` com `BASE_URL`]

### 4. Decisão Necessária (Gate 1)
Responda **GO** para iniciar a Fase 2 (análise paralela e geração de casos/rascunhos seguros), ou informe ajustes / **NO-GO**.
```

---

### Phase 2 — Parallel Design & Draft Swarm (Safe / Non-Destructive)

Once the user replies **GO** at Gate 1:

1. **Partition Work Without Overlap**:
   - Split by **Squad / Skill / Story / Module / Layer** so every worker owns disjoint output files.
   - **Rule of Thumb**: Never let two workers write to the same Markdown file or spec file.
2. **File Ownership Matrix**:

| Skill | Allowed Phase 2 Output Path | Language of Deliverable |
| :--- | :--- | :--- |
| `test-planning` | `./output/test-plan/Test Plan - [Sprint Name].md` | English |
| `test-case-creation` | `./output/test-cases/[JiraKey or Feature].md` | English |
| `edge-case-generation` | `./output/test-cases/[JiraKey or Feature]_edge_cases.md` | English |
| `test-coverage-optimization` | `./output/test-cases/[JiraKey or Feature]_coverage_analysis.md` | English |
| `regression-analysis` | `./output/test-cases/[JiraKey or Feature]_impact_analysis.md` | English |
| `exploratory-testing` | `./output/test-cases/[JiraKey or Feature]_exploratory_charters.md` (or consolidated) | English |
| `root-cause-analysis` | `./output/bug-reports/rca_[Feature]_[Timestamp].md` (or inline summary) | English |
| `bug-reporting` | `./output/bug-reports/bug_[Feature]_[Timestamp].md` (draft local; no Jira mutation yet) | English |
| `test-reports` | `./output/test-reports/QA_Test_Report_<App>_<Version>.md` | English |
| `playwright-frontend-testing` | Draft spec plan + selector/locator map (or staged draft files; no live prod writes) | English test titles |
| `playwright-backend-testing` | Draft API test matrix + contract spec plan (read-only GETs only if safe/local; no destructive writes) | English test titles |
| `robot-framework-playwright-automation` | Draft `.robot` suite plan / locator map | English |
| `maestro-automation` | Draft `.yaml` flow plan | English / YAML |

3. **Standard Worker Brief Template**:
   Use this brief whenever spawning a parallel worker:

```text
ROLE: [Specialist Role, e.g., "Edge Case Specialist"]
SKILL TO LOAD FIRST: Read `/home/wezen/Documentos/QA-Consultant-Agent/skills/<skill-name>/SKILL.md` (and any referenced templates/guides in that skill folder) before doing any work.

CONTEXT:
- [Relevant story / doc / code slice extracted in Phase 0 — workers do not share parent history]
- Target environment / constraints: [...]

OWNERSHIP & BOUNDARIES:
- You ONLY own and may write to: `[exact output path(s)]`
- Do NOT modify existing application code or run live mutating tests/external Jira writes (Phase 2 is non-destructive).
- Follow all language and formatting mandates in your SKILL.md (all generated QA artifacts in English).

DELIVERABLE TO RETURN TO COORDINATOR:
- File path(s) created
- Concise summary of findings/cases/drafts
- Any proposed commands/files/actions needed for Phase 3 (Execution Manifest items)
- Risks, missing selectors, or unverified assumptions
```

---

### 🚦 GATE 2 — Execution & Mutation Approval (GO / NO-GO)

After all Phase 2 workers finish, the Coordinator aggregates their outputs and proposed actions into **Gate 2**, presented in the **user's language**, then **STOPS**:

```markdown
## 🚦 Manifesto de Execução & Alterações (Gate 2 — Aguardando GO / NO-GO)

### 1. Entregáveis Gerados na Fase 2
- [link para `./output/test-cases/...`] — [resumo]
- [link para `./output/test-plan/...`] — [resumo]

### 2. Arquivos que Serão Criados / Modificados nos Repositórios
| Ação | Caminho Completo | Responsável (Worker) |
| :--- | :--- | :--- |
| Criar | `/caminho/tests/login.spec.ts` | Worker Playwright FE |
| Modificar | `/caminho/tests/users.crud.spec.ts` | Worker Playwright BE |

### 3. Comandos / Automações / MCPs que Serão Executados
| Worker | Comando / Fluxo | Alvo / Ambiente / Browser | Efeito Colateral |
| :--- | :--- | :--- | :--- |
| FE Automation | `npx playwright test tests/login.spec.ts --project=chromium` | `http://localhost:3000` (local) | Navegação e criação de usuário teste |
| RF Automation | `robot --outputdir ./Artifacts --browser firefox ...` | Staging | Gera logs/reports em `./Artifacts` |

### 4. Ações Externas (se aplicável)
- [Ex.: Publicar 2 bugs no Jira vinculados a `PROJ-123` / Nenhuma ação externa]

### 5. Decisão Necessária (Gate 2)
Responda **GO** para executar tudo acima em paralelo, indique aprovação parcial (ex.: *"GO apenas para criar os arquivos, não rodar ainda"*), ou **NO-GO**.
```

---

### Phase 3 — Parallel Execution & Consolidation

Once the user gives **GO** (full or partial) at Gate 2:

1. **Parallel Execution Partitioning (Zero Collision)**:
   - Partition automation workers by **layer / framework / browser / test file**:
     - Worker E1: `playwright-frontend-testing` (MCP exploration → `tests/frontend/*.spec.ts` → `--repeat-each=5` stability check)
     - Worker E2: `playwright-backend-testing` (API MCP contract check → `tests/backend/*.spec.ts` → `npx playwright test`)
     - Worker E3: `robot-framework-playwright-automation` (browser matrix: `chromium`, `firefox`, `edge`, `brave` → outputs to `/home/wezen/Documentos/QA-Consultant-Agent/Artifacts`)
     - Worker E4: `maestro-automation` (`.yaml` flows + `maestro test` if device/emulator available)
   - If multiple workers edit files in the **same** Git repository simultaneously, use isolated workspaces/branches (`workspace: "branch"` in Antigravity, `isolation: "worktree"` in Claude Code) and merge cleanly afterward.
   - Respect rate limits (`429`) and browser resource limits (cap concurrent heavy browser workers if needed).

2. **Failure Triage Sub-Swarm (Conditional)**:
   - For each failed test or API contract divergence observed during Phase 3:
     - Spawn `root-cause-analysis` worker with exact logs/stack trace/network responses.
     - Spawn `bug-reporting` worker to draft `./output/bug-reports/bug_<Feature>_<Timestamp>.md` (only push to Jira if approved at Gate 2 or ask user before pushing).

3. **Final Consolidation & Reporting**:
   - If requested or part of the plan, run `test-reports` worker using actual Phase 3 outputs (`Artifacts/output*.xml`, Playwright results, bug list) to generate `./output/test-reports/QA_Test_Report_<App>_<Version>.md`.
   - Coordinator delivers the final response in the user's language containing ONLY directly observed results:
     - Created/modified files with clickable links
     - Exact commands executed and actual pass/fail counts
     - What was validated via real MCP/browser/API vs. what remains unvalidated
     - Discovered bugs, risks, and recommended next steps

---

## 3. Platform Execution Adapters

### A. Antigravity (`agy`)
Choose the right primitive based on fan-out size:
1. **Small/Medium Swarm (2–6 workers)**: Call `invoke_subagent` multiple times in the **same turn** with `TypeName="self"`, distinct `Role` names, and `Workspace="inherit"` (for disjoint files) or `Workspace="branch"` (for concurrent edits in the same repo). Stop calling tools and wait for automatic wakeup notifications as each worker finishes.
2. **Large Fan-Out (many stories, endpoints, or cross-browser matrix)**: Use `run_workflow` with `phase(...)` and `parallel(...)`:
   ```python
   phase("Phase 2 - Parallel QA Design")
   design_results = await parallel(stories, lambda s: agent(
       f"Read skills/test-case-creation/SKILL.md and generate test cases for {s} into ./output/test-cases/{s}.md.",
       schema={"type": "object", "properties": {"file": {"type": "string"}, "summary": {"type": "string"}}},
       role=f"Test Cases {s}",
   ))
   ```
   > **Important:** Because `run_workflow` cannot ask the user mid-script, always run **Gate 1** and **Gate 2** in the main Coordinator conversation **between** `run_workflow` calls (one workflow for Phase 2, wait for Gate 2 GO, another workflow for Phase 3).
3. **Native `/swarm` Session**: If the user started `/swarm`, use `swarm` (`add`, `status`) with `workspace: "share"` for parallel writers and follow the board protocol.

### B. Claude Code
- Spawn parallel workers via multiple concurrent `Agent` tool calls in one message.
- Use `isolation: "worktree"` for Automation Squad workers editing the same codebase concurrently.
- Pause between Phase 1→2 (Gate 1) and Phase 2→3 (Gate 2) by returning control to the user.

### C. OpenCode
- Dispatch parallel subagent/task calls per Squad/Skill with explicit disjoint output paths.
- Verify MCP servers (`opencode mcp list`: `playwright`, `robot-framework`, and Jira/API MCPs if configured) during Phase 0.

### D. Gemini CLI / Sequential Fallback
- If parallel subagents are supported, dispatch concurrently per Squad.
- If running in a single-agent runtime without subagent spawning, simulate Swarm isolation sequentially: process one Worker role at a time, loading only its `SKILL.md` rules and writing only its owned paths, while still strictly enforcing **Phase 0.5**, **Gate 1**, and **Gate 2**.
