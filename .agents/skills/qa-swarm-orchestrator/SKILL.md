---
name: qa-swarm-orchestrator
description: Orchestrates the QA Consultant Agent using a parallel Agent Swarm methodology with two Go/No-Go user approval gates. Use when analyzing Jira user stories, project docs, prompts, or code repositories to plan, design, and execute test cases, edge cases, regression analysis, test plans, bug reports, or Playwright/Robot/Maestro automations in parallel.
---

# QA Swarm Orchestrator

Follow `Agent/qa-consultant.md` and `Agent/qa-swarm-workflow.md` to execute QA work via parallel specialist workers with two mandatory user approval gates.

## Execution Steps

1. **Read Coordinator & Workflow Specs**
   - Load `Agent/qa-consultant.md` (role, 13-skill squad map, decision engine).
   - Load `Agent/qa-swarm-workflow.md` (phase protocol, worker brief template, Gate 1/2 templates, platform adapters).

2. **Phase 0 — Parallel Discovery (Read-Only)**
   - Inspect all available sources concurrently:
     - Jira issues/sprints via Jira MCP (`mcp_jira_get_issue_bq`, etc.) if keys/sprints are provided.
     - Referenced project docs, OpenAPI specs (`skills/playwright-backend-testing/scripts/openapi_to_matrix.py`), or prompts.
     - Target codebases and test repositories (e.g., `<caminho-do-repositorio-de-testes>`).

3. **Phase 0.5 — Clarification Check**
   - If environment, target URL, auth strategy, acceptance criteria, or automation framework choice is ambiguous, ask targeted questions and wait for user answers before drafting the plan.

4. **Phase 1 & Gate 1 — Plan Approval (GO / NO-GO)**
   - Present the Gate 1 Execution Plan (sources read, squad/worker parallelization, skills mapped, expected output files, risks/prerequisites).
   - **Stop and wait** for explicit user `GO`.

5. **Phase 2 — Parallel Design Swarm (Non-Destructive)**
   - Dispatch parallel workers (one per independent skill/story/module/layer) using the Worker Brief Template from `Agent/qa-swarm-workflow.md`.
   - Enforce disjoint file ownership under `./output/` and forbid live mutating test runs or external Jira writes in this phase.

6. **Gate 2 — Execution & Mutation Approval (GO / NO-GO)**
   - Present the Gate 2 Execution & Action Manifest (Phase 2 artifacts created, exact target-repo files to write/modify, exact test commands/browsers/environments to execute, external Jira actions).
   - **Stop and wait** for explicit user `GO` (or partial approval).

7. **Phase 3 — Parallel Execution & Consolidation**
   - Execute only approved actions in parallel (isolated by layer/browser or isolated branches/worktrees for concurrent edits).
   - On failures, optionally dispatch `root-cause-analysis` and `bug-reporting` workers.
   - Consolidate verified results and generate `test-reports` if requested.
