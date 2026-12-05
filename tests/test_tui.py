"""Automated tests for the QA Consultant Swarm TUI."""

from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path

from textual.widgets import Input, Select, TabbedContent

from tui.app import QASwarmApp
from tui.backends import (
    AgyAdapter,
    ClaudeAdapter,
    GeminiAdapter,
    OpenCodeAdapter,
    build_initial_prompt,
    detect_phase_from_output,
)
from tui.models import ChatMessage, ContextSpec
from tui.slash_commands import parse_slash_command
from tui.storage import SessionStore
from tui.workspace_inspector import collect_changes


def test_slash_commands_update_context_and_actions() -> None:
    ctx = ContextSpec()

    assert parse_slash_command("/jira PROJ-777", ctx).action == "updated_context"
    assert ctx.jira_key == "PROJ-777"

    assert parse_slash_command("/repo /tmp/my-app", ctx).action == "updated_context"
    assert ctx.repo_path == "/tmp/my-app"

    assert parse_slash_command("/doc docs/openapi.yaml", ctx).action == "updated_context"
    assert ctx.docs_path == "docs/openapi.yaml"

    assert parse_slash_command("/url http://localhost:8080", ctx).action == "updated_context"
    assert ctx.target_url == "http://localhost:8080"

    assert parse_slash_command("/env staging", ctx).action == "updated_context"
    assert ctx.environment == "staging"

    assert parse_slash_command("/stack robot-framework", ctx).action == "updated_context"
    assert ctx.stack == "robot-framework"

    assert parse_slash_command("/backend opencode", ctx).action == "updated_context"
    assert ctx.backend == "opencode"

    assert parse_slash_command("/attach spec.md", ctx).action == "updated_context"
    assert ctx.attachments == ["spec.md"]

    assert parse_slash_command("/go", ctx).action == "go"
    assert parse_slash_command("/nogo", ctx).action == "nogo"
    rev = parse_slash_command("/revise add negative cases", ctx)
    assert rev.action == "revise"
    assert rev.payload == "add negative cases"

    bad_env = parse_slash_command("/env invalid", ctx)
    assert bad_env.action == "help"

    parse_slash_command("/clear", ctx)
    assert ctx.attachments == []


def test_backend_command_building_and_stream_parsing(tmp_path: Path) -> None:
    repo = tmp_path / "target_repo"
    repo.mkdir()
    ctx = ContextSpec(jira_key="QA-10", repo_path=str(repo), mode="plan", model="gemini-pro")

    agy_cmd = AgyAdapter().build_command("hello", ctx, tmp_path, conversation_id="conv-123")
    assert "agy" in agy_cmd[0]
    assert "--conversation" in agy_cmd and "conv-123" in agy_cmd
    assert "--add-dir" in agy_cmd and str(repo) in agy_cmd
    assert "--mode" in agy_cmd and "plan" in agy_cmd

    oc_cmd = OpenCodeAdapter().build_command("hello", ctx, tmp_path, conversation_id="sess-9")
    assert oc_cmd[:4] == ["opencode", "run", "--format", "json"]
    assert "--session" in oc_cmd and "sess-9" in oc_cmd

    cl_cmd = ClaudeAdapter().build_command("hello", ctx, tmp_path, conversation_id="cl-1")
    assert "--resume" in cl_cmd and "cl-1" in cl_cmd

    gm_cmd = GeminiAdapter().build_command("hello", ctx, tmp_path)
    assert gm_cmd[:3] == ["gemini", "-p", "hello"]

    adapter = AgyAdapter()
    sub_line = json.dumps(
        {
            "conversation_id": "conv-abc",
            "type": "tool_use",
            "name": "invoke_subagent",
            "input": {"Role": "Edge Case Worker", "Prompt": "Use edge-case-generation skill"},
        }
    )
    events = adapter.parse_line(sub_line)
    kinds = {e.kind for e in events}
    assert "session_id" in kinds
    assert "subagent" in kinds
    sub_ev = next(e for e in events if e.kind == "subagent")
    assert sub_ev.worker_role == "Edge Case Worker"
    assert sub_ev.worker_skill == "edge-case-generation"

    prompt = build_initial_prompt(ctx, tmp_path)
    assert "QA-10" in prompt
    assert "GATE 1" in prompt


