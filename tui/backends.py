"""Multi-backend CLI adapters and stream parsers for the QA Swarm TUI."""

from __future__ import annotations

import asyncio
import json
import re
import shutil
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator, Literal

from .models import BackendName, ContextSpec, PhaseName

EventKind = Literal["text", "tool_call", "subagent", "session_id", "warning", "error", "done"]
STREAM_READ_LIMIT = 10 * 1024 * 1024  # 10 MiB per NDJSON line


@dataclass
class StreamEvent:
    """Normalized event emitted by any CLI backend."""

    kind: EventKind
    text: str = ""
    tool_name: str = ""
    worker_id: str = ""
    worker_role: str = ""
    worker_skill: str = "-"
    worker_status: str = ""
    output_file: str = ""
    session_id: str = ""
    is_delta: bool = False
    is_final_text: bool = False
    duration_seconds: float | None = None
    token_total: int | None = None
    raw: dict = field(default_factory=dict)


def build_initial_prompt(ctx: ContextSpec, workspace_root: Path) -> str:
    """Build the Coordinator intake prompt combining ContextSpec and Swarm rules."""
    lines = [
        "Atue como o **QA Consultant Swarm Coordinator** conforme definido em:",
        f"- {workspace_root / 'Agent' / 'qa-consultant.md'}",
        f"- {workspace_root / 'Agent' / 'qa-swarm-workflow.md'}",
        "",
        "Siga rigorosamente o protocolo de 2 Gates (Gate 1: Plano GO/NO-GO; Gate 2: Manifesto de Execução & Alterações GO/NO-GO).",
        "Comunique-se comigo em Português, mantendo em Inglês os entregáveis das skills que exigem Inglês.",
        "",
        "## Contexto Fornecido pelo Usuário",
    ]
    if ctx.jira_key.strip():
        lines.append(f"- **Jira Key / Sprint:** {ctx.jira_key.strip()}")
    if ctx.repo_path.strip():
        lines.append(f"- **Repositório / Projeto Alvo:** {ctx.repo_path.strip()}")
    if ctx.docs_path.strip():
        lines.append(f"- **Documento / Spec / OpenAPI:** {ctx.docs_path.strip()}")
    if ctx.target_url.strip():
        lines.append(f"- **URL Alvo:** {ctx.target_url.strip()}")
    lines.append(f"- **Ambiente:** {ctx.environment}")
    lines.append(f"- **Stack de Automação Preferida:** {ctx.stack}")
    if ctx.attachments:
        lines.append("- **Anexos Adicionais:** " + ", ".join(ctx.attachments))
    if ctx.prompt.strip():
        lines.extend(["", "### Descrição / Objetivo", ctx.prompt.strip()])

    lines.extend(
        [
            "",
            "### Instrução Inicial",
            "1. Execute a **Fase 0 (Descoberta em paralelo, somente leitura)** nas fontes informadas.",
            "2. Se houver qualquer dúvida ou ambiguidade crítica (**Fase 0.5**), faça perguntas objetivas e aguarde minhas respostas.",
            "3. Caso o contexto esteja claro, apresente o **Plano de Execução do Swarm (GATE 1)** exatamente no formato do runbook e **PARE** aguardando meu `GO` ou `NO-GO`.",
        ]
    )
    return "\n".join(lines)


def detect_phase_from_output(text: str, current_phase: PhaseName) -> PhaseName:
    """Infer swarm phase transitions from Coordinator output."""
    lower = text.lower()
    has_gate_prompt = any(
        marker in lower for marker in ("go / no-go", "go/no-go", "aguardando go", "aguardando seu go")
    )
    is_gate1 = bool(re.search(r"(?:^|\n)#+\s*.*(?:gate\s*1|plano de execu)", lower)) or (
        bool(re.search(r"gate\s*1|plano de execu", lower)) and has_gate_prompt
    )
    is_gate2 = bool(re.search(r"(?:^|\n)#+\s*.*(?:gate\s*2|manifesto de execu)", lower)) or (
        bool(re.search(r"gate\s*2|manifesto de execu", lower))
        and (current_phase in ("phase2", "gate2", "phase3") or has_gate_prompt)
    )

    if is_gate1 and current_phase in ("discovery", "clarification", "gate1"):
        if not re.search(r"(?:^|\n)#+\s*.*manifesto de execu", lower):
            return "gate1"
    if is_gate2:
        return "gate2"
    if is_gate1:
        return "gate1"
    if current_phase in ("discovery", "phase2", "phase3") and "?" in text:
        if any(
            k in lower
            for k in (
                "dúvida",
                "duvida",
                "esclarec",
                "informe",
                "qual ambiente",
                "qual url",
                "antes de planejar",
                "preciso saber",
                "poderia confirmar",
                "confirme",
            )
        ):
            return "clarification"
    return current_phase


