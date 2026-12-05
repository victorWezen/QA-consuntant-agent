"""Local JSON session persistence under .qa-tui/sessions."""

from __future__ import annotations

import json
import uuid
from pathlib import Path

from .models import SessionRecord, utc_now_iso


class SessionStore:
    """Manages saving and loading TUI sessions."""

    def __init__(self, workspace_root: Path) -> None:
        self.sessions_dir = workspace_root / ".qa-tui" / "sessions"
        self.sessions_dir.mkdir(parents=True, exist_ok=True)

    def new_session(self) -> SessionRecord:
        short_id = uuid.uuid4().hex[:8]
        ts = utc_now_iso().replace(":", "").replace("-", "")
        return SessionRecord(session_id=f"{ts}_{short_id}")

    def save(self, record: SessionRecord) -> Path:
        record.updated_at = utc_now_iso()
        target = self.sessions_dir / f"{record.session_id}.json"
        target.write_text(json.dumps(record.to_dict(), indent=2, ensure_ascii=False), encoding="utf-8")
        return target

    def load(self, session_id: str) -> SessionRecord:
        target = self.sessions_dir / f"{session_id}.json"
        data = json.loads(target.read_text(encoding="utf-8"))
        return SessionRecord.from_dict(data)

    def list_sessions(self, limit: int = 30) -> list[SessionRecord]:
        files = sorted(self.sessions_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        records: list[SessionRecord] = []
        for path in files[:limit]:
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                records.append(SessionRecord.from_dict(data))
            except (OSError, ValueError, KeyError):
                continue
        return records