def test_detect_phase_from_output() -> None:
    assert detect_phase_from_output("## Plano de Execução do Swarm QA (Gate 1 — Aguardando GO / NO-GO)", "discovery") == "gate1"
    assert detect_phase_from_output("## Manifesto de Execução & Alterações (Gate 2 — Aguardando GO / NO-GO)", "phase2") == "gate2"
    assert detect_phase_from_output("Qual ambiente você deseja testar: local ou staging?", "discovery") == "clarification"


def test_workspace_inspector_collects_git_diffs_and_outputs(tmp_path: Path) -> None:
    subprocess.run(["git", "init", str(tmp_path)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(tmp_path), "config", "user.email", "qa@example.com"], check=True)
    subprocess.run(["git", "-C", str(tmp_path), "config", "user.name", "QA"], check=True)

    tracked = tmp_path / "README.md"
    tracked.write_text("line 1\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(tmp_path), "add", "README.md"], check=True)
    subprocess.run(["git", "-C", str(tmp_path), "commit", "-m", "init"], check=True, capture_output=True)

    tracked.write_text("line 1\nline 2\n", encoding="utf-8")
    out_dir = tmp_path / "output" / "test-cases"
    out_dir.mkdir(parents=True)
    (out_dir / "QA-1.md").write_text("# Test Cases\n", encoding="utf-8")

    changes = collect_changes(tmp_path)
    paths = {c.path for c in changes}
    assert "README.md" in paths
    assert "output/test-cases/QA-1.md" in paths
    readme_change = next(c for c in changes if c.path == "README.md")
    assert "+line 2" in readme_change.diff_text


def test_session_store_round_trip(tmp_path: Path) -> None:
    store = SessionStore(tmp_path)
    rec = store.new_session()
    rec.context.jira_key = "PROJ-42"
    rec.messages.append(ChatMessage(role="user", content="Teste"))
    store.save(rec)

    loaded = store.load(rec.session_id)
    assert loaded.context.jira_key == "PROJ-42"
    assert len(loaded.messages) == 1
    assert len(store.list_sessions()) == 1


def test_textual_app_smoke(tmp_path: Path) -> None:
    # Copy minimal skills structure so skills catalog loads in isolation
    skill_dir = tmp_path / "skills" / "test-case-creation"
    skill_dir.mkdir(parents=True)
    (skill_dir / "SKILL.md").write_text("# Skill: Test Case Creation\n", encoding="utf-8")

    async def _run() -> None:
        app = QASwarmApp(workspace_root=tmp_path)
        async with app.run_test(size=(120, 40)) as pilot:
            # Verify slash command updates structured form input
            chat_input = app.query_one("#chat-input", Input)
            chat_input.focus()
            await pilot.pause()
            chat_input.value = "/jira PROJ-999"
            await pilot.press("enter")
            await pilot.pause()
            assert app.query_one("#inp-jira", Input).value == "PROJ-999"

            # Switch tabs via keybindings (F2-F4 work even with Input focused)
            await pilot.press("f2")
            await pilot.pause()
            assert app.query_one("#main-tabs", TabbedContent).active == "tab-monitor"

            await pilot.press("f3")
            await pilot.pause()
            assert app.query_one("#main-tabs", TabbedContent).active == "tab-review"

            await pilot.press("f4")
            await pilot.pause()
            assert app.query_one("#main-tabs", TabbedContent).active == "tab-history"
            assert "test-case-creation" in app._skill_paths
            assert app.query_one("#sel-skill", Select) is not None

    asyncio.run(_run())