def _extract_error_message(obj: Any) -> str:
    """Extract a clean human-readable message from strings, dicts, or nested payloads."""
    if isinstance(obj, str):
        return obj.strip()
    if isinstance(obj, list):
        parts = [_extract_error_message(item) for item in obj]
        return "; ".join(p for p in parts if p)
    if isinstance(obj, dict):
        for key in ("message", "msg", "detail", "reason", "error"):
            val = obj.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
            if isinstance(val, (dict, list)):
                nested = _extract_error_message(val)
                if nested:
                    return nested
        data = obj.get("data")
        if isinstance(data, (dict, str)):
            nested = _extract_error_message(data)
            if nested:
                return nested
        return json.dumps(obj, ensure_ascii=False)
    return str(obj).strip()


def _extract_session_id(payload: dict) -> str:
    """Find conversation/session IDs across top-level and nested CLI payload formats."""
    for container in (
        payload,
        payload.get("step_update"),
        payload.get("result"),
        payload.get("part"),
    ):
        if not isinstance(container, dict):
            continue
        for key in ("conversation_id", "conversationId", "session_id", "sessionID", "sessionId"):
            val = container.get(key)
            if isinstance(val, str) and val:
                return val
    return ""


def _guess_skill_from_text(text: str) -> str:
    known_skills = [
        "test-case-creation",
        "edge-case-generation",
        "test-planning",
        "test-coverage-optimization",
        "regression-analysis",
        "exploratory-testing",
        "root-cause-analysis",
        "bug-reporting",
        "test-reports",
        "playwright-frontend-testing",
        "playwright-backend-testing",
        "robot-framework-playwright-automation",
        "maestro-automation",
    ]
    for skill in known_skills:
        if skill in text:
            return skill
    return "-"


def _has_opencode_agent(workspace_root: Path, agent_name: str) -> bool:
    """Return True if the workspace explicitly defines the named OpenCode agent."""
    candidates = (
        workspace_root / ".opencode" / "agent" / f"{agent_name}.md",
        workspace_root / ".opencode" / "agents" / f"{agent_name}.md",
    )
    if any(p.is_file() for p in candidates):
        return True
    config_file = workspace_root / "opencode.json"
    if config_file.is_file():
        try:
            data = json.loads(config_file.read_text(encoding="utf-8"))
            agents = data.get("agent") or data.get("agents") or {}
            return isinstance(agents, dict) and agent_name in agents
        except (OSError, ValueError):
            return False
    return False


