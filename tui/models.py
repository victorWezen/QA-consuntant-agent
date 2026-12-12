"""Data models for the QA Consultant Swarm TUI."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Literal

BackendName = Literal["agy", "opencode", "claude", "gemini"]
MessageLevel = Literal["info", "success", "warning", "error"]
PhaseName = Literal[
    "idle",
    "discovery",
    "clarification",
    "gate1",
    "phase2",
    "gate2",
    "phase3",
    "done",
    "error",
]
WorkerStatus = Literal["queued", "running", "done", "failed"]

PHASE_LABELS: dict[str, str] = {
    "idle": "IDLE",
    "discovery": "FASE 0 · DESCOBERTA",
    "clarification": "FASE 0.5 · DÚVIDAS",
    "gate1": "GATE 1 · PLANO (GO/NO-GO)",
    "phase2": "FASE 2 · SWARM DESIGN",
    "gate2": "GATE 2 · EXECUÇÃO (GO/NO-GO)",
    "phase3": "FASE 3 · SWARM EXECUÇÃO",
    "done": "CONCLUÍDO",
    "error": "ERRO",
}

PHASE_SHORT_LABELS: dict[str, str] = {
    "idle": "IDLE",
    "discovery": "Fase 0",
    "clarification": "Fase 0.5",
    "gate1": "Gate 1",
    "phase2": "Fase 2",
    "gate2": "Gate 2",
    "phase3": "Fase 3",
    "done": "Concluído",
    "error": "Erro",
}


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass
class ContextSpec:
    """Structured context gathered from the form and/or slash commands."""

    jira_key: str = ""
    repo_path: str = ""
    docs_path: str = ""
    target_url: str = ""
    environment: str = "local"
    stack: str = "auto"
    prompt: str = ""
    attachments: list[str] = field(default_factory=list)
    backend: BackendName = "agy"
    model: str = ""
    mode: str = "accept-edits"

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "ContextSpec":
        valid = {k: v for k, v in data.items() if k in cls.__dataclass_fields__}
        return cls(**valid)

    def has_any_input(self) -> bool:
        return any(
            [
                self.jira_key.strip(),
                self.repo_path.strip(),
                self.docs_path.strip(),
                self.target_url.strip(),
                self.prompt.strip(),
                bool(self.attachments),
            ]
        )


@dataclass
class WorkerInfo:
    """Tracks a single parallel worker/subagent observed during a swarm run."""

    worker_id: str
    role: str
    squad: str = "Swarm"
    skill: str = "-"
    status: WorkerStatus = "running"
    phase: str = ""
    is_coordinator: bool = False
    duration_seconds: float | None = None
    started_at: str = field(default_factory=utc_now_iso)
    ended_at: str = ""
    detail: str = ""
    output_file: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "WorkerInfo":
        valid = {k: v for k, v in data.items() if k in cls.__dataclass_fields__}
        return cls(**valid)


@dataclass
class ArtifactChange:
    """Represents a created, modified, or untracked file ready for user review."""

    path: str
    repo_root: str
    change_type: Literal["created", "modified", "untracked", "output"]
    diff_text: str = ""
    preview_text: str = ""

    @property
    def display_name(self) -> str:
        return f"[{self.change_type.upper()}] {self.path}"


@dataclass
class ChatMessage:
    """A single turn/message in the coordinator conversation."""

    role: Literal["user", "coordinator", "system"]
    content: str
    timestamp: str = field(default_factory=utc_now_iso)
    level: MessageLevel = "info"


@dataclass
class SessionRecord:
    """Persisted TUI session metadata and transcript."""

    session_id: str
    backend: BackendName = "agy"
    conversation_id: str = ""
    phase: PhaseName = "idle"
    context: ContextSpec = field(default_factory=ContextSpec)
    messages: list[ChatMessage] = field(default_factory=list)
    workers: list[WorkerInfo] = field(default_factory=list)
    events: list[dict] = field(default_factory=list)
    created_at: str = field(default_factory=utc_now_iso)
    updated_at: str = field(default_factory=utc_now_iso)

    def to_dict(self) -> dict:
        return {
            "session_id": self.session_id,
            "backend": self.backend,
            "conversation_id": self.conversation_id,
            "phase": self.phase,
            "context": self.context.to_dict(),
            "messages": [asdict(m) for m in self.messages],
            "workers": [w.to_dict() for w in self.workers],
            "events": self.events,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict) -> "SessionRecord":
        ctx = ContextSpec.from_dict(data.get("context", {}))
        msgs = [
            ChatMessage(
                **{k: v for k, v in m.items() if k in ChatMessage.__dataclass_fields__}
            )
            for m in data.get("messages", [])
        ]
        workers = [
            WorkerInfo.from_dict(w)
            for w in data.get("workers", [])
            if isinstance(w, dict)
        ]
        return cls(
            session_id=data["session_id"],
            backend=data.get("backend", "agy"),
            conversation_id=data.get("conversation_id", ""),
            phase=data.get("phase", "idle"),
            context=ctx,
            messages=msgs,
            workers=workers,
            events=data.get("events", []),
            created_at=data.get("created_at", utc_now_iso()),
            updated_at=data.get("updated_at", utc_now_iso()),
        )
