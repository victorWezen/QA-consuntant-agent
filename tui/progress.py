"""Progress tracker per swarm phase.

Adapted from ``electron/core/progress.js``. Computes a monotonic percentage
and per-stage states for the current swarm phase, driven by the stream events
emitted by the backend adapter.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field
from typing import Literal

from .models import PHASE_LABELS, PHASE_SHORT_LABELS, utc_now_iso


StageStateLiteral = Literal["pending", "active", "done", "gate", "error"]
ProgressStatusLiteral = Literal["idle", "running", "gate", "done", "error"]


PIPELINE_STAGES: list[dict] = [
    {"id": "discovery", "label": "F0 Descoberta", "optional": False},
    {"id": "clarification", "label": "F0.5 Dúvidas", "optional": True},
    {"id": "gate1", "label": "Gate 1", "optional": False},
    {"id": "phase2", "label": "F2 Design", "optional": False},
    {"id": "gate2", "label": "Gate 2", "optional": False},
    {"id": "phase3", "label": "F3 Execução", "optional": False},
    {"id": "done", "label": "Concluído", "optional": False},
]

STAGE_ORDER: dict[str, int] = {
    "idle": -1,
    "discovery": 0,
    "clarification": 1,
    "gate1": 2,
    "phase2": 3,
    "gate2": 4,
    "phase3": 5,
    "done": 6,
    "error": -1,
}

@dataclass
class StageState:
    id: str
    label: str
    state: StageStateLiteral = "pending"

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class ProgressSnapshot:
    phase: str
    label: str
    percent: int
    status: ProgressStatusLiteral
    activity: str
    started_at: str
    updated_at: str
    running_workers: int
    completed_workers: int
    failed_workers: int
    total_workers: int
    stages: list[StageState] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "phase": self.phase,
            "label": self.label,
            "percent": self.percent,
            "status": self.status,
            "activity": self.activity,
            "started_at": self.started_at,
            "updated_at": self.updated_at,
            "running_workers": self.running_workers,
            "completed_workers": self.completed_workers,
            "failed_workers": self.failed_workers,
            "total_workers": self.total_workers,
            "stages": [s.to_dict() for s in self.stages],
        }


@dataclass
class ProgressTracker:
    phase: str
    last_known_phase: str
    started_at: str
    steps_started: int = 0
    steps_completed: int = 0
    tools_started: int = 0
    tools_completed: int = 0
    text_started: bool = False
    text_chars: int = 0
    max_percent_seen: int = 0
    activity: str = ""


def create_progress_tracker(phase: str = "idle", started_at: str | None = None) -> ProgressTracker:
    started_at = started_at or utc_now_iso()
    is_execution = phase in ("discovery", "clarification", "phase2", "phase3")
    return ProgressTracker(
        phase=phase,
        last_known_phase=phase if is_execution else "discovery",
        started_at=started_at if is_execution else "",
        steps_started=0,
        steps_completed=0,
        tools_started=0,
        tools_completed=0,
        text_started=False,
        text_chars=0,
        max_percent_seen=100 if phase in ("done", "gate1", "gate2") else (8 if is_execution else 0),
        activity=f"Iniciando {PHASE_SHORT_LABELS.get(phase, phase)}..." if is_execution else "",
    )


def _summarize_workers(workers: list, phase_filter: str = "") -> tuple[list, int, int, int, list]:
    scoped = [
        w
        for w in workers
        if (not phase_filter or getattr(w, "phase", "") == phase_filter or getattr(w, "phase", "") == "")
    ]
    source = scoped if scoped else workers
    running = completed = failed = 0
    for w in source:
        st = getattr(w, "status", "")
        if st == "running":
            running += 1
        elif st == "done":
            completed += 1
        elif st == "failed":
            failed += 1
    sub_workers = [w for w in source if not getattr(w, "is_coordinator", False)]
    return source, running, completed, failed, sub_workers


def compute_running_percent(tracker: ProgressTracker, workers: list | None = None) -> int:
    workers = workers or []
    source, running, completed, failed, sub_workers = _summarize_workers(workers, tracker.phase)
    activity_units = (
        tracker.steps_completed
        + tracker.tools_completed
        + tracker.steps_started * 0.4
        + tracker.tools_started * 0.3
    )
    activity_score = 1 - math.exp(-activity_units / 6)
    raw = 8 + 74 * activity_score

    if sub_workers:
        done_count = sum(1 for w in sub_workers if getattr(w, "status", "") in ("done", "failed"))
        running_count = sum(1 for w in sub_workers if getattr(w, "status", "") == "running")
        worker_score = (done_count + running_count * 0.25) / len(sub_workers)
        raw = 12 + 78 * (0.65 * worker_score + 0.35 * activity_score)
        if tracker.text_started and running_count == 0:
            raw = max(raw, 78 + min(14, math.floor(tracker.text_chars / 400)))
    elif tracker.text_started:
        raw = max(raw, 75 + min(18, math.floor(tracker.text_chars / 350)))

    clamped = min(95, max(8, round(raw)))
    tracker.max_percent_seen = max(tracker.max_percent_seen, clamped)
    return tracker.max_percent_seen


def advance_progress_tracker(tracker: ProgressTracker, event, workers: list | None = None) -> ProgressTracker:
    workers = workers or []
    if not tracker or not event:
        return tracker

    kind = getattr(event, "kind", "")

    if kind == "step":
        if getattr(event, "status", "") == "done":
            tracker.steps_completed += 1
        else:
            tracker.steps_started += 1
            if not tracker.activity or tracker.activity.startswith("Iniciando"):
                tracker.activity = f"Executando etapa {tracker.steps_started}..."

    elif kind == "subagent":
        ws = getattr(event, "worker_status", "")
        role = getattr(event, "worker_role", "") or getattr(event, "tool_name", "") or "worker"
        if ws in ("done", "failed"):
            tracker.tools_completed += 1
            tracker.activity = f"Worker concluído: {role}"
        else:
            tracker.tools_started += 1
            tracker.activity = f"Worker ativo: {role}"

    elif kind == "tool_call":
        ws = getattr(event, "worker_status", "")
        if ws in ("done", "failed"):
            tracker.tools_completed += 1
        else:
            tracker.tools_started += 1
        target = (
            getattr(event, "skill_name", "")
            or getattr(event, "output_file", "")
            or getattr(event, "tool_name", "")
            or "ferramenta"
        )
        tool_name = getattr(event, "tool_name", "") or "tool"
        tracker.activity = f"Executando {tool_name}: {target}"

    elif kind == "tool_result":
        tracker.tools_completed += 1

    elif kind == "text":
        tracker.text_started = True
        tracker.text_chars += len(getattr(event, "text", "") or "")
        tracker.activity = "Consolidando resposta da fase..."

    elif kind == "error":
        tracker.activity = (getattr(event, "text", "") or "")[:90] or "Erro na execução"

    compute_running_percent(tracker, workers)
    return tracker


def _compute_stage_states(
    current_phase: str, active_turn: bool = False, last_known_phase: str = "discovery"
) -> list[StageState]:
    phase = current_phase or "idle"
    effective_phase = last_known_phase if phase == "error" else phase
    target_idx = STAGE_ORDER.get(effective_phase, -1)
    stages: list[StageState] = []

    for stage in PIPELINE_STAGES:
        if stage["optional"] and effective_phase != "clarification":
            continue
        idx = STAGE_ORDER.get(stage["id"], -1)
        state: StageStateLiteral = "pending"

        if phase == "idle":
            state = "pending"
        elif phase == "done":
            state = "done"
        elif phase == "error":
            if idx < target_idx:
                state = "done"
            elif idx == target_idx:
                state = "error"
        elif idx < target_idx:
            state = "done"
        elif idx == target_idx:
            if not active_turn and stage["id"] in ("gate1", "gate2", "clarification"):
                state = "gate"
            else:
                state = "active"

        stages.append(
            StageState(id=stage["id"], label=stage["label"], state=state)
        )

    return stages


def build_progress_snapshot(
    *,
    phase: str = "idle",
    tracker: ProgressTracker | None = None,
    workers: list | None = None,
    active_turn: bool = False,
    activity_override: str = "",
) -> ProgressSnapshot:
    workers = workers or []
    source, running, completed, failed, _ = _summarize_workers(
        workers, tracker.phase if tracker else phase
    )
    label = PHASE_LABELS.get(phase, phase)
    last_known = (
        tracker.last_known_phase
        if tracker
        else (phase if phase in ("discovery", "phase2", "phase3") else "discovery")
    )

    percent = 0
    status: ProgressStatusLiteral = "idle"
    activity = activity_override or (tracker.activity if tracker else "") or ""

    if active_turn:
        status = "running"
        percent = compute_running_percent(tracker, workers) if tracker else 8
        if not activity:
            activity = f"Executando {PHASE_SHORT_LABELS.get(phase, phase)}..."
    elif phase == "gate1":
        status = "gate"
        percent = 100
        activity = (
            activity
            or "Fase 0/1 concluída — Aguardando aprovação GO/NO-GO no Gate 1"
        )
    elif phase == "gate2":
        status = "gate"
        percent = 100
        activity = (
            activity
            or "Fase 2 concluída — Aguardando aprovação GO/NO-GO no Gate 2"
        )
    elif phase == "clarification":
        status = "gate"
        percent = 100
        activity = activity or "Fase 0.5 — Aguardando esclarecimentos do usuário"
    elif phase == "done":
        status = "done"
        percent = 100
        activity = activity or "Execução do Swarm concluída com sucesso"
    elif phase == "error":
        status = "error"
        percent = tracker.max_percent_seen if tracker else 0
        activity = activity or "Execução interrompida com erro"
    elif phase == "idle":
        status = "idle"
        percent = 0
        activity = activity or "Pronto para iniciar o Swarm"
    else:
        status = "done" if source else "idle"
        percent = 100 if source else 0
        activity = activity or label

    return ProgressSnapshot(
        phase=phase,
        label=label,
        percent=percent,
        status=status,
        activity=activity,
        started_at=(tracker.started_at if tracker and active_turn else utc_now_iso()),
        updated_at=utc_now_iso(),
        running_workers=running,
        completed_workers=completed,
        failed_workers=failed,
        total_workers=len(source),
        stages=_compute_stage_states(phase, active_turn, last_known),
    )