class BackendAdapter(ABC):
    """Base adapter for spawning a QA Coordinator CLI process."""

    name: BackendName
    binary: str

    def is_available(self) -> bool:
        return shutil.which(self.binary) is not None

    @abstractmethod
    def build_command(
        self,
        prompt: str,
        ctx: ContextSpec,
        workspace_root: Path,
        conversation_id: str = "",
    ) -> list[str]:
        """Build the non-interactive CLI invocation command."""

    def parse_line(self, line: str) -> list[StreamEvent]:
        """Parse a single stdout line (NDJSON or plain text) into StreamEvents."""
        stripped = line.strip()
        if not stripped:
            return []

        if not stripped.startswith("{"):
            return [StreamEvent(kind="text", text=line.rstrip("\n"))]

        try:
            payload = json.loads(stripped)
        except ValueError:
            return [StreamEvent(kind="text", text=line.rstrip("\n"))]

        if not isinstance(payload, dict):
            return [StreamEvent(kind="text", text=line.rstrip("\n"))]

        return self._parse_json_payload(payload)

    def _parse_json_payload(self, payload: dict) -> list[StreamEvent]:
        events: list[StreamEvent] = []

        sid = _extract_session_id(payload)
        if sid:
            events.append(StreamEvent(kind="session_id", session_id=sid, raw=payload))

        ev_name = str(payload.get("event", "")).lower()
        ev_type = str(payload.get("type", ev_name)).lower()

        # 1. Antigravity CLI (`agy --output-format stream-json`) schema
        if ev_name == "step_update" and isinstance(payload.get("step_update"), dict):
            events.extend(self._parse_agy_step_update(payload["step_update"], payload))
            return events
        if ev_name == "result" and isinstance(payload.get("result"), dict):
            events.extend(self._parse_agy_result(payload["result"], payload))
            return events
        if ev_name == "init":
            return events

        # 2. OpenCode CLI (`opencode run --format json`) schema
        part = payload.get("part")
        if isinstance(part, dict):
            if ev_type == "text" and isinstance(part.get("text"), str) and part["text"]:
                events.append(StreamEvent(kind="text", text=part["text"], raw=payload))
                return events
            if ev_type == "tool_use" and part.get("type") == "tool":
                events.extend(self._parse_opencode_tool(part, payload))
                return events
            if ev_type in ("step_start", "step_finish"):
                usage = part.get("tokens") if isinstance(part.get("tokens"), dict) else {}
                total = _sum_opencode_tokens(usage)
                if ev_type == "step_finish" and total:
                    events.append(StreamEvent(kind="text", text="", token_total=total, raw=payload))
                return events

        # 3. Claude / Gemini / Generic NDJSON schema
        if ev_type in ("error", "failed") or payload.get("is_error") is True:
            err_msg = _extract_error_message(payload.get("error") or payload.get("message") or payload)
            events.append(StreamEvent(kind="error", text=err_msg, raw=payload))
            return events

        text_candidates: list[str] = []
        is_delta = payload.get("delta") is True
        for k in ("text", "delta", "content", "result", "message", "output", "response"):
            v = payload.get(k)
            if isinstance(v, str) and v:
                text_candidates.append(v)
            elif isinstance(v, dict):
                self._collect_from_nested_dict(v, text_candidates, events)
            elif isinstance(v, list):
                self._collect_from_content_list(v, text_candidates, events)

        if "tool" in ev_type or payload.get("tool_name") or payload.get("tool"):
            events.extend(self._extract_tool_event(payload))

        if text_candidates and ev_type not in ("tool_result",):
            events.append(
                StreamEvent(
                    kind="text",
                    text="\n".join(text_candidates),
                    is_delta=is_delta,
                    is_final_text=(ev_type == "result"),
                    raw=payload,
                )
            )

        return events

    def _collect_from_nested_dict(
        self, obj: dict, text_candidates: list[str], events: list[StreamEvent]
    ) -> None:
        for sub_k in ("text", "content", "response"):
            sv = obj.get(sub_k)
            if isinstance(sv, str) and sv:
                text_candidates.append(sv)
            elif isinstance(sv, list):
                self._collect_from_content_list(sv, text_candidates, events)

    def _collect_from_content_list(
        self, items: list, text_candidates: list[str], events: list[StreamEvent]
    ) -> None:
        for item in items:
            if not isinstance(item, dict):
                continue
            if item.get("type") == "text" and isinstance(item.get("text"), str) and item["text"]:
                text_candidates.append(item["text"])
            elif item.get("type") in ("tool_use", "tool_call"):
                events.extend(self._extract_tool_event(item))

    def _parse_agy_step_update(self, step: dict, payload: dict) -> list[StreamEvent]:
        events: list[StreamEvent] = []
        step_type = str(step.get("step_type", "")).lower()
        state = str(step.get("state", "")).upper()

        if step_type == "agent_response":
            delta = step.get("text_delta")
            if isinstance(delta, str) and delta:
                events.append(StreamEvent(kind="text", text=delta, is_delta=True, raw=payload))
            return events

        if step_type == "tool":
            tool_info = step.get("tool_info") if isinstance(step.get("tool_info"), dict) else {}
            tool_name = str(step.get("tool_name") or tool_info.get("name") or "tool")
            params = tool_info.get("parameters") if isinstance(tool_info.get("parameters"), dict) else {}
            step_idx = step.get("step_index")
            item = {
                "id": f"step-{step_idx}" if step_idx is not None else tool_name,
                "tool_name": tool_name,
                "parameters": params,
            }
            duration = step.get("duration_seconds")
            duration_val = float(duration) if isinstance(duration, (int, float)) else None
            err_obj = tool_info.get("error")

            if state == "ERROR":
                err_msg = _extract_error_message(err_obj) if err_obj else "Erro ao executar ferramenta"
                built = self._extract_tool_event(item, worker_status="failed", state_label="✖")
                events.extend(built)
                events.append(
                    StreamEvent(
                        kind="warning",
                        text=f"Ferramenta '{tool_name}' falhou: {err_msg}",
                        tool_name=tool_name,
                        raw=payload,
                    )
                )
            elif state == "DONE":
                events.extend(
                    self._extract_tool_event(
                        item,
                        worker_status="done",
                        state_label="✔",
                        duration_seconds=duration_val,
                    )
                )
            else:
                events.extend(self._extract_tool_event(item, worker_status="running", state_label="▶"))
        return events

    def _parse_agy_result(self, res: dict, payload: dict) -> list[StreamEvent]:
        events: list[StreamEvent] = []
        status = str(res.get("status", "")).upper()
        response = res.get("response")
        duration = res.get("duration_seconds")
        duration_val = float(duration) if isinstance(duration, (int, float)) else None
        usage = res.get("usage") if isinstance(res.get("usage"), dict) else {}
        total_tokens = usage.get("total_tokens")
        token_val = int(total_tokens) if isinstance(total_tokens, (int, float)) else None

        denied = res.get("denied_actions") or []
        if isinstance(denied, list) and denied:
            names = [
                str(d.get("display_name") or d.get("action") or d)
                if isinstance(d, dict)
                else str(d)
                for d in denied
            ]
            denied_str = ", ".join(names)
            has_response = isinstance(response, str) and bool(response.strip())
            msg = (
                f"Permissões bloqueadas em modo headless pelo 'agy' ({denied_str}). "
                "Configure 'permissions.allow' no settings.json ou revise as permissões para executar essas ferramentas."
            )
            events.append(
                StreamEvent(
                    kind="warning" if has_response else "error",
                    text=msg,
                    raw=payload,
                )
            )

        if status in ("ERROR", "FAILED"):
            err_msg = _extract_error_message(res.get("error") or res)
            events.append(StreamEvent(kind="error", text=err_msg, raw=payload))

        if isinstance(response, str) and response.strip():
            events.append(
                StreamEvent(
                    kind="text",
                    text=response,
                    is_final_text=True,
                    duration_seconds=duration_val,
                    token_total=token_val,
                    raw=payload,
                )
            )
        elif duration_val is not None or token_val is not None:
            events.append(
                StreamEvent(
                    kind="text",
                    text="",
                    is_final_text=True,
                    duration_seconds=duration_val,
                    token_total=token_val,
                    raw=payload,
                )
            )
        return events

    def _parse_opencode_tool(self, part: dict, payload: dict) -> list[StreamEvent]:
        tool_name = str(part.get("tool") or "tool")
        state_obj = part.get("state") if isinstance(part.get("state"), dict) else {}
        args = state_obj.get("input") if isinstance(state_obj.get("input"), dict) else {}
        status = str(state_obj.get("status", "")).lower()
        item = {
            "id": str(part.get("id") or part.get("partID") or tool_name),
            "tool_name": tool_name,
            "input": args,
        }
        if status == "error":
            err_msg = _extract_error_message(state_obj.get("error") or "Erro na ferramenta")
            events = self._extract_tool_event(item, worker_status="failed", state_label="✖")
            events.append(
                StreamEvent(
                    kind="warning",
                    text=f"Ferramenta '{tool_name}' falhou: {err_msg}",
                    tool_name=tool_name,
                    raw=payload,
                )
            )
            return events
        w_status = "done" if status == "completed" else "running"
        label = "✔" if status == "completed" else "▶"
        return self._extract_tool_event(item, worker_status=w_status, state_label=label)

    def _extract_tool_event(
        self,
        item: dict,
        worker_status: str = "running",
        state_label: str = "",
        duration_seconds: float | None = None,
    ) -> list[StreamEvent]:
        tool_name = str(
            item.get("tool_name")
            or item.get("name")
            or (item.get("tool") if isinstance(item.get("tool"), str) else "")
            or "tool"
        )
        args = (
            item.get("input")
            or item.get("args")
            or item.get("arguments")
            or item.get("parameters")
            or {}
        )
        if not isinstance(args, dict):
            args = {}

        prefix = f"{state_label} " if state_label else ""
        dur_suffix = f" ({duration_seconds:.1f}s)" if duration_seconds is not None else ""

        lower_tool = tool_name.lower()
        if any(k in lower_tool for k in ("subagent", "agent", "swarm", "workflow", "task")):
            role = str(
                args.get("Role")
                or args.get("role")
                or args.get("description")
                or args.get("Description")
                or args.get("name")
                or tool_name
            )
            skill = _guess_skill_from_text(json.dumps(args, ensure_ascii=False))
            return [
                StreamEvent(
                    kind="subagent",
                    tool_name=tool_name,
                    worker_id=str(item.get("id") or role),
                    worker_role=role,
                    worker_skill=skill,
                    worker_status=worker_status,
                    duration_seconds=duration_seconds,
                    text=f"{prefix}[Worker] {role} ({tool_name}){dur_suffix}",
                    raw=item,
                )
            ]

        target_file = str(
            args.get("Path")
            or args.get("path")
            or args.get("file_path")
            or args.get("TargetFile")
            or args.get("CommandLine")
            or args.get("command")
            or ""
        )
        if len(target_file) > 80:
            target_file = target_file[:77] + "..."
        return [
            StreamEvent(
                kind="tool_call",
                tool_name=tool_name,
                output_file=target_file,
                duration_seconds=duration_seconds,
                text=f"{prefix}[Tool] {tool_name}" + (f" -> {target_file}" if target_file else "") + dur_suffix,
                raw=item,
            )
        ]


