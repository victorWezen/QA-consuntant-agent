# Guia Completo de Uso — QA Consultant Swarm & Interface TUI

Este guia descreve como operar o **QA Consultant Agent** no modo **Agent Swarm** (com dois gates de aprovação `GO / NO-GO`) tanto diretamente via CLI de agente (`agy`, `opencode`, `claude`, `gemini`) quanto através da interface visual de terminal **TUI (`./qa-tui`)**.

---

## 1. Arquitetura do QA Swarm (Ciclo com 2 Gates)

O coordenador definido em [`Agent/qa-consultant.md`](../Agent/qa-consultant.md) e [`Agent/qa-swarm-workflow.md`](../Agent/qa-swarm-workflow.md) organiza as **13 skills** de [`skills/`](../skills/) em **4 Squads paralelos**:

| Squad | Skills Cobertas | Principais Entregáveis |
| :--- | :--- | :--- |
| **1. Discovery, Strategy & Impact** | `test-planning`, `regression-analysis`, `exploratory-testing`, `test-coverage-optimization` | `./output/test-plan/`, análises de impacto e gaps em `./output/test-cases/` |
| **2. Test Design & Edge Cases** | `test-case-creation`, `edge-case-generation` | Casos de teste estruturados e cenários de borda em `./output/test-cases/` |
| **3. Automation Engineering** | `playwright-frontend-testing`, `playwright-backend-testing`, `robot-framework-playwright-automation`, `maestro-automation` | Specs `.spec.ts`, suítes `.robot` (`./Artifacts/`), fluxos `.yaml` |
| **4. Triage, Diagnostics & Reporting** | `root-cause-analysis`, `bug-reporting`, `test-reports` | RCA ranqueado, bug reports em `./output/bug-reports/`, relatório executivo em `./output/test-reports/` |

### Fluxo das Fases

1. **Fase 0 — Descoberta Paralela (Somente Leitura):** lê histórias/bugs/sprints no Jira (via MCP), documentos locais/OpenAPI, prompt do usuário e repositórios de código/testes.
2. **Fase 0.5 — Clarificação:** se faltarem URL, ambiente, autenticação, critérios de aceite ou stack de automação, o coordenador **faz perguntas** antes de planejar.
3. **🚦 Gate 1 — Aprovação do Plano (`GO / NO-GO`):** apresenta a topologia do swarm, skills por worker, arquivos esperados e riscos. **Para** até receber seu `GO`.
4. **Fase 2 — Swarm Paralelo de Design (Não Destrutivo):** workers paralelos com propriedade exclusiva de arquivos geram os artefatos Markdown em `./output/` e rascunhos/planos sem executar mutações ao vivo.
5. **🚦 Gate 2 — Manifesto de Execução & Alterações (`GO / NO-GO`):** lista exatamente quais arquivos serão criados/modificados nos repositórios, quais comandos/browsers/ambientes serão rodados e eventuais ações no Jira. **Para** até seu segundo `GO` (ou aprovação parcial).
6. **Fase 3 — Execução Paralela & Consolidação:** executa apenas o que foi aprovado (isolado por camada/browser/worktree), realiza triagem automática (`root-cause-analysis` + `bug-reporting`) se houver falhas e consolida o relatório final.

> **Regra de Idioma:** A comunicação com você (perguntas, planos, Gates 1/2 e resumos) é feita no **seu idioma**, enquanto os entregáveis das skills que exigem inglês permanecem em **inglês**.

---

## 2. Instalação e Execução da Interface TUI

### 2.1 Pré-requisitos

- Python 3.10+ (validado em Python 3.14)
- Ao menos um CLI de agente instalado no `PATH`: `agy` (Antigravity, padrão), `opencode`, `claude` ou `gemini`
- Dependências da TUI instaladas em `.venv` (caso ainda não existam):

```bash
python3 -m venv .venv
.venv/bin/pip install textual pytest
```

### 2.2 Iniciar a TUI

Na raiz do repositório:

```bash
./qa-tui
```

Ou diretamente via módulo Python:

```bash
.venv/bin/python -m tui
```

---

## 3. Usando a Interface TUI Passo a Passo

### Aba 1 — Contexto & Chat (`F1`)

Permite informar o contexto de duas formas sincronizadas:

1. **Formulário Estruturado** (expansível/recolhível):
   - **Backend CLI:** `agy` (Antigravity), `opencode`, `claude`, `gemini`
   - **Ambiente:** `local`, `staging`, `production`
   - **Stack de Automação:** `auto`, `playwright-ts`, `robot-framework`, `maestro`, `docs-only`
   - **Modo:** `accept-edits`, `plan`, `auto`
   - **Campos:** `Jira Key / Sprint`, `Repositório Alvo`, `Documento / OpenAPI`, `URL Alvo`, `Modelo (opcional)` e `Objetivo / Prompt Inicial`
