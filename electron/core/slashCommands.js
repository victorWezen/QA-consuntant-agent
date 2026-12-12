'use strict';

const VALID_ENVS = new Set(['local', 'staging', 'production']);
const VALID_STACKS = new Set(['auto', 'playwright-ts', 'robot-framework', 'maestro', 'docs-only']);
const VALID_BACKENDS = new Set(['agy', 'opencode', 'claude', 'gemini']);
const VALID_MODES = new Set(['plan', 'accept-edits', 'auto']);

const HELP_TEXT = `Comandos slash disponíveis:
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
  /help                     Exibe esta ajuda`;

const SLASH_SUGGESTIONS = [
  { cmd: '/jira', hint: '<KEY_OU_SPRINT> — Define Jira Key ou Sprint' },
  { cmd: '/repo', hint: '<CAMINHO> — Define repositório alvo' },
  { cmd: '/doc', hint: '<CAMINHO> — Define documento ou OpenAPI' },
  { cmd: '/url', hint: '<URL> — Define URL alvo' },
  { cmd: '/env', hint: '<local|staging|production> — Define ambiente' },
  { cmd: '/stack', hint: '<auto|playwright-ts|robot-framework|maestro|docs-only>' },
  { cmd: '/backend', hint: '<agy|opencode|claude|gemini> — CLI executor' },
  { cmd: '/mode', hint: '<plan|accept-edits|auto> — Modo de execução' },
  { cmd: '/attach', hint: '<CAMINHO> — Anexa arquivo extra' },
  { cmd: '/start', hint: 'Inicia o Swarm com o contexto atual' },
  { cmd: '/go', hint: 'Aprova Gate atual (GO)' },
  { cmd: '/nogo', hint: 'Rejeita Gate atual (NO-GO)' },
  { cmd: '/revise', hint: '<TEXTO> — Solicita revisão no Gate atual' },
  { cmd: '/clear', hint: 'Limpa anexos e prompt' },
  { cmd: '/help', hint: 'Exibe ajuda dos comandos' },
];

function parseSlashCommand(rawText, ctx) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { action: 'none', feedback: '', payload: '' };
  }

  if (!text.startsWith('/')) {
    return { action: 'none', feedback: '', payload: text };
  }

  const match = text.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  const cmd = (match ? match[1] : text).toLowerCase();
  const arg = match && match[2] ? match[2].trim() : '';

  if (cmd === '/help') {
    return { action: 'help', feedback: HELP_TEXT, payload: '' };
  }
  if (cmd === '/clear') {
    ctx.attachments = [];
    ctx.prompt = '';
    return { action: 'clear', feedback: 'Prompt e anexos limpos.', payload: '' };
  }
  if (cmd === '/start') {
    return { action: 'start', feedback: 'Iniciando Swarm...', payload: '' };
  }
  if (cmd === '/go') {
    return { action: 'go', feedback: '', payload: arg || 'GO' };
  }
  if (cmd === '/nogo') {
    return { action: 'nogo', feedback: '', payload: arg || 'NO-GO' };
  }
  if (cmd === '/revise') {
    if (!arg) {
      return {
        action: 'error',
        feedback: 'Informe o texto da revisão após /revise.',
        payload: '',
      };
    }
    return { action: 'revise', feedback: '', payload: arg };
  }

  if (!arg) {
    return {
      action: 'error',
      feedback: `O comando ${cmd} requer um argumento. Digite /help para ver exemplos.`,
      payload: '',
    };
  }

  if (cmd === '/jira') {
    ctx.jira_key = arg;
    return { action: 'updated_context', feedback: `Jira definido: ${arg}`, payload: '' };
  }
  if (cmd === '/repo') {
    ctx.repo_path = arg;
    return { action: 'updated_context', feedback: `Repositório definido: ${arg}`, payload: '' };
  }
  if (cmd === '/doc') {
    ctx.docs_path = arg;
    return { action: 'updated_context', feedback: `Documento definido: ${arg}`, payload: '' };
  }
  if (cmd === '/url') {
    ctx.target_url = arg;
    return { action: 'updated_context', feedback: `URL alvo definida: ${arg}`, payload: '' };
  }
  if (cmd === '/attach') {
    if (!Array.isArray(ctx.attachments)) ctx.attachments = [];
    if (!ctx.attachments.includes(arg)) {
      ctx.attachments.push(arg);
    }
    return { action: 'updated_context', feedback: `Anexo adicionado: ${arg}`, payload: '' };
  }
  if (cmd === '/env') {
    const val = arg.toLowerCase();
    if (!VALID_ENVS.has(val)) {
      return {
        action: 'error',
        feedback: `Ambiente inválido '${arg}'. Use: ${[...VALID_ENVS].sort().join(', ')}.`,
        payload: '',
      };
    }
    ctx.environment = val;
    return { action: 'updated_context', feedback: `Ambiente definido: ${val}`, payload: '' };
  }
  if (cmd === '/stack') {
    const val = arg.toLowerCase();
    if (!VALID_STACKS.has(val)) {
      return {
        action: 'error',
        feedback: `Stack inválida '${arg}'. Use: ${[...VALID_STACKS].sort().join(', ')}.`,
        payload: '',
      };
    }
    ctx.stack = val;
    return { action: 'updated_context', feedback: `Stack definida: ${val}`, payload: '' };
  }
  if (cmd === '/backend') {
    const val = arg.toLowerCase();
    if (!VALID_BACKENDS.has(val)) {
      return {
        action: 'error',
        feedback: `Backend inválido '${arg}'. Use: ${[...VALID_BACKENDS].sort().join(', ')}.`,
        payload: '',
      };
    }
    ctx.backend = val;
    return { action: 'updated_context', feedback: `Backend definido: ${val}`, payload: '' };
  }
  if (cmd === '/mode') {
    const val = arg.toLowerCase();
    if (!VALID_MODES.has(val)) {
      return {
        action: 'error',
        feedback: `Modo inválido '${arg}'. Use: ${[...VALID_MODES].sort().join(', ')}.`,
        payload: '',
      };
    }
    ctx.mode = val;
    return { action: 'updated_context', feedback: `Modo definido: ${val}`, payload: '' };
  }

  return {
    action: 'error',
    feedback: `Comando desconhecido '${cmd}'. Digite /help para ver a lista.`,
    payload: '',
  };
}

module.exports = {
  VALID_ENVS,
  VALID_STACKS,
  VALID_BACKENDS,
  VALID_MODES,
  HELP_TEXT,
  SLASH_SUGGESTIONS,
  parseSlashCommand,
};