def _sum_opencode_tokens(usage: dict) -> int | None:
    if not usage:
        return None
    total = 0
    found = False
    for key in ("input", "output", "reasoning"):
        val = usage.get(key)
        if isinstance(val, (int, float)):
            total += int(val)
            found = True
    return total if found else None


class AgyAdapter(BackendAdapter):
    """Adapter for Antigravity CLI (`agy`)."""

    name: BackendName = "agy"
    binary = "agy"

    def build_command(
        self,
        prompt: str,
        ctx: ContextSpec,
        workspace_root: Path,
        conversation_id: str = "",
    ) -> list[str]:
        cmd = [
            self.binary,
            "-p",
            prompt,
            "--output-format",
            "stream-json",
            "--mode",
            ctx.mode or "accept-edits",
        ]
        if conversation_id:
            cmd.extend(["--conversation", conversation_id])
        if ctx.model.strip():
            cmd.extend(["--model", ctx.model.strip()])
        if ctx.repo_path.strip():
            repo = Path(ctx.repo_path.strip()).expanduser()
            if repo.exists() and repo.resolve() != workspace_root.resolve():
                cmd.extend(["--add-dir", str(repo)])
        return cmd


class OpenCodeAdapter(BackendAdapter):
    """Adapter for OpenCode CLI (`opencode run`)."""

    name: BackendName = "opencode"
    binary = "opencode"

    def build_command(
        self,
        prompt: str,
        ctx: ContextSpec,
        workspace_root: Path,
        conversation_id: str = "",
    ) -> list[str]:
        cmd = [
            self.binary,
            "run",
            "--format",
            "json",
        ]
        if _has_opencode_agent(workspace_root, "qa-consultant"):
            cmd.extend(["--agent", "qa-consultant"])
        if conversation_id:
            cmd.extend(["--session", conversation_id])
        if ctx.model.strip():
            cmd.extend(["--model", ctx.model.strip()])
        if ctx.mode == "auto":
            cmd.append("--auto")
        cmd.append(prompt)
        return cmd