2. **Chat com Comandos `/slash`:**
   - `/jira <KEY_OU_SPRINT>` — define Jira Key ou Sprint
   - `/repo <CAMINHO>` — define o repositório de código/testes alvo
   - `/doc <CAMINHO>` — define documento, spec ou OpenAPI
   - `/url <URL>` — define URL base da aplicação
   - `/env <local|staging|production>` — define ambiente
   - `/stack <auto|playwright-ts|robot-framework|maestro|docs-only>` — define stack
   - `/backend <agy|opencode|claude|gemini>` — troca o CLI executor
   - `/mode <plan|accept-edits|auto>` — define modo de permissão
   - `/attach <CAMINHO>` — anexa arquivo extra ao contexto
   - `/start` — inicia o Swarm com o contexto atual
   - `/go` — aprova o Gate atual
   - `/nogo` — rejeita o Gate atual
   - `/revise <TEXTO>` — envia pedido de revisão ao Gate atual
   - `/clear` — limpa prompt e anexos
   - `/help` — exibe ajuda na conversa

Clique em **▶ Iniciar Swarm** (ou envie `/start`) para iniciar a **Fase 0**. Se o coordenador fizer perguntas na **Fase 0.5**, responda normalmente na barra de chat inferior — a sessão mantém continuidade via `--conversation` (`agy`), `--session` (`opencode`) ou `--resume` (`claude`).

---

### Aba 2 — Monitor Swarm (`F2`)

Acompanhe em tempo real:
- **Tabela de Workers:** Worker/Role, Squad, Skill detectada, Status (`RUNNING` / `DONE`), Horário de início e Arquivo/Detalhe em edição.
- **Log de Eventos & Ferramentas:** stream ao vivo de chamadas de subagentes (`invoke_subagent`, `run_workflow`, `Agent`), ferramentas de arquivo (`write_file`, `edit_file`) e comandos executados.

---

### Aba 3 — Revisão, Diffs & Gates (`F3`)

Centraliza toda a inspeção antes de aprovar qualquer Gate:

- **Banner de Gate:** destaca quando **Gate 1 (Plano)** ou **Gate 2 (Manifesto de Execução & Alterações)** está aguardando decisão.
- **Painel Esquerdo (`Arquivos Alterados / Gerados`):** lista automaticamente alterações Git (`modified`, `created`, `untracked`) no workspace principal **e** no repositório alvo informado, além dos arquivos gerados em `./output/` e `./Artifacts/`.
- **Painel Direito (3 sub-abas):**
  - **Diff Unificado:** diff sintático colorido (inclusive para arquivos novos/não rastreados).
  - **Preview Arquivo:** renderização em Markdown ou bloco de código com syntax highlight.
  - **Texto do Gate / Plano:** texto completo do plano (Gate 1) ou manifesto (Gate 2) apresentado pelo coordenador.
- **Revisões e Edição Manual:**
  - Use **`[F9]` (Abrir Editor Externo)** para editar qualquer arquivo no `$VISUAL` / `$EDITOR` (suporta editores de terminal como `nvim`/`vim`/`nano` suspendendo a TUI com segurança, ou editores GUI como `code`).
  - Use **`[F5]`** para recarregar diffs após editar.
  - Digite ajustes no campo de revisão inferior e clique em **Enviar Revisão** (ou **`[F7]`**): o feedback é enviado mantendo a mesma conversa para o coordenador ajustar o plano ou os artefatos.
- **Decisão Final do Gate:**
  - **`[F6]` GO (Aprovar):** avança da Fase 1→2 (Gate 1) ou da Fase 2→3 (Gate 2).
  - **`[F8]` NO-GO (Rejeitar):** interrompe o avanço sem executar mutações/automações.

---

### Aba 4 — Histórico & Skills (`F4`)

- **Sessões Salvas (`.qa-tui/sessions/`):** recarregue sessões anteriores com contexto, histórico de mensagens e `conversation_id`.
- **Catálogo de Skills:** visualize o `SKILL.md` completo das 14 skills registradas (`skills/` + `qa-swarm-orchestrator`).

---

## 4. Resumo dos Atalhos de Teclado

| Atalho | Ação |
| :--- | :--- |
| `F1` | Aba 1 — Contexto & Chat |
| `F2` | Aba 2 — Monitor Swarm |
| `F3` | Aba 3 — Revisão, Diffs & Gates |
| `F4` | Aba 4 — Histórico & Skills |
| `F5` | Atualizar diffs e lista de arquivos |
| `F6` | Aprovar Gate atual (`GO`) |
| `F7` | Focar campo de revisão |
| `F8` | Rejeitar Gate atual (`NO-GO`) |
| `F9` | Abrir arquivo selecionado no editor externo |
| `Ctrl+Q` | Sair da TUI |

---

## 5. Uso Direto Sem TUI (CLI / IDE)

Você também pode usar o agente diretamente pelo `agy`, `opencode`, `claude` ou `gemini` dentro do diretório do repositório:
- O arquivo [`AGENTS.md`](../AGENTS.md) ativa automaticamente o protocolo do **QA Swarm Coordinator**.
- No Antigravity, `.agents/skills.json` expõe todas as 13 skills de `skills/` e `.agents/skills/qa-swarm-orchestrator/SKILL.md` fornece o orquestrador pronto para descoberta automática.

---

## 6. Testes da TUI

Para validar os componentes da TUI (parser `/slash`, adaptadores de CLI, detector de fases, coleta de diffs, persistência de sessão e smoke test Textual):

```bash
.venv/bin/python -m pytest -v tests/test_tui.py
```
