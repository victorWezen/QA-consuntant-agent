"""Textual TUI application for the QA Consultant Swarm Agent."""

from __future__ import annotations

import asyncio
import os
import subprocess
from pathlib import Path

from rich.panel import Panel
from rich.syntax import Syntax
from rich.text import Text
from textual import on
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Container, Horizontal, Vertical, VerticalScroll
from textual.widgets import (
    Button,
    Collapsible,
    DataTable,
    Footer,
    Header,
    Input,
    Label,
    ListItem,
    ListView,
    Markdown,
    ProgressBar,
    RichLog,
    Select,
    Static,
    TabbedContent,
    TabPane,
    TextArea,
)

from .backends import (
    StreamEvent,
    build_initial_prompt,
    detect_phase_from_output,
    get_adapter,
    stream_backend_turn,
)
from .models import (
    ArtifactChange,
    ChatMessage,
    ContextSpec,
    PHASE_LABELS,
    PHASE_SHORT_LABELS,
    PhaseName,
    SessionRecord,
    WorkerInfo,
    utc_now_iso,
)
from .progress import (
    ProgressSnapshot,
    StageState,
    advance_progress_tracker,
    build_progress_snapshot,
    create_progress_tracker,
)
from .slash_commands import HELP_TEXT, parse_slash_command
from .storage import SessionStore
from .workspace_inspector import collect_changes, is_terminal_editor, resolve_editor_command
import re