class ClaudeAdapter(BackendAdapter):
    """Adapter for Claude Code CLI (`claude`)."""

    name: BackendName = "claude"
    binary = "claude"

    def build_command(
        self,
        prompt: str,
        ctx: ContextSpec,
        workspace_root: Path,
        conversation_id: str = "",
    ) -> list[str]:
        cmd = [
            self.binary,
            "-p",
            prompt,
            "--output-format",
            "stream-json",
            "--verbose",
        ]
        if conversation_id:
            cmd.extend(["--resume", conversation_id])
        if ctx.model.strip():
            cmd.extend(["--model", ctx.model.strip()])
        if ctx.repo_path.strip():
            repo = Path(ctx.repo_path.strip()).expanduser()
            if repo.exists():
                cmd.extend(["--add-dir", str(repo)])
        return cmd


class GeminiAdapter(BackendAdapter):
    """Adapter for Gemini CLI (`gemini`)."""

    name: BackendName = "gemini"
    binary = "gemini"

    def build_command(
        self,
        prompt: str,
        ctx: ContextSpec,
        workspace_root: Path,
        conversation_id: str = "",
    ) -> list[str]:
        cmd = [self.binary, "-p", prompt, "--output-format", "stream-json"]
        if ctx.model.strip():
            cmd.extend(["--model", ctx.model.strip()])
        return cmd


ADAPTERS: dict[BackendName, BackendAdapter] = {
    "agy": AgyAdapter(),
    "opencode": OpenCodeAdapter(),
    "claude": ClaudeAdapter(),
    "gemini": GeminiAdapter(),
}


