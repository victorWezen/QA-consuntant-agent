"""Workspace & target-repo change detection, diff rendering, and editor integration."""

from __future__ import annotations

import difflib
import os
import shlex
import shutil
import subprocess
from pathlib import Path

from .models import ArtifactChange

MAX_PREVIEW_BYTES = 120_000
TERMINAL_EDITORS = {"nvim", "vim", "vi", "nano", "micro", "helix", "hx", "emacs"}


def _safe_read_text(path: Path) -> str:
    try:
        data = path.read_bytes()
    except OSError as exc:
        return f"<Erro ao ler {path}: {exc}>"
    if b"\x00" in data[:4096]:
        return f"<Arquivo binário ({len(data)} bytes)>"
    if len(data) > MAX_PREVIEW_BYTES:
        head = data[:MAX_PREVIEW_BYTES].decode("utf-8", errors="replace")
        return f"{head}\n\n... [truncado em {MAX_PREVIEW_BYTES} bytes de {len(data)} totais]"
    return data.decode("utf-8", errors="replace")


def _git_status_and_diffs(repo_root: Path) -> list[ArtifactChange]:
    if not (repo_root / ".git").exists():
        return []

    proc = subprocess.run(
        ["git", "-C", str(repo_root), "status", "--porcelain"],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return []

    changes: list[ArtifactChange] = []
    for line in proc.stdout.splitlines():
        if len(line) < 4:
            continue
        code = line[:2]
        rel = line[3:].strip()
        if " -> " in rel:
            rel = rel.split(" -> ", 1)[1].strip()
        full = repo_root / rel
        if full.is_dir():
            # Expand untracked directories cleanly
            for sub in sorted(full.rglob("*")):
                if sub.is_file():
                    sub_rel = str(sub.relative_to(repo_root))
                    preview = _safe_read_text(sub)
                    diff = _untracked_diff(sub_rel, preview)
                    changes.append(
                        ArtifactChange(
                            path=sub_rel,
                            repo_root=str(repo_root),
                            change_type="untracked",
                            diff_text=diff,
                            preview_text=preview,
                        )
                    )
            continue

        if not full.exists():
            continue

        if "?" in code or "A" in code:
            ctype = "untracked" if "?" in code else "created"
            preview = _safe_read_text(full)
            diff = _untracked_diff(rel, preview)
        else:
            ctype = "modified"
            preview = _safe_read_text(full)
            dproc = subprocess.run(
                ["git", "-C", str(repo_root), "diff", "--", rel],
                capture_output=True,
                text=True,
                check=False,
            )
            diff = dproc.stdout.strip() or f"(Alteração staged ou sem diff textual em {rel})"

        changes.append(
            ArtifactChange(
                path=rel,
                repo_root=str(repo_root),
                change_type=ctype,  # type: ignore[arg-type]
                diff_text=diff,
                preview_text=preview,
            )
        )
    return changes


def _untracked_diff(rel_path: str, content: str) -> str:
    lines = content.splitlines(keepends=True)
    return "".join(
        difflib.unified_diff(
            [],
            lines,
            fromfile="/dev/null",
            tofile=f"b/{rel_path}",
        )
    )


def _scan_output_dirs(workspace_root: Path, seen_paths: set[tuple[str, str]]) -> list[ArtifactChange]:
    changes: list[ArtifactChange] = []
    for folder_name in ("output", "Artifacts"):
        folder = workspace_root / folder_name
        if not folder.exists():
            continue
        for file_path in sorted(folder.rglob("*")):
            if not file_path.is_file():
                continue
            rel = str(file_path.relative_to(workspace_root))
            key = (str(workspace_root), rel)
            if key in seen_paths:
                continue
            seen_paths.add(key)
            preview = _safe_read_text(file_path)
            changes.append(
                ArtifactChange(
                    path=rel,
                    repo_root=str(workspace_root),
                    change_type="output",
                    diff_text=_untracked_diff(rel, preview),
                    preview_text=preview,
                )
            )
    return changes


def collect_changes(workspace_root: Path, target_repo: str = "") -> list[ArtifactChange]:
    """Collect git diffs and generated output/artifact files from workspace and target repo."""
    all_changes: list[ArtifactChange] = []
    seen: set[tuple[str, str]] = set()

    roots: list[Path] = [workspace_root.resolve()]
    if target_repo.strip():
        candidate = Path(target_repo.strip()).expanduser()
        if candidate.exists() and candidate.resolve() not in roots:
            roots.append(candidate.resolve())

    for root in roots:
        for ch in _git_status_and_diffs(root):
            key = (ch.repo_root, ch.path)
            if key not in seen:
                seen.add(key)
                all_changes.append(ch)

    all_changes.extend(_scan_output_dirs(workspace_root.resolve(), seen))
    return all_changes


def resolve_editor_command() -> list[str] | None:
    """Find an available editor command ($VISUAL, $EDITOR, code, nvim, vim, nano)."""
    for env_var in ("VISUAL", "EDITOR"):
        val = os.environ.get(env_var, "").strip()
        if val:
            parts = shlex.split(val)
            if parts and shutil.which(parts[0]):
                return parts
    for candidate in ("code", "nvim", "vim", "nano"):
        if shutil.which(candidate):
            return [candidate]
    return None


def is_terminal_editor(cmd: list[str]) -> bool:
    """Return True when the editor needs terminal foreground suspension."""
    if not cmd:
        return False
    return Path(cmd[0]).name in TERMINAL_EDITORS