class QASwarmApp(App[None]):
    """Interactive TUI for orchestrating, monitoring, and reviewing the QA Swarm."""

    TITLE = "QA Consultant Swarm TUI"
    SUB_TITLE = "Two-Gate Parallel QA Orchestrator"
    CSS_PATH = "styles.tcss"

    BINDINGS = [
        Binding("f1", "switch_tab('tab-context')", "Contexto/Chat", priority=True),
        Binding("f2", "switch_tab('tab-monitor')", "Monitor Swarm", priority=True),
        Binding("f3", "switch_tab('tab-review')", "Revisão/Gates", priority=True),
        Binding("f4", "switch_tab('tab-history')", "Histórico/Skills", priority=True),
        Binding("f5", "refresh_changes", "Atualizar Diffs", priority=True),
        Binding("f6", "approve_gate", "GO", priority=True),
        Binding("f7", "focus_revision", "Revisar", priority=True),
        Binding("f8", "reject_gate", "NO-GO", priority=True),
        Binding("f9", "open_external_editor", "Editor", priority=True),
        Binding("ctrl+q", "quit", "Sair", priority=True),
    ]

    def __init__(self, workspace_root: Path | None = None) -> None:
        super().__init__()
        self.workspace_root = (workspace_root or Path.cwd()).resolve()
        self.store = SessionStore(self.workspace_root)
        self.session: SessionRecord = self.store.new_session()
        self.swarm_workers: dict[str, WorkerInfo] = {}
        self.changes: list[ArtifactChange] = []
        self.selected_change: ArtifactChange | None = None
        self.active_task: asyncio.Task[None] | None = None
        self.active_procs: list[asyncio.subprocess.Process] = []
        self._syncing_form = False
        self._last_gate_text = ""
        self._skill_paths: dict[str, Path] = {}
        self.progress_tracker: ProgressTracker | None = None
        self.progress_snapshot: ProgressSnapshot | None = None

    def compose(self) -> ComposeResult:
        yield Header(show_clock=True)
        with Container(id="status-bar"):
            yield Static("Fase: IDLE", id="pill-phase", classes="status-pill")
            yield Static("Backend: agy", id="pill-backend", classes="status-pill")
            yield Static("Workers: 0", id="pill-workers", classes="status-pill")
            yield Static("Arquivos: 0", id="pill-files", classes="status-pill")
            yield Static("Sessão: nova", id="pill-session", classes="status-pill")

        with Container(id="progress-container"):
            yield ProgressBar(id="progress-bar", total=100, show_eta=False)
            yield Static("Pronto para iniciar o Swarm", id="progress-activity")

        with TabbedContent(id="main-tabs"):
            with TabPane("1. Contexto & Chat", id="tab-context"):
                with Collapsible(title="Formulário de Contexto do Swarm (ou use comandos /slash abaixo)", collapsed=False, id="context-collapsible"):
                    with Horizontal(classes="form-row"):
                        with Vertical(classes="field-col"):
                            yield Label("Backend CLI", classes="field-label")
                            yield Select(
                                [("Antigravity (agy)", "agy"), ("OpenCode", "opencode"), ("Claude Code", "claude"), ("Gemini CLI", "gemini")],
                                value="agy",
                                id="sel-backend",
                            )
                        with Vertical(classes="field-col"):
                            yield Label("Ambiente", classes="field-label")
                            yield Select(
                                [("local", "local"), ("staging", "staging"), ("production", "production")],
                                value="local",
                                id="sel-env",
                            )
                        with Vertical(classes="field-col"):
                            yield Label("Stack de Automação", classes="field-label")
                            yield Select(
                                [
                                    ("Automática (Coordenador decide)", "auto"),
                                    ("Playwright TypeScript", "playwright-ts"),
                                    ("Robot Framework + Playwright", "robot-framework"),
                                    ("Maestro Mobile", "maestro"),
                                    ("Somente Docs / Casos", "docs-only"),
                                ],
                                value="auto",
                                id="sel-stack",
                            )
                        with Vertical(classes="field-col"):
                            yield Label("Modo", classes="field-label")
                            yield Select(
                                [("accept-edits", "accept-edits"), ("plan", "plan"), ("auto", "auto")],
                                value="accept-edits",
                                id="sel-mode",
                            )

                    with Horizontal(classes="form-row"):
                        with Vertical(classes="field-col"):
                            yield Label("Jira Key / Sprint", classes="field-label")
                            yield Input(placeholder="Ex: PROJ-123 ou Sprint 42", id="inp-jira")
                        with Vertical(classes="field-col"):
                            yield Label("Repositório Alvo", classes="field-label")
                            yield Input(placeholder="Ex: /home/wezen/playwright_studies", id="inp-repo")
                        with Vertical(classes="field-col"):
                            yield Label("Documento / OpenAPI", classes="field-label")
                            yield Input(placeholder="Ex: docs/spec.md ou openapi.yaml", id="inp-doc")
                        with Vertical(classes="field-col"):
                            yield Label("URL Alvo", classes="field-label")
                            yield Input(placeholder="Ex: http://localhost:3000", id="inp-url")
                        with Vertical(classes="field-col"):
                            yield Label("Modelo (opcional)", classes="field-label")
                            yield Input(placeholder="padrão do CLI", id="inp-model")

                    yield Label("Objetivo / Prompt Inicial", classes="field-label")
                    yield TextArea(id="prompt-box")
                    with Horizontal(classes="action-row"):
                        yield Button("▶ Iniciar Swarm", variant="success", id="btn-start-swarm")
                        yield Button("■ Parar Execução", variant="error", id="btn-stop-swarm")
                        yield Button("Nova Sessão", variant="default", id="btn-new-session")
                        yield Button("Ajuda /slash", variant="default", id="btn-help")

                yield RichLog(id="chat-log", wrap=True, markup=True)
                with Horizontal(id="chat-input-row"):
                    yield Input(
                        placeholder="Digite uma resposta, feedback ou comando (/jira, /repo, /doc, /url, /env, /stack, /attach, /go, /nogo, /revise, /help)...",
                        id="chat-input",
                    )
                    yield Button("Enviar", variant="primary", id="btn-send-chat")

            with TabPane("2. Monitor Swarm", id="tab-monitor"):
                yield DataTable(id="workers-table")
                yield RichLog(id="swarm-events-log", wrap=True, markup=True)

            with TabPane("3. Revisão, Diffs & Gates", id="tab-review"):
                yield Static(
                    "Nenhum Gate pendente no momento. Inicie o Swarm na aba 1 ou atualize os diffs (F5).",
                    id="gate-banner",
                )
                with Horizontal(id="gate-buttons"):
                    yield Button("✔ GO (Aprovar) [F6]", variant="success", id="btn-go")
                    yield Button("✎ Solicitar Revisão [F7]", variant="warning", id="btn-revise")
                    yield Button("✖ NO-GO (Rejeitar) [F8]", variant="error", id="btn-nogo")
                    yield Button("📝 Abrir Editor Externo [F9]", variant="default", id="btn-open-editor")
                    yield Button("↻ Atualizar Diffs [F5]", variant="default", id="btn-refresh-diffs")

                with Horizontal(id="review-split"):
                    with Vertical(id="files-pane"):
                        yield Label("Arquivos Alterados / Gerados", classes="field-label")
                        yield ListView(id="changed-files-list")
                    with Vertical(id="viewer-pane"):
                        with TabbedContent(id="diff-view-tabs"):
                            with TabPane("Diff Unificado", id="subtab-diff"):
                                yield RichLog(id="diff-log", wrap=False, highlight=False)
                            with TabPane("Preview Arquivo", id="subtab-preview"):
                                yield VerticalScroll(Markdown("", id="file-preview-md"))
                            with TabPane("Texto do Gate / Plano", id="subtab-gate-text"):
                                yield VerticalScroll(Markdown("*Aguardando plano ou manifesto...*", id="gate-markdown"))

                with Horizontal(id="revision-row"):
                    yield Input(
                        placeholder="Descreva ajustes/revisões desejadas (ex.: 'Troque para Robot Framework e inclua teste de erro 429')...",
                        id="revision-input",
                    )
                    yield Button("Enviar Revisão", variant="warning", id="btn-send-revision")

            with TabPane("4. Histórico & Skills", id="tab-history"):
                with Horizontal(id="history-split"):
                    with Vertical(id="sessions-pane"):
                        yield Label("Sessões Salvas (.qa-tui/sessions)", classes="field-label")
                        yield ListView(id="sessions-list")
                        yield Button("Carregar Sessão Selecionada", variant="primary", id="btn-load-session")
                    with Vertical(id="skills-pane"):
                        yield Label("Catálogo de Skills Disponíveis", classes="field-label")
                        yield Select([], prompt="Selecione uma skill...", id="sel-skill")
                        yield VerticalScroll(Markdown("*Selecione uma skill para ler seu SKILL.md.*", id="skill-preview"))

        yield Footer()

    def on_mount(self) -> None:
        table = self.query_one("#workers-table", DataTable)
        table.add_columns("Worker", "Squad", "Skill", "Status", "Início", "Arquivo / Detalhe")
        self._load_skills_catalog()
        self._refresh_sessions_list()
        self._refresh_changes()
        self._init_progress()
        self._refresh_progress_ui()
        self._log_chat("system", "QA Swarm TUI pronta. Preencha o contexto acima ou use comandos `/slash` (`/help` para ajuda).")
        self._update_status_bar()

    # ------------------------------------------------------------------
    # Actions & Keybindings
    # ------------------------------------------------------------------

    def action_switch_tab(self, tab_id: str) -> None:
        self.set_focus(None)
        self.query_one("#main-tabs", TabbedContent).active = tab_id

    def action_refresh_changes(self) -> None:
        self._refresh_changes()

    def action_focus_revision(self) -> None:
        self.action_switch_tab("tab-review")
        self.query_one("#revision-input", Input).focus()

    def action_approve_gate(self) -> None:
        if self.session.phase not in ("gate1", "gate2", "clarification"):
            self._log_chat("system", "Nenhum Gate aguardando aprovação agora (ainda assim você pode responder via chat).")
            return
        self._send_decision("GO")

    def action_reject_gate(self) -> None:
        if self.session.phase not in ("gate1", "gate2"):
            self._log_chat("system", "Nenhum Gate ativo para rejeitar.")
            return
        self._send_decision("NO-GO")

    def action_open_external_editor(self) -> None:
        if not self.selected_change:
            self._log_chat("system", "Selecione um arquivo na aba '3. Revisão, Diffs & Gates' antes de abrir no editor.")
            return
        editor_cmd = resolve_editor_command()
        if not editor_cmd:
            self._log_chat("system", "Nenhum editor encontrado ($VISUAL, $EDITOR, code, nvim, vim, nano).")
            return

        target = Path(self.selected_change.repo_root) / self.selected_change.path
        if is_terminal_editor(editor_cmd):
            with self.suspend():
                subprocess.run([*editor_cmd, str(target)], check=False)
            self._refresh_changes()
        else:
            subprocess.Popen([*editor_cmd, str(target)], start_new_session=True)
            self._log_chat("system", f"Aberto no editor externo: {target}")

    # ------------------------------------------------------------------
    # Form <-> ContextSpec sync
    # ------------------------------------------------------------------

    def _pull_form_into_ctx(self) -> None:
        if self._syncing_form:
            return
        ctx = self.session.context
        backend_val = self.query_one("#sel-backend", Select).value
        env_val = self.query_one("#sel-env", Select).value
        stack_val = self.query_one("#sel-stack", Select).value
        mode_val = self.query_one("#sel-mode", Select).value
        if isinstance(backend_val, str):
            ctx.backend = backend_val  # type: ignore[assignment]
            self.session.backend = ctx.backend
        if isinstance(env_val, str):
            ctx.environment = env_val
        if isinstance(stack_val, str):
            ctx.stack = stack_val
        if isinstance(mode_val, str):
            ctx.mode = mode_val
        ctx.jira_key = self.query_one("#inp-jira", Input).value.strip()
        ctx.repo_path = self.query_one("#inp-repo", Input).value.strip()
        ctx.docs_path = self.query_one("#inp-doc", Input).value.strip()
        ctx.target_url = self.query_one("#inp-url", Input).value.strip()
        ctx.model = self.query_one("#inp-model", Input).value.strip()
        ctx.prompt = self.query_one("#prompt-box", TextArea).text.strip()
        self._update_status_bar()

    def _push_ctx_to_form(self) -> None:
        self._syncing_form = True
        try:
            ctx = self.session.context
            self.query_one("#sel-backend", Select).value = ctx.backend
            self.query_one("#sel-env", Select).value = ctx.environment
            self.query_one("#sel-stack", Select).value = ctx.stack
            self.query_one("#sel-mode", Select).value = ctx.mode
            self.query_one("#inp-jira", Input).value = ctx.jira_key
            self.query_one("#inp-repo", Input).value = ctx.repo_path
            self.query_one("#inp-doc", Input).value = ctx.docs_path
            self.query_one("#inp-url", Input).value = ctx.target_url
            self.query_one("#inp-model", Input).value = ctx.model
            self.query_one("#prompt-box", TextArea).text = ctx.prompt
        finally:
            self._syncing_form = False
        self._update_status_bar()

    # ------------------------------------------------------------------
    # UI Button & Input Handlers
    # ------------------------------------------------------------------

    @on(Button.Pressed, "#btn-start-swarm")
    def _on_start_pressed(self) -> None:
        self._start_swarm()

    @on(Button.Pressed, "#btn-stop-swarm")
    def _on_stop_pressed(self) -> None:
        self._stop_active_run()

    @on(Button.Pressed, "#btn-new-session")
    def _on_new_session_pressed(self) -> None:
        self._stop_active_run()
        self.session = self.store.new_session()
        self.swarm_workers.clear()
        self._rebuild_workers_table()
        self.query_one("#chat-log", RichLog).clear()
        self.query_one("#swarm-events-log", RichLog).clear()
        self._push_ctx_to_form()
        self._refresh_changes()
        self._log_chat("system", f"Nova sessão iniciada: {self.session.session_id}")

    @on(Button.Pressed, "#btn-help")
    def _on_help_pressed(self) -> None:
        self._log_chat("system", HELP_TEXT)

    @on(Button.Pressed, "#btn-send-chat")
    def _on_send_chat_pressed(self) -> None:
        self._handle_chat_submission()

    @on(Input.Submitted, "#chat-input")
    def _on_chat_submitted(self) -> None:
        self._handle_chat_submission()

    @on(Button.Pressed, "#btn-go")
    def _on_btn_go(self) -> None:
        self.action_approve_gate()

    @on(Button.Pressed, "#btn-nogo")
    def _on_btn_nogo(self) -> None:
        self.action_reject_gate()

    @on(Button.Pressed, "#btn-revise")
    def _on_btn_revise(self) -> None:
        self.action_focus_revision()

    @on(Button.Pressed, "#btn-send-revision")
    def _on_btn_send_revision(self) -> None:
        self._submit_revision_text()

    @on(Input.Submitted, "#revision-input")
    def _on_revision_submitted(self) -> None:
        self._submit_revision_text()

    @on(Button.Pressed, "#btn-open-editor")
    def _on_btn_open_editor(self) -> None:
        self.action_open_external_editor()

    @on(Button.Pressed, "#btn-refresh-diffs")
    def _on_btn_refresh_diffs(self) -> None:
        self._refresh_changes()

    @on(Select.Changed, "#sel-backend")
    @on(Select.Changed, "#sel-env")
    @on(Select.Changed, "#sel-stack")
    @on(Select.Changed, "#sel-mode")
    def _on_select_changed(self) -> None:
        self._pull_form_into_ctx()

    @on(ListView.Selected, "#changed-files-list")
    def _on_file_selected(self, event: ListView.Selected) -> None:
        idx = event.list_view.index
        if idx is None or idx < 0 or idx >= len(self.changes):
            return
        self.selected_change = self.changes[idx]
        self._render_selected_change()

    @on(Select.Changed, "#sel-skill")
    def _on_skill_selected(self, event: Select.Changed) -> None:
        if not isinstance(event.value, str):
            return
        path = self._skill_paths.get(event.value)
        if path and path.exists():
            content = path.read_text(encoding="utf-8", errors="replace")
            self.query_one("#skill-preview", Markdown).update(content)

    @on(Button.Pressed, "#btn-load-session")
    def _on_load_session_pressed(self) -> None:
        lv = self.query_one("#sessions-list", ListView)
        if lv.index is None:
            return
        sessions = self.store.list_sessions()
        if lv.index >= len(sessions):
            return
        self.session = sessions[lv.index]
        self._reconstruct_session_monitor_data(self.session)
        self._rebuild_workers_from_session()
        self._push_ctx_to_form()
        chat_log = self.query_one("#chat-log", RichLog)
        chat_log.clear()
        for msg in self.session.messages:
            self._write_chat_line(msg.role, msg.content)
        self._refresh_changes()
        self._init_progress()
        self._refresh_progress_ui()
        self._update_status_bar()
        self.action_switch_tab("tab-context")

    # ------------------------------------------------------------------
    # Swarm Orchestration Turns
    # ------------------------------------------------------------------

    def _handle_chat_submission(self) -> None:
        inp = self.query_one("#chat-input", Input)
        raw = inp.value.strip()
        if not raw:
            return
        inp.value = ""

        self._pull_form_into_ctx()
        parsed = parse_slash_command(raw, self.session.context)

        if parsed.action == "help":
            self._log_chat("system", parsed.feedback)
            return
        if parsed.action in ("updated_context", "clear"):
            self._push_ctx_to_form()
            self._log_chat("system", parsed.feedback)
            self.store.save(self.session)
            return
        if parsed.action == "start":
            self._start_swarm()
            return
        if parsed.action == "go":
            self._send_decision("GO")
            return
        if parsed.action == "nogo":
            self._send_decision("NO-GO")
            return
        if parsed.action == "revise":
            self._send_revision(parsed.payload)
            return

        # Plain text: either starts a new swarm if idle, or continues active session
        if self.session.phase == "idle" and not self.session.conversation_id:
            if not self.session.context.prompt:
                self.session.context.prompt = raw
                self._push_ctx_to_form()
            else:
                self.session.context.prompt = f"{self.session.context.prompt}\n{raw}"
                self._push_ctx_to_form()
            self._start_swarm()
        else:
            self._launch_turn(raw, next_phase=self._next_phase_for_reply())

    def _start_swarm(self) -> None:
        if self.active_task and not self.active_task.done():
            self._log_chat("system", "Já existe uma execução em andamento. Pare ou aguarde antes de iniciar outra.")
            return
        self._pull_form_into_ctx()
        if not self.session.context.has_any_input():
            self._log_chat("system", "Informe ao menos um campo de contexto (Jira, Repositório, Doc, URL ou Prompt) antes de iniciar.")
            return

        prompt = build_initial_prompt(self.session.context, self.workspace_root)
        self.swarm_workers.clear()
        self._rebuild_workers_table()
        self._launch_turn(prompt, next_phase="discovery", display_user="Iniciar Swarm com o contexto configurado.")

    def _send_decision(self, decision: str) -> None:
        if self.active_task and not self.active_task.done():
            self._log_chat("system", "Aguarde a conclusão do turno atual antes de enviar decisão.")
            return

        if decision == "GO":
            if self.session.phase == "gate1":
                next_phase: PhaseName = "phase2"
                msg = (
                    "GO — Plano aprovado no Gate 1. Execute a Fase 2 em paralelo (design/análise/rascunhos não destrutivos) "
                    "e ao concluir apresente o Manifesto de Execução & Alterações (GATE 2) aguardando meu GO."
                )
            elif self.session.phase == "gate2":
                next_phase = "phase3"
                msg = (
                    "GO — Manifesto aprovado no Gate 2. Execute a Fase 3 em paralelo conforme aprovado, "
                    "faça triagem se houver falhas e consolide o resultado final."
                )
            else:
                next_phase = "phase2"
                msg = "GO — Prossiga para a próxima etapa."
        else:
            next_phase = "idle"
            msg = "NO-GO — Execução interrompida pelo usuário neste Gate. Não execute alterações nem automações."

        self._launch_turn(msg, next_phase=next_phase)

    def _submit_revision_text(self) -> None:
        inp = self.query_one("#revision-input", Input)
        feedback = inp.value.strip()
        if not feedback:
            return
        inp.value = ""
        self._send_revision(feedback)

    def _send_revision(self, feedback: str) -> None:
        if self.active_task and not self.active_task.done():
            self._log_chat("system", "Aguarde o turno atual terminar antes de enviar revisão.")
            return
        msg = (
            f"REVISÃO SOLICITADA ({self.session.phase.upper()}):\n{feedback}\n\n"
            "Ajuste o plano/entregáveis conforme acima e reapresente o Gate correspondente aguardando GO."
        )
        self._launch_turn(msg, next_phase=self.session.phase)

    def _next_phase_for_reply(self) -> PhaseName:
        if self.session.phase == "clarification":
            return "discovery"
        return self.session.phase

    def _launch_turn(self, prompt: str, next_phase: PhaseName, display_user: str | None = None) -> None:
        self.session.phase = next_phase
        self._update_status_bar()
        self._log_chat("user", display_user or prompt)
        self.store.save(self.session)
        self.active_task = asyncio.create_task(self._run_backend_loop(prompt))

    def _stop_active_run(self) -> None:
        for proc in self.active_procs:
            if proc.returncode is None:
                proc.terminate()
        self.active_procs.clear()
        if self.active_task and not self.active_task.done():
            self.active_task.cancel()
            self._log_chat("system", "Execução interrompida pelo usuário.")

    async def _run_backend_loop(self, prompt: str) -> None:
        adapter = get_adapter(self.session.context.backend)
        events_log = self.query_one("#swarm-events-log", RichLog)
        collected_text: list[str] = []

        try:
            self.progress_tracker = create_progress_tracker(self.session.phase)
            active_turn = True
            async for ev in stream_backend_turn(
                adapter=adapter,
                prompt=prompt,
                ctx=self.session.context,
                workspace_root=self.workspace_root,
                conversation_id=self.session.conversation_id,
                process_holder=self.active_procs,
            ):
                if ev.kind == "session_id" and ev.session_id:
                    self.session.conversation_id = ev.session_id
                    self._update_status_bar()
                elif ev.kind == "subagent":
                    self._register_worker_event(ev)
                    events_log.write(Text(ev.text, style="bold cyan"))
                elif ev.kind == "tool_call":
                    events_log.write(Text(ev.text, style="dim green"))
                    if ev.output_file:
                        self._mark_worker_output(ev.output_file)
                elif ev.kind == "text" and ev.text:
                    collected_text.append(ev.text)
                elif ev.kind == "error":
                    self.session.phase = "error"
                    self._log_chat("system", f"[Erro] {ev.text}")
                    events_log.write(Text(f"[ERROR] {ev.text}", style="bold red"))
                elif ev.kind == "done":
                    for w in self.swarm_workers.values():
                        if w.status == "running":
                            w.status = "done"
                            w.ended_at = utc_now_iso()
                    self._rebuild_workers_table()

                # Avança o progress tracker com o evento recebido e popula workers/events da sessão.
                advance_progress_tracker(self.progress_tracker, ev, list(self.session.workers))
                self.progress_snapshot = build_progress_snapshot(
                    phase=self.session.phase,
                    tracker=self.progress_tracker,
                    workers=list(self.session.workers),
                    active_turn=active_turn,
                )
                self._refresh_progress_ui()

                if ev.kind == "subagent":
                    self.session.events.append(
                        {
                            "kind": "subagent",
                            "text": ev.text,
                            "timestamp": utc_now_iso(),
                            "worker_id": ev.worker_id,
                            "worker_role": ev.worker_role,
                            "worker_skill": ev.worker_skill,
                            "worker_status": ev.worker_status,
                        }
                    )
                    # Sincroniza worker na sessão para persistência/reconstrução posterior.
                    wid = ev.worker_id or f"w-{len(self.session.workers) + 1}"
                    existing = next((w for w in self.session.workers if w.worker_id == wid), None)
                    wi = WorkerInfo(
                        worker_id=wid,
                        role=ev.worker_role or wid,
                        squad="Swarm",
                        skill=ev.worker_skill,
                        status=ev.worker_status or "running",
                        phase=self.session.phase,
                        detail=ev.tool_name,
                        output_file=ev.output_file,
                        duration_seconds=ev.duration_seconds,
                    )
                    if existing:
                        idx = self.session.workers.index(existing)
                        self.session.workers[idx] = wi
                    else:
                        self.session.workers.append(wi)
                elif ev.kind == "tool_call":
                    self.session.events.append(
                        {
                            "kind": "tool_call",
                            "text": ev.text,
                            "timestamp": utc_now_iso(),
                            "tool_name": ev.tool_name,
                            "output_file": ev.output_file,
                            "duration_seconds": ev.duration_seconds,
                        }
                    )

            full_reply = "\n".join(collected_text).strip()
            if full_reply:
                self._log_chat("coordinator", full_reply)
                inferred = detect_phase_from_output(full_reply, self.session.phase)
                if inferred == self.session.phase and self.session.phase == "phase3":
                    inferred = "done"
                self.session.phase = inferred
                if inferred in ("gate1", "gate2"):
                    self._last_gate_text = full_reply
                    self.query_one("#gate-markdown", Markdown).update(full_reply)
        except asyncio.CancelledError:
            self.session.phase = "idle"
        finally:
            self.active_procs.clear()
            self._refresh_changes()
            self._update_gate_banner()
            self._update_status_bar()
            # Persiste workers e eventos coletados na sessão (serializados em to_dict).
            self.store.save(self.session)
            self._refresh_sessions_list()
            # Snapshot final do progresso (não ativo).
            self.progress_snapshot = build_progress_snapshot(
                phase=self.session.phase,
                tracker=self.progress_tracker,
                workers=list(self.session.workers),
                active_turn=False,
            )
            self._refresh_progress_ui()

    # ------------------------------------------------------------------
    # Workers, Changes & Visual Updates
    # ------------------------------------------------------------------

    def _register_worker_event(self, ev: StreamEvent) -> None:
        wid = ev.worker_id or f"w-{len(self.swarm_workers) + 1}"
        self.swarm_workers[wid] = WorkerInfo(
            worker_id=wid,
            role=ev.worker_role or wid,
            squad="Swarm",
            skill=ev.worker_skill,
            status="running",
            detail=ev.tool_name,
        )
        self._rebuild_workers_table()
        self._update_status_bar()

    def _mark_worker_output(self, path: str) -> None:
        for w in reversed(list(self.swarm_workers.values())):
            if w.status == "running":
                w.output_file = path
                break
        self._rebuild_workers_table()

    def _rebuild_workers_table(self) -> None:
        table = self.query_one("#workers-table", DataTable)
        table.clear()
        for w in self.swarm_workers.values():
            table.add_row(w.role, w.squad, w.skill, w.status.upper(), w.started_at, w.output_file or w.detail)

    def _refresh_changes(self) -> None:
        self.changes = collect_changes(self.workspace_root, self.session.context.repo_path)
        lv = self.query_one("#changed-files-list", ListView)
        lv.clear()
        for ch in self.changes:
            lv.append(ListItem(Label(ch.display_name)))
        if self.changes and (
            self.selected_change is None
            or all(c.path != self.selected_change.path for c in self.changes)
        ):
            self.selected_change = self.changes[0]
        elif not self.changes:
            self.selected_change = None
        self._render_selected_change()
        self._update_status_bar()

    def _render_selected_change(self) -> None:
        diff_log = self.query_one("#diff-log", RichLog)
        preview_md = self.query_one("#file-preview-md", Markdown)
        diff_log.clear()

        if not self.selected_change:
            diff_log.write("Nenhuma alteração ou artefato detectado ainda.")
            preview_md.update("*Nenhum arquivo selecionado.*")
            return

        ch = self.selected_change
        syntax = Syntax(ch.diff_text or "(sem diff textual)", "diff", theme="monokai", line_numbers=True)
        diff_log.write(Panel(syntax, title=f"{ch.repo_root} :: {ch.path}"))

        if ch.path.endswith(".md"):
            preview_md.update(ch.preview_text)
        else:
            ext = Path(ch.path).suffix.lstrip(".") or "text"
            preview_md.update(f"```{ext}\n{ch.preview_text}\n```")

    def _update_gate_banner(self) -> None:
        banner = self.query_one("#gate-banner", Static)
        if self.session.phase == "gate1":
            banner.update(
                "🚦 GATE 1 AGUARDANDO APROVAÇÃO (Plano de Execução): Revise o plano em 'Texto do Gate / Plano', "
                "pressione [F6] para GO, [F7] para solicitar revisão ou [F8] para NO-GO."
            )
            banner.add_class("gate-alert")
        elif self.session.phase == "gate2":
            banner.update(
                "🚦 GATE 2 AGUARDANDO APROVAÇÃO (Manifesto de Execução & Alterações): Revise os arquivos/diffs abaixo, "
                "pressione [F9] para editar se necessário, [F6] para GO, [F7] para revisar ou [F8] para NO-GO."
            )
            banner.add_class("gate-alert")
        else:
            banner.update(f"Estado atual: {PHASE_LABELS.get(self.session.phase, self.session.phase)}. Pressione F5 para atualizar diffs.")
            banner.remove_class("gate-alert")

    def _update_status_bar(self) -> None:
        phase_pill = self.query_one("#pill-phase", Static)
        phase_pill.update(f"Fase: {PHASE_LABELS.get(self.session.phase, self.session.phase)}")
        if self.session.phase in ("gate1", "gate2"):
            phase_pill.add_class("gate-alert")
        else:
            phase_pill.remove_class("gate-alert")

        self.query_one("#pill-backend", Static).update(f"Backend: {self.session.context.backend}")
        running = sum(1 for w in self.swarm_workers.values() if w.status == "running")
        self.query_one("#pill-workers", Static).update(f"Workers: {running}/{len(self.swarm_workers)}")
        self.query_one("#pill-files", Static).update(f"Arquivos: {len(self.changes)}")
        conv = self.session.conversation_id[:8] if self.session.conversation_id else self.session.session_id[-8:]
        self.query_one("#pill-session", Static).update(f"Sessão: {conv}")

    def _log_chat(self, role: str, content: str) -> None:
        self.session.messages.append(ChatMessage(role=role, content=content))  # type: ignore[arg-type]
        self._write_chat_line(role, content)

    def _write_chat_line(self, role: str, content: str) -> None:
        log = self.query_one("#chat-log", RichLog)
        style_map = {"user": "bold green", "coordinator": "bold cyan", "system": "yellow"}
        title_map = {"user": "Você", "coordinator": "QA Swarm Coordinator", "system": "Sistema"}
        log.write(Panel(content, title=title_map.get(role, role), border_style=style_map.get(role, "white")))

    def _load_skills_catalog(self) -> None:
        options: list[tuple[str, str]] = []
        for base in (self.workspace_root / "skills", self.workspace_root / ".agents" / "skills"):
            if not base.exists():
                continue
            for skill_md in sorted(base.glob("*/SKILL.md")):
                name = skill_md.parent.name
                self._skill_paths[name] = skill_md
                options.append((name, name))
        self.query_one("#sel-skill", Select).set_options(options)

    def _refresh_sessions_list(self) -> None:
        lv = self.query_one("#sessions-list", ListView)
        lv.clear()
        for rec in self.store.list_sessions():
            label = f"{rec.session_id} | {rec.backend} | {rec.phase} | {rec.context.jira_key or rec.context.repo_path or 'prompt'}"
            lv.append(ListItem(Label(label)))

    # ------------------------------------------------------------------
    # Progress tracking (barra de progresso por fase)
    # ------------------------------------------------------------------

    def _init_progress(self) -> None:
        self.progress_tracker = create_progress_tracker(self.session.phase)
        self.progress_snapshot = build_progress_snapshot(
            phase=self.session.phase,
            tracker=self.progress_tracker,
            workers=list(self.session.workers),
            active_turn=False,
        )

    def _refresh_progress_ui(self) -> None:
        if not self.progress_snapshot:
            return
        try:
            bar = self.query_one("#progress-bar", ProgressBar)
            bar.progress = self.progress_snapshot.percent
        except Exception:
            pass
        try:
            activity = self.query_one("#progress-activity", Static)
            status = self.progress_snapshot.status
            label = self.progress_snapshot.label
            pct = self.progress_snapshot.percent
            activity.update(f"{label} · {pct}% · {self.progress_snapshot.activity}")
        except Exception:
            pass

    def _rebuild_workers_from_session(self) -> None:
        """Popular a tabela de workers a partir da sessão corrente (ex.: sessão carregada)."""
        self.swarm_workers.clear()
        for w in self.session.workers:
            wid = w.worker_id or f"w-{len(self.swarm_workers) + 1}"
            self.swarm_workers[wid] = w
        self._rebuild_workers_table()
        self._update_status_bar()
        self.progress_snapshot = build_progress_snapshot(
            phase=self.session.phase,
            tracker=self.progress_tracker,
            workers=list(self.session.workers),
            active_turn=(self.active_task is not None and not self.active_task.done()),
        )
        self._refresh_progress_ui()

    def _reconstruct_session_monitor_data(self, session: SessionRecord) -> None:
        """Extrai workers e eventos a partir do histórico de mensagens do coordinator.

        Equivalente a ``reconstructSessionMonitorData`` da implementação Electron,
        para que sessões legadas (como ``ses_d944``) exibam workers no Monitor Swarm
        mesmo não tendo sido gravadas com eventos estruturados.
        """
        workers: list[WorkerInfo] = []
        events: list[dict] = []
        worker_map: dict[str, WorkerInfo] = {}

        messages = list(session.messages or [])
        for msg in messages:
            if not msg or msg.role != "coordinator":
                continue
            text = str(msg.content or "")
            lower = text.lower()
            ts = msg.timestamp or session.updated_at or utc_now_iso()

            if re.search(r"fase\s*3|execu[cç][aã]o\s+e\s+consolida", lower):
                msg_phase = "phase3"
            elif re.search(r"fase\s*2|manifesto de execu", lower):
                msg_phase = "phase2"
            elif re.search(r"fase\s*0|descoberta|plano de execu", lower):
                msg_phase = "discovery"
            elif re.search(r"gate\s*1", lower):
                msg_phase = "gate1"
            elif re.search(r"gate\s*2", lower):
                msg_phase = "gate2"
            else:
                msg_phase = "discovery"

            # Entrada do coordinator por fase
            coord_id = f"coord-{msg_phase}"
            if coord_id not in worker_map:
                coord = WorkerInfo(
                    worker_id=coord_id,
                    role=f"Coordinator ({PHASE_SHORT_LABELS.get(msg_phase, msg_phase)})",
                    squad="Coordinator",
                    skill="qa-swarm-orchestrator",
                    phase=msg_phase,
                    status="done",
                    started_at=ts,
                    ended_at=ts,
                    detail="Sessão reconstruída do histórico",
                    output_file="",
                    is_coordinator=True,
                )
                worker_map[coord_id] = coord
                workers.append(coord)

            # Parse da tabela topológica do Gate 1:
            # | Worker A (Squad 1) | `skill` | Escopo | Tipo | `output` |
            for line in text.splitlines():
                if not line.strip().startswith("|"):
                    continue
                cols = [c.strip() for c in line.split("|") if c.strip()]
                if (
                    len(cols) >= 2
                    and re.search(r"worker", cols[0], re.IGNORECASE)
                    and not re.search(r"^worker(?:\s*/\s*squad)?$", cols[0], re.IGNORECASE)
                    and not re.search(r"^:?-+:?$", cols[0])
                ):
                    role_name = cols[0].replace("`", "")
                    raw_skill = cols[1].replace("`", "").strip()
                    skill_match = re.search(r"([a-z0-9-]+-[a-z0-9-]+)", raw_skill, re.IGNORECASE)
                    skill = skill_match.group(1) if skill_match else "-"
                    output = cols[-1].replace("`", "").replace("./", "")
                    wid = "hist-" + re.sub(r"[^a-z0-9]+", "-", role_name.lower())
                    existing = next(
                        (
                            w for w in workers
                            if not w.is_coordinator and w.phase == "phase2" and w.skill == skill
                        ),
                        None,
                    )
                    if existing:
                        existing.role = role_name
                        existing.squad = self._infer_squad_from_skill(skill, role_name)
                        if len(cols) > 2:
                            existing.detail = cols[2][:60]
                        if not existing.output_file and "/" in output:
                            existing.output_file = output
                    elif wid not in worker_map:
                        w = WorkerInfo(
                            worker_id=wid,
                            role=role_name,
                            squad=self._infer_squad_from_skill(skill, role_name),
                            skill=skill,
                            phase="phase2",
                            status="done",
                            started_at=ts,
                            ended_at=ts,
                            detail=cols[2][:60] if len(cols) > 2 else "Design Swarm",
                            output_file=output if "/" in output else "",
                            is_coordinator=False,
                        )
                        worker_map[wid] = w
                        workers.append(w)

            # Parse de deliverables em phase2/phase3 (caminhos em `output/...`)
            if msg_phase in ("phase2", "phase3"):
                for m in re.finditer(r"`((?:\./)?(?:output|tests|Artifacts)/[^\`\s)]+)`", text):
                    file_path = m.group(1).replace("./", "")
                    skill = self._infer_skill_from_output_path(file_path)
                    existing = next(
                        (
                            w for w in workers
                            if not w.is_coordinator and w.phase == msg_phase and skill and w.skill == skill
                        ),
                        None,
                    )
                    if existing:
                        if not existing.output_file:
                            existing.output_file = file_path
                        continue
                    wid = f"hist-{msg_phase}-{skill or self._path_slug(file_path)}"
                    if wid not in worker_map:
                        w = WorkerInfo(
                            worker_id=wid,
                            role=f"Worker · {skill}" if skill else f"Worker · {file_path.split('/')[-1]}",
                            squad=self._infer_squad_from_skill(skill, file_path),
                            skill=skill or "-",
                            phase=msg_phase,
                            status="done",
                            started_at=ts,
                            ended_at=ts,
                            detail="Execução / Consolidação" if msg_phase == "phase3" else "Design / Análise",
                            output_file=file_path,
                            is_coordinator=False,
                        )
                        worker_map[wid] = w
                        workers.append(w)

            events.append(
                {
                    "kind": "subagent",
                    "text": f"[Histórico] {PHASE_LABELS.get(msg_phase, msg_phase)} registrada",
                    "timestamp": ts,
                }
            )

        session.workers = workers
        session.events = events

    @staticmethod
    def _path_slug(p: str) -> str:
        return re.sub(r"[^a-z0-9]+", "-", str(p or "item").lower()).strip("-")[:32]

    @staticmethod
    def _infer_skill_from_output_path(file_path: str) -> str:
        norm = str(file_path or "").replace("\\", "/").lower()
        if not norm:
            return ""
        if re.search(r"skills/([a-z0-9-]+)/skill\.md$", norm):
            return re.search(r"skills/([a-z0-9-]+)/skill\.md$", norm).group(1)
        if "exploratory" in norm or "charter" in norm:
            return "exploratory-testing"
        if "edge_case" in norm or "edge-case" in norm:
            return "edge-case-generation"
        if "coverage" in norm:
            return "test-coverage-optimization"
        if "impact_analysis" in norm or "regression" in norm:
            return "regression-analysis"
        if "request_inventory" in norm or "network_capture" in norm or "/api" in norm:
            return "playwright-backend-testing"
        if "output/test-plan/" in norm or "test plan" in norm:
            return "test-planning"
        if "output/bug-reports/rca" in norm or "rca_" in norm:
            return "root-cause-analysis"
        if "output/bug-reports/" in norm:
            return "bug-reporting"
        if "output/test-reports/" in norm or "qa_test_report" in norm:
            return "test-reports"
        if "output/test-cases/" in norm:
            return "test-case-creation"
        if norm.endswith(".robot"):
            return "robot-framework-playwright-automation"
        if norm.endswith(".spec.ts") or norm.endswith(".spec.js"):
            return "playwright-frontend-testing"
        if ("maestro" in norm or "flows/" in norm) and norm.endswith(".yaml"):
            return "maestro-automation"
        return ""

    @staticmethod
    def _infer_squad_from_skill(skill: str, hint_text: str = "") -> str:
        skill_to_squad = {
            "qa-swarm-orchestrator": "Coordinator",
            "test-planning": "Squad 1 · Discovery",
            "regression-analysis": "Squad 1 · Discovery",
            "exploratory-testing": "Squad 1 · Discovery",
            "test-coverage-optimization": "Squad 1 · Discovery",
            "test-case-creation": "Squad 2 · Design",
            "edge-case-generation": "Squad 2 · Design",
            "playwright-frontend-testing": "Squad 3 · Automation",
            "playwright-backend-testing": "Squad 3 · Automation",
            "robot-framework-playwright-automation": "Squad 3 · Automation",
            "maestro-automation": "Squad 3 · Automation",
            "root-cause-analysis": "Squad 4 · Triage & Report",
            "bug-reporting": "Squad 4 · Triage & Report",
            "test-reports": "Squad 4 · Triage & Report",
        }
        if skill and skill in skill_to_squad:
            return skill_to_squad[skill]
        lower = str(hint_text or "").lower()
        if "coordinator" in lower or "orchestr" in lower:
            return "Coordinator"
        if any(k in lower for k in ("explorat", "plan", "regress", "coverage")):
            return "Squad 1 · Discovery"
        if any(k in lower for k in ("edge", "case", "design")):
            return "Squad 2 · Design"
        if any(k in lower for k in ("playwright", "robot", "maestro", "network", "automation")):
            return "Squad 3 · Automation"
        if any(k in lower for k in ("rca", "root-cause", "bug", "report")):
            return "Squad 4 · Triage & Report"
        return "Swarm"


def main() -> None:
    """CLI entrypoint for launching the QA Consultant Swarm TUI."""
    workspace = Path(os.environ.get("QA_SWARM_WORKSPACE", Path.cwd()))
    app = QASwarmApp(workspace_root=workspace)
    app.run()
