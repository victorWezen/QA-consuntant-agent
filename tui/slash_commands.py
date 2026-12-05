"""Slash-command parser for hybrid form + chat UX."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from .models import ContextSpec

CommandAction = Literal[
    "none",
    "updated_context",
    "go",
    "nogo",
    "revise",
    "clear",
    "help",
    "error",
    "start",
]

VALID_ENVS = {"local", "staging", "production"}
VALID_STACKS = {"auto", "playwright-ts", "robot-framework", "maestro", "docs-only"}
VALID_BACKENDS = {"agy", "opencode", "claude", "gemini"}
VALID_MODES = {"plan", "accept-edits", "auto"}


@dataclass
class ParsedSlashResult:
    """Result of interpreting user input in the command/chat bar."""

    action: CommandAction
    feedback: str = ""
    payload: str = ""


HELP_TEXT = """Comandos slash disponíveis:
  /jira <KEY_OU_SPRINT>     Define Jira Key ou Sprint
  /repo <CAMINHO>           Define repositório de código/testes alvo
  /doc <CAMINHO>            Define documento, spec ou OpenAPI
  /url <URL>                Define URL base da aplicação
  /env <local|staging|production>
  /stack <auto|playwright-ts|robot-framework|maestro|docs-only>
  /backend <agy|opencode|claude|gemini>
  /mode <plan|accept-edits|auto>
  /attach <CAMINHO>         Anexa arquivo extra ao contexto
  /start                    Inicia o Swarm com o contexto atual
  /go                       Aprova Gate atual (GO)
  /nogo                     Rejeita Gate atual (NO-GO)
  /revise <TEXTO>           Envia revisão/ajustes para o Gate atual
  /clear                    Limpa attachments e prompt
  /help                     Exibe esta ajuda"""


def parse_slash_command(raw_text: str, ctx: ContextSpec) -> ParsedSlashResult:
    """Parse slash commands and mutate ContextSpec in-place when applicable."""
    text = raw_text.strip()
    if not text:
        return ParsedSlashResult(action="none")

    if not text.startswith("/"):
        return ParsedSlashResult(action="none", payload=text)

    parts = text.split(maxsplit=1)
    cmd = parts[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""

    if cmd == "/help":
        return ParsedSlashResult(action="help", feedback=HELP_TEXT)
    if cmd == "/clear":
        ctx.attachments.clear()
        ctx.prompt = ""
        return ParsedSlashResult(action="clear", feedback="Prompt e anexos limpos.")
    if cmd == "/start":
        return ParsedSlashResult(action="start", feedback="Iniciando Swarm...")
    if cmd == "/go":
        return ParsedSlashResult(action="go", payload=arg or "GO")
    if cmd == "/nogo":
        return ParsedSlashResult(action="nogo", payload=arg or "NO-GO")
    if cmd == "/revise":
        if not arg:
            return ParsedSlashResult(
                action="error",
                feedback="Informe o texto da revisão após /revise.",
            )
        return ParsedSlashResult(action="revise", payload=arg)

    if not arg:
        return ParsedSlashResult(
            action="error",
            feedback=f"O comando {cmd} requer um argumento. Digite /help para ver exemplos.",
        )

    if cmd == "/jira":
        ctx.jira_key = arg
        return ParsedSlashResult(action="updated_context", feedback=f"Jira definido: {arg}")
    if cmd == "/repo":
        ctx.repo_path = arg
        return ParsedSlashResult(action="updated_context", feedback=f"Repositório definido: {arg}")
    if cmd == "/doc":
        ctx.docs_path = arg
        return ParsedSlashResult(action="updated_context", feedback=f"Documento definido: {arg}")
    if cmd == "/url":
        ctx.target_url = arg
        return ParsedSlashResult(action="updated_context", feedback=f"URL alvo definida: {arg}")
    if cmd == "/attach":
        if arg not in ctx.attachments:
            ctx.attachments.append(arg)
        return ParsedSlashResult(action="updated_context", feedback=f"Anexo adicionado: {arg}")
    if cmd == "/env":
        val = arg.lower()
        if val not in VALID_ENVS:
            return ParsedSlashResult(
                action="error",
                feedback=f"Ambiente inválido '{arg}'. Use: {', '.join(sorted(VALID_ENVS))}.",
            )
        ctx.environment = val
        return ParsedSlashResult(action="updated_context", feedback=f"Ambiente definido: {val}")
    if cmd == "/stack":
        val = arg.lower()
        if val not in VALID_STACKS:
            return ParsedSlashResult(
                action="error",
                feedback=f"Stack inválida '{arg}'. Use: {', '.join(sorted(VALID_STACKS))}.",
            )
        ctx.stack = val
        return ParsedSlashResult(action="updated_context", feedback=f"Stack definida: {val}")
    if cmd == "/backend":
        val = arg.lower()
        if val not in VALID_BACKENDS:
            return ParsedSlashResult(
                action="error",
                feedback=f"Backend inválido '{arg}'. Use: {', '.join(sorted(VALID_BACKENDS))}.",
            )
        ctx.backend = val  # type: ignore[assignment]
        return ParsedSlashResult(action="updated_context", feedback=f"Backend definido: {val}")
    if cmd == "/mode":
        val = arg.lower()
        if val not in VALID_MODES:
            return ParsedSlashResult(
                action="error",
                feedback=f"Modo inválido '{arg}'. Use: {', '.join(sorted(VALID_MODES))}.",
            )
        ctx.mode = val
        return ParsedSlashResult(action="updated_context", feedback=f"Modo definido: {val}")

    return ParsedSlashResult(
        action="error",
        feedback=f"Comando desconhecido '{cmd}'. Digite /help para ver a lista.",
    )