def get_adapter(name: BackendName) -> BackendAdapter:
    return ADAPTERS[name]


def available_backends() -> list[BackendName]:
    """Return all backend names whose CLI binary is currently available on PATH."""
    return [name for name, adapter in ADAPTERS.items() if adapter.is_available()]


async def _read_line_safe(stream: asyncio.StreamReader) -> bytes:
    """Read a line from StreamReader, recovering gracefully on oversized NDJSON lines."""
    try:
        return await stream.readline()
    except ValueError:
        # Line exceeded StreamReader limit; drain until newline or EOF to avoid crashing the stream
        chunks: list[bytes] = []
        while True:
            try:
                chunk = await stream.readuntil(b"\n")
                chunks.append(chunk)
                break
            except asyncio.LimitOverrunError as exc:
                chunks.append(await stream.readexactly(exc.consumed))
            except asyncio.IncompleteReadError as exc:
                chunks.append(exc.partial)
                break
        return b"".join(chunks)


def _format_stderr_text(raw_stderr: str) -> str:
    """Clean JSON or plain-text stderr lines into a concise readable string."""
    lines: list[str] = []
    for raw in raw_stderr.splitlines():
        stripped = raw.strip()
        if not stripped:
            continue
        if stripped.startswith("{"):
            try:
                data = json.loads(stripped)
                if isinstance(data, dict):
                    extracted = _extract_error_message(data)
                    if extracted:
                        lines.append(extracted)
                        continue
            except ValueError:
                pass
        lines.append(stripped)
    return "\n".join(lines)


async def stream_backend_turn(
    adapter: BackendAdapter,
    prompt: str,
    ctx: ContextSpec,
    workspace_root: Path,
    conversation_id: str = "",
    process_holder: list[asyncio.subprocess.Process] | None = None,
) -> AsyncIterator[StreamEvent]:
    """Execute one non-interactive backend turn and yield normalized StreamEvents."""
    if not adapter.is_available():
        avail = available_backends()
        avail_hint = f" Backends disponíveis: {', '.join(avail)}." if avail else " Nenhum backend CLI encontrado no PATH."
        yield StreamEvent(
            kind="error",
            text=f"CLI '{adapter.binary}' não encontrado no PATH. Selecione outro backend ou instale '{adapter.binary}'.{avail_hint}",
        )
        yield StreamEvent(kind="done")
        return

    cmd = adapter.build_command(prompt, ctx, workspace_root, conversation_id)
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(workspace_root),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            limit=STREAM_READ_LIMIT,
        )
    except OSError as exc:
        yield StreamEvent(
            kind="error",
            text=f"Falha ao iniciar o processo '{adapter.binary}': {exc}",
        )
        yield StreamEvent(kind="done")
        return

    if process_holder is not None:
        process_holder.append(proc)

    assert proc.stdout is not None
    assert proc.stderr is not None

    stderr_task = asyncio.create_task(proc.stderr.read())
    emitted_text = False
    emitted_error = False
    last_duration: float | None = None
    last_tokens: int | None = None

    try:
        while True:
            raw_line = await _read_line_safe(proc.stdout)
            if not raw_line:
                break
            line = raw_line.decode("utf-8", errors="replace")
            for ev in adapter.parse_line(line):
                if ev.duration_seconds is not None:
                    last_duration = ev.duration_seconds
                if ev.token_total is not None:
                    last_tokens = ev.token_total
                if ev.kind == "text" and ev.text.strip():
                    emitted_text = True
                elif ev.kind == "error":
                    emitted_error = True
                yield ev
    except asyncio.CancelledError:
        stderr_task.cancel()
        if proc.returncode is None:
            proc.terminate()
        raise

    stderr_bytes = await stderr_task
    rc = await proc.wait()
    stderr_text = _format_stderr_text(stderr_bytes.decode("utf-8", errors="replace"))

    if rc != 0:
        if stderr_text:
            yield StreamEvent(
                kind="error",
                text=f"{stderr_text} (código {rc})",
            )
        elif not emitted_error:
            yield StreamEvent(
                kind="error",
                text=f"Processo '{adapter.binary}' finalizou com código {rc}.",
            )
    elif stderr_text:
        yield StreamEvent(
            kind="warning",
            text=stderr_text,
        )

    yield StreamEvent(
        kind="done",
        duration_seconds=last_duration,
        token_total=last_tokens,
    )
