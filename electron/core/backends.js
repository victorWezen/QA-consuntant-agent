'use strict';

const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const { inferSkillFromOutputPath, inferSquadFromSkill } = require('./models');

const KNOWN_SKILLS = [
  'test-case-creation',
  'edge-case-generation',
  'test-planning',
  'test-coverage-optimization',
  'regression-analysis',
  'exploratory-testing',
  'root-cause-analysis',
  'bug-reporting',
  'test-reports',
  'playwright-frontend-testing',
  'playwright-backend-testing',
  'robot-framework-playwright-automation',
  'maestro-automation',
];

function buildInitialPrompt(ctx, workspaceRoot) {
  const lines = [
    'Atue como o **QA Consultant Swarm Coordinator** conforme definido em:',
    `- ${path.join(workspaceRoot, 'Agent', 'qa-consultant.md')}`,
    `- ${path.join(workspaceRoot, 'Agent', 'qa-swarm-workflow.md')}`,
    '',
    'Siga rigorosamente o protocolo de 2 Gates (Gate 1: Plano GO/NO-GO; Gate 2: Manifesto de Execução & Alterações GO/NO-GO).',
    'Comunique-se comigo em Português, mantendo em Inglês os entregáveis das skills que exigem Inglês.',
    '',
    '## Contexto Fornecido pelo Usuário',
  ];

  if (ctx.jira_key && ctx.jira_key.trim()) {
    lines.push(`- **Jira Key / Sprint:** ${ctx.jira_key.trim()}`);
  }
  if (ctx.repo_path && ctx.repo_path.trim()) {
    lines.push(`- **Repositório / Projeto Alvo:** ${ctx.repo_path.trim()}`);
  }
  if (ctx.docs_path && ctx.docs_path.trim()) {
    lines.push(`- **Documento / Spec / OpenAPI:** ${ctx.docs_path.trim()}`);
  }
  if (ctx.target_url && ctx.target_url.trim()) {
    lines.push(`- **URL Alvo:** ${ctx.target_url.trim()}`);
  }
  lines.push(`- **Ambiente:** ${ctx.environment || 'local'}`);
  lines.push(`- **Stack de Automação Preferida:** ${ctx.stack || 'auto'}`);

  if (Array.isArray(ctx.attachments) && ctx.attachments.length > 0) {
    lines.push(`- **Anexos Adicionais:** ${ctx.attachments.join(', ')}`);
  }
  if (ctx.prompt && ctx.prompt.trim()) {
    lines.push('', '### Descrição / Objetivo', ctx.prompt.trim());
  }

  lines.push(
    '',
    '### Instrução Inicial',
    '1. Execute a **Fase 0 (Descoberta em paralelo, somente leitura)** nas fontes informadas.',
    '2. Se houver qualquer dúvida ou ambiguidade crítica (**Fase 0.5**), faça perguntas objetivas e aguarde minhas respostas.',
    '3. Caso o contexto esteja claro, apresente o **Plano de Execução do Swarm (GATE 1)** exatamente no formato do runbook e **PARE** aguardando meu `GO` ou `NO-GO`.',
    '4. Sempre que delegar para subagentes/workers (`task`, `invoke_subagent`, `Agent`) ou executar skills sequenciais (`skill` / leitura de `skills/<nome>/SKILL.md`), identifique explicitamente o papel (Role) e o nome da skill.'
  );

  return lines.join('\n');
}

function detectPhaseFromOutput(text, currentPhase) {
  const lower = String(text || '').toLowerCase();
  const hasGatePrompt = ['go / no-go', 'go/no-go', 'aguardando go', 'aguardando seu go'].some((m) =>
    lower.includes(m)
  );
  const hasPhase3Heading = /(?:^|\n)#+\s*.*fase\s*3\b/.test(lower);
  const isGate1 =
    /(?:^|\n)#+\s*.*(?:gate\s*1|plano de execu)/.test(lower) ||
    (/(?:gate\s*1|plano de execu)/.test(lower) && hasGatePrompt);
  const isGate2Heading = /(?:^|\n)#+\s*.*(?:gate\s*2|manifesto de execu)/.test(lower);
  const isGate2 =
    isGate2Heading ||
    (/(?:gate\s*2|manifesto de execu)/.test(lower) &&
      !hasPhase3Heading &&
      (['phase2', 'gate2'].includes(currentPhase) || hasGatePrompt));

  if (isGate1 && ['discovery', 'clarification', 'gate1'].includes(currentPhase)) {
    if (!/(?:^|\n)#+\s*.*manifesto de execu/.test(lower)) {
      return 'gate1';
    }
  }
  if (currentPhase === 'phase3') {
    if (isGate2Heading && hasGatePrompt && !hasPhase3Heading) {
      return 'gate2';
    }
    if (hasPhase3Heading || !hasGatePrompt) {
      return 'done';
    }
  }
  if (isGate2) return 'gate2';
  if (isGate1) return 'gate1';

  if (['discovery', 'phase2', 'phase3'].includes(currentPhase) && String(text).includes('?')) {
    const clarifyMarkers = [
      'dúvida',
      'duvida',
      'esclarec',
      'informe',
      'qual ambiente',
      'qual url',
      'antes de planejar',
      'preciso saber',
      'poderia confirmar',
      'confirme',
    ];
    if (clarifyMarkers.some((k) => lower.includes(k))) {
      return 'clarification';
    }
  }
  return currentPhase;
}

function extractErrorMessage(obj) {
  if (typeof obj === 'string') return obj.trim();
  if (Array.isArray(obj)) {
    return obj.map(extractErrorMessage).filter(Boolean).join('; ');
  }
  if (obj && typeof obj === 'object') {
    for (const key of ['message', 'msg', 'detail', 'reason', 'error']) {
      const val = obj[key];
      if (typeof val === 'string' && val.trim()) return val.trim();
      if (val && typeof val === 'object') {
        const nested = extractErrorMessage(val);
        if (nested) return nested;
      }
    }
    if (obj.data && (typeof obj.data === 'object' || typeof obj.data === 'string')) {
      const nested = extractErrorMessage(obj.data);
      if (nested) return nested;
    }
    return JSON.stringify(obj);
  }
  return String(obj ?? '').trim();
}

function extractSessionId(payload) {
  const containers = [payload, payload.step_update, payload.result, payload.part];
  for (const c of containers) {
    if (!c || typeof c !== 'object') continue;
    for (const key of ['conversation_id', 'conversationId', 'session_id', 'sessionID', 'sessionId']) {
      const val = c[key];
      if (typeof val === 'string' && val) return val;
    }
  }
  return '';
}

function guessSkillFromText(text) {
  for (const skill of KNOWN_SKILLS) {
    if (text.includes(skill)) return skill;
  }
  return '-';
}

function sumOpencodeTokens(usage) {
  if (!usage || typeof usage !== 'object') return null;
  let total = 0;
  let found = false;
  for (const key of ['input', 'output', 'reasoning']) {
    if (typeof usage[key] === 'number') {
      total += Math.trunc(usage[key]);
      found = true;
    }
  }
  return found ? total : null;
}

function extractTargetFromArgs(args, fallbackTitle = '') {
  let targetFile = String(
    args.Path ||
      args.path ||
      args.file_path ||
      args.filePath ||
      args.TargetFile ||
      args.url ||
      args.CommandLine ||
      args.command ||
      args.pattern ||
      args.query ||
      fallbackTitle ||
      ''
  );
  if (targetFile.length > 80) {
    targetFile = `${targetFile.slice(0, 77)}...`;
  }
  return targetFile;
}

function extractToolEvent(item, workerStatus = 'running', stateLabel = '', durationSeconds = null) {
  const toolName = String(
    item.tool_name ||
      item.name ||
      (typeof item.tool === 'string' ? item.tool : '') ||
      'tool'
  );
  const rawArgs = item.input || item.args || item.arguments || item.parameters || {};
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {};

  const prefix = stateLabel ? `${stateLabel} ` : '';
  const durSuffix = durationSeconds !== null && durationSeconds !== undefined ? ` (${durationSeconds.toFixed(1)}s)` : '';

  const lowerTool = toolName.toLowerCase();
  if (['subagent', 'agent', 'swarm', 'workflow', 'task'].some((k) => lowerTool.includes(k))) {
    const role = String(
      args.Role || args.role || args.description || args.Description || args.subagent_type || args.name || toolName
    );
    const skill = guessSkillFromText(JSON.stringify(args));
    const squad = inferSquadFromSkill(skill, `${role} ${args.subagent_type || ''}`);
    const targetFile = extractTargetFromArgs(args, item.title || '');
    return [
      {
        kind: 'subagent',
        tool_name: toolName,
        worker_id: String(item.id || role),
        worker_role: role,
        worker_squad: squad,
        worker_skill: skill,
        worker_status: workerStatus,
        output_file: targetFile,
        detail: String(args.subagent_type || item.title || toolName),
        duration_seconds: durationSeconds,
        text: `${prefix}[Worker] ${role} (${toolName})${durSuffix}`,
      },
    ];
  }

  let targetFile = extractTargetFromArgs(args, item.title || '');
  let skillName = '';
  if (lowerTool === 'skill') {
    const rawSkill = String(args.name || args.skill || '').trim();
    skillName = rawSkill || guessSkillFromText(JSON.stringify(args));
    if (skillName === '-') skillName = '';
    if (!targetFile && skillName) targetFile = skillName;
  } else {
    const fromTarget = inferSkillFromOutputPath(targetFile);
    if (fromTarget) {
      skillName = fromTarget;
    } else if (lowerTool.includes('playwright') && lowerTool.includes('browser')) {
      skillName = 'playwright-frontend-testing';
    } else if (lowerTool.includes('robot')) {
      skillName = 'robot-framework-playwright-automation';
    }
  }

  return [
    {
      kind: 'tool_call',
      tool_use_id: item.id ? String(item.id) : '',
      tool_name: toolName,
      skill_name: skillName,
      output_file: targetFile,
      status: workerStatus,
      duration_seconds: durationSeconds,
      text: `${prefix}[Tool] ${toolName}${targetFile ? ` -> ${targetFile}` : ''}${durSuffix}`,
    },
  ];
}

function parseAgyStepUpdate(step) {
  const events = [];
  const stepType = String(step.step_type || '').toLowerCase();
  const state = String(step.state || '').toUpperCase();

  if (stepType === 'agent_response') {
    if (typeof step.text_delta === 'string' && step.text_delta) {
      events.push({ kind: 'text', text: step.text_delta, is_delta: true });
    }
    return events;
  }

  if (stepType === 'tool') {
    const toolInfo = step.tool_info && typeof step.tool_info === 'object' ? step.tool_info : {};
    const toolName = String(step.tool_name || toolInfo.name || 'tool');
    const params = toolInfo.parameters && typeof toolInfo.parameters === 'object' ? toolInfo.parameters : {};
    const stepIdx = step.step_index;
    const item = {
      id: stepIdx !== undefined && stepIdx !== null ? `step-${stepIdx}` : toolName,
      tool_name: toolName,
      parameters: params,
    };
    const durationVal = typeof step.duration_seconds === 'number' ? step.duration_seconds : null;

    if (state === 'ERROR') {
      const errMsg = toolInfo.error ? extractErrorMessage(toolInfo.error) : 'Erro ao executar ferramenta';
      events.push(...extractToolEvent(item, 'failed', '✖'));
      events.push({
        kind: 'warning',
        text: `Ferramenta '${toolName}' falhou: ${errMsg}`,
        tool_name: toolName,
      });
    } else if (state === 'DONE') {
      events.push(...extractToolEvent(item, 'done', '✔', durationVal));
    } else {
      events.push(...extractToolEvent(item, 'running', '▶'));
    }
  }
  return events;
}

function parseAgyResult(res) {
  const events = [];
  const status = String(res.status || '').toUpperCase();
  const response = res.response;
  const durationVal = typeof res.duration_seconds === 'number' ? res.duration_seconds : null;
  const usage = res.usage && typeof res.usage === 'object' ? res.usage : {};
  const tokenVal = typeof usage.total_tokens === 'number' ? Math.trunc(usage.total_tokens) : null;

  const denied = res.denied_actions;
  if (Array.isArray(denied) && denied.length > 0) {
    const names = denied.map((d) => (d && typeof d === 'object' ? String(d.display_name || d.action || d) : String(d)));
    const hasResponse = typeof response === 'string' && Boolean(response.trim());
    const msg =
      `Permissões bloqueadas em modo headless pelo 'agy' (${names.join(', ')}). ` +
      "Configure 'permissions.allow' no settings.json ou revise as permissões para executar essas ferramentas.";
    events.push({ kind: hasResponse ? 'warning' : 'error', text: msg });
  }

  if (status === 'ERROR' || status === 'FAILED') {
    events.push({ kind: 'error', text: extractErrorMessage(res.error || res) });
  }

  if (typeof response === 'string' && response.trim()) {
    events.push({
      kind: 'text',
      text: response,
      is_final_text: true,
      duration_seconds: durationVal,
      token_total: tokenVal,
    });
  } else if (durationVal !== null || tokenVal !== null) {
    events.push({
      kind: 'text',
      text: '',
      is_final_text: true,
      duration_seconds: durationVal,
      token_total: tokenVal,
    });
  }
  return events;
}

function parseOpencodeTool(part) {
  const toolName = String(part.tool || part.name || 'tool');
  const stateObj = part.state && typeof part.state === 'object' ? part.state : {};
  const args =
    stateObj.input && typeof stateObj.input === 'object'
      ? stateObj.input
      : part.input && typeof part.input === 'object'
        ? part.input
        : {};
  const status = String(stateObj.status || part.status || '').toLowerCase();

  let durationSeconds = null;
  if (
    stateObj.time &&
    typeof stateObj.time === 'object' &&
    typeof stateObj.time.start === 'number' &&
    typeof stateObj.time.end === 'number'
  ) {
    durationSeconds = Math.max(0, (stateObj.time.end - stateObj.time.start) / 1000);
  }

  const item = {
    id: String(part.callID || part.id || part.partID || toolName),
    tool_name: toolName,
    input: args,
    title: typeof stateObj.title === 'string' ? stateObj.title : '',
  };
  if (status === 'error' || status === 'failed') {
    const errMsg = extractErrorMessage(stateObj.error || 'Erro na ferramenta');
    const events = extractToolEvent(item, 'failed', '✖', durationSeconds);
    events.push({
      kind: 'warning',
      text: `Ferramenta '${toolName}' falhou: ${errMsg}`,
      tool_name: toolName,
    });
    return events;
  }
  const isDone = status === 'completed' || status === 'done';
  const wStatus = isDone ? 'done' : 'running';
  const label = isDone ? '✔' : '▶';
  return extractToolEvent(item, wStatus, label, durationSeconds);
}

function collectFromContentList(items, textCandidates, events) {
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    if (item.type === 'text' && typeof item.text === 'string' && item.text) {
      textCandidates.push(item.text);
    } else if (item.type === 'tool_use' || item.type === 'tool_call') {
      events.push(...extractToolEvent(item));
    } else if (item.type === 'tool_result' && item.tool_use_id) {
      events.push({
        kind: 'tool_result',
        tool_use_id: String(item.tool_use_id),
        failed: Boolean(item.is_error),
      });
    }
  }
}

function collectFromNestedDict(obj, textCandidates, events) {
  for (const subK of ['text', 'content', 'response']) {
    const sv = obj[subK];
    if (typeof sv === 'string' && sv) {
      textCandidates.push(sv);
    } else if (Array.isArray(sv)) {
      collectFromContentList(sv, textCandidates, events);
    }
  }
}

function parseJsonPayload(payload) {
  const events = [];
  const sid = extractSessionId(payload);
  if (sid) {
    events.push({ kind: 'session_id', session_id: sid });
  }

  const evName = String(payload.event || '').toLowerCase();
  const evType = String(payload.type || evName).toLowerCase();

  if (evName === 'step_update' && payload.step_update && typeof payload.step_update === 'object') {
    events.push(...parseAgyStepUpdate(payload.step_update));
    return events;
  }
  if (evName === 'result' && payload.result && typeof payload.result === 'object') {
    events.push(...parseAgyResult(payload.result));
    return events;
  }
  if (evName === 'init') {
    return events;
  }

  const part = payload.part;
  if (part && typeof part === 'object' && !Array.isArray(part)) {
    if (evType === 'text' && typeof part.text === 'string' && part.text) {
      events.push({ kind: 'text', text: part.text });
      return events;
    }
    if (
      (evType === 'tool_use' || evType === 'tool_call') &&
      (part.type === 'tool' || part.type === 'tool_use' || part.type === 'tool-invocation' || part.tool)
    ) {
      events.push(...parseOpencodeTool(part));
      return events;
    }
    if (evType === 'step_start' || evType === 'step_finish') {
      const total = sumOpencodeTokens(part.tokens);
      events.push({
        kind: 'step',
        status: evType === 'step_finish' ? 'done' : 'running',
        step_id: part.id ? String(part.id) : '',
        token_total: total,
      });
      if (evType === 'step_finish' && total) {
        events.push({ kind: 'text', text: '', token_total: total });
      }
      return events;
    }
  }

  if (evType === 'tool_result' && (payload.tool_use_id || payload.tool_id || payload.id)) {
    events.push({
      kind: 'tool_result',
      tool_use_id: String(payload.tool_use_id || payload.tool_id || payload.id),
      failed: payload.is_error === true || String(payload.status || '').toLowerCase() === 'error',
    });
    return events;
  }

  if (evType === 'error' || evType === 'failed' || payload.is_error === true) {
    const errMsg = extractErrorMessage(payload.error || payload.message || payload);
    events.push({ kind: 'error', text: errMsg });
    return events;
  }

  const textCandidates = [];
  const isDelta = payload.delta === true;
  for (const k of ['text', 'delta', 'content', 'result', 'message', 'output', 'response']) {
    const v = payload[k];
    if (typeof v === 'string' && v) {
      textCandidates.push(v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      collectFromNestedDict(v, textCandidates, events);
    } else if (Array.isArray(v)) {
      collectFromContentList(v, textCandidates, events);
    }
  }

  if (evType.includes('tool') || payload.tool_name || payload.tool) {
    events.push(...extractToolEvent(payload));
  }

  if (textCandidates.length > 0 && evType !== 'tool_result') {
    events.push({
      kind: 'text',
      text: textCandidates.join('\n'),
      is_delta: isDelta,
      is_final_text: evType === 'result',
    });
  }

  return events;
}

function parseStreamLine(line) {
  const stripped = String(line || '').trim();
  if (!stripped) return [];
  if (!stripped.startsWith('{')) {
    return [{ kind: 'text', text: String(line).replace(/\r?\n$/, '') }];
  }
  try {
    const payload = JSON.parse(stripped);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return [{ kind: 'text', text: String(line).replace(/\r?\n$/, '') }];
    }
    return parseJsonPayload(payload);
  } catch {
    return [{ kind: 'text', text: String(line).replace(/\r?\n$/, '') }];
  }
}

function expandHome(inputPath) {
  if (!inputPath) return '';
  if (inputPath === '~') return process.env.HOME || inputPath;
  if (inputPath.startsWith('~/')) {
    return path.join(process.env.HOME || '', inputPath.slice(2));
  }
  return inputPath;
}

function hasOpencodeAgentSync(workspaceRoot, agentName) {
  const candidates = [
    path.join(workspaceRoot, '.opencode', 'agent', `${agentName}.md`),
    path.join(workspaceRoot, '.opencode', 'agents', `${agentName}.md`),
  ];
  for (const p of candidates) {
    try {
      if (fs.statSync(p).isFile()) return true;
    } catch {
      // ignore
    }
  }
  const configFile = path.join(workspaceRoot, 'opencode.json');
  try {
    if (fs.statSync(configFile).isFile()) {
      const data = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
      const agents = data.agent || data.agents || {};
      return Boolean(agents && typeof agents === 'object' && Object.hasOwn(agents, agentName));
    }
  } catch {
    // ignore
  }
  return false;
}

function buildBackendCommand(backend, prompt, ctx, workspaceRoot, conversationId = '') {
  const model = ctx.model ? ctx.model.trim() : '';
  const repoRaw = ctx.repo_path ? ctx.repo_path.trim() : '';

  if (backend === 'agy') {
    const cmd = ['agy', '-p', prompt, '--output-format', 'stream-json', '--mode', ctx.mode || 'accept-edits'];
    if (conversationId) cmd.push('--conversation', conversationId);
    if (model) cmd.push('--model', model);
    if (repoRaw) {
      const repo = path.resolve(expandHome(repoRaw));
      if (fs.existsSync(repo) && repo !== path.resolve(workspaceRoot)) {
        cmd.push('--add-dir', repo);
      }
    }
    return { binary: 'agy', args: cmd.slice(1), cmd };
  }

  if (backend === 'opencode') {
    const cmd = ['opencode', 'run', '--format', 'json'];
    if (hasOpencodeAgentSync(workspaceRoot, 'qa-consultant')) {
      cmd.push('--agent', 'qa-consultant');
    }
    if (conversationId) cmd.push('--session', conversationId);
    if (model) cmd.push('--model', model);
    if (ctx.mode === 'auto') cmd.push('--auto');
    cmd.push(prompt);
    return { binary: 'opencode', args: cmd.slice(1), cmd };
  }

  if (backend === 'claude') {
    const cmd = ['claude', '-p', prompt, '--output-format', 'stream-json', '--verbose'];
    if (conversationId) cmd.push('--resume', conversationId);
    if (model) cmd.push('--model', model);
    if (repoRaw) {
      const repo = path.resolve(expandHome(repoRaw));
      if (fs.existsSync(repo)) {
        cmd.push('--add-dir', repo);
      }
    }
    return { binary: 'claude', args: cmd.slice(1), cmd };
  }

  if (backend === 'gemini') {
    const cmd = ['gemini', '-p', prompt, '--output-format', 'stream-json'];
    if (model) cmd.push('--model', model);
    return { binary: 'gemini', args: cmd.slice(1), cmd };
  }

  throw new Error(`Backend desconhecido: ${backend}`);
}

async function whichBinary(binary) {
  try {
    const { stdout } = await execFileAsync('which', [binary], { timeout: 2000 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function detectAvailableBackends() {
  const names = ['agy', 'opencode', 'claude', 'gemini'];
  const checks = await Promise.all(
    names.map(async (name) => ({ name, path: await whichBinary(name) }))
  );
  return checks.reduce((acc, item) => {
    acc[item.name] = Boolean(item.path);
    return acc;
  }, {});
}

function formatStderrText(rawStderr) {
  const lines = [];
  for (const raw of String(rawStderr || '').split(/\r?\n/)) {
    const stripped = raw.trim();
    if (!stripped) continue;
    if (stripped.startsWith('{')) {
      try {
        const data = JSON.parse(stripped);
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          const extracted = extractErrorMessage(data);
          if (extracted) {
            lines.push(extracted);
            continue;
          }
        }
      } catch {
        // fallback to plain line
      }
    }
    lines.push(stripped);
  }
  return lines.join('\n');
}

function runBackendTurn({
  backend,
  prompt,
  ctx,
  workspaceRoot,
  conversationId = '',
  onEvent,
  onProcess,
}) {
  return new Promise(async (resolve) => {
    const spec = buildBackendCommand(backend, prompt, ctx, workspaceRoot, conversationId);
    const binPath = await whichBinary(spec.binary);
    if (!binPath) {
      const availMap = await detectAvailableBackends();
      const avail = Object.entries(availMap)
        .filter(([, ok]) => ok)
        .map(([k]) => k);
      const hint = avail.length
        ? ` Backends disponíveis: ${avail.join(', ')}.`
        : ' Nenhum backend CLI encontrado no PATH.';
      onEvent({
        kind: 'error',
        text: `CLI '${spec.binary}' não encontrado no PATH. Selecione outro backend ou instale '${spec.binary}'.${hint}`,
      });
      onEvent({ kind: 'done' });
      resolve({ code: 127 });
      return;
    }

    let proc;
    try {
      proc = spawn(spec.binary, spec.args, {
        cwd: workspaceRoot,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      onEvent({ kind: 'error', text: `Falha ao iniciar '${spec.binary}': ${err.message}` });
      onEvent({ kind: 'done' });
      resolve({ code: 1 });
      return;
    }

    if (onProcess) onProcess(proc);

    let stdoutBuffer = '';
    const stderrChunks = [];
    let emittedError = false;
    let lastDuration = null;
    let lastTokens = null;

    const processLine = (line) => {
      const events = parseStreamLine(line);
      for (const ev of events) {
        if (ev.duration_seconds !== undefined && ev.duration_seconds !== null) {
          lastDuration = ev.duration_seconds;
        }
        if (ev.token_total !== undefined && ev.token_total !== null) {
          lastTokens = ev.token_total;
        }
        if (ev.kind === 'error') emittedError = true;
        onEvent(ev);
      }
    };

    proc.stdout.setEncoding('utf-8');
    proc.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk;
      let idx = stdoutBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = stdoutBuffer.slice(0, idx);
        stdoutBuffer = stdoutBuffer.slice(idx + 1);
        processLine(line);
        idx = stdoutBuffer.indexOf('\n');
      }
    });

    proc.stderr.setEncoding('utf-8');
    proc.stderr.on('data', (chunk) => {
      stderrChunks.push(chunk);
    });

    proc.on('error', (err) => {
      emittedError = true;
      onEvent({ kind: 'error', text: `Erro no processo '${spec.binary}': ${err.message}` });
    });

    proc.on('close', (code, signal) => {
      if (stdoutBuffer.trim()) {
        processLine(stdoutBuffer);
        stdoutBuffer = '';
      }
      const stderrText = formatStderrText(stderrChunks.join(''));
      if (code !== 0 && signal !== 'SIGTERM' && signal !== 'SIGKILL') {
        if (stderrText) {
          onEvent({ kind: 'error', text: `${stderrText} (código ${code})` });
        } else if (!emittedError) {
          onEvent({ kind: 'error', text: `Processo '${spec.binary}' finalizou com código ${code}.` });
        }
      } else if (stderrText && signal !== 'SIGTERM') {
        onEvent({ kind: 'warning', text: stderrText });
      }

      onEvent({
        kind: 'done',
        duration_seconds: lastDuration,
        token_total: lastTokens,
        cancelled: signal === 'SIGTERM' || signal === 'SIGKILL',
      });
      resolve({ code, signal });
    });
  });
}

module.exports = {
  buildInitialPrompt,
  detectPhaseFromOutput,
  extractErrorMessage,
  extractSessionId,
  parseStreamLine,
  buildBackendCommand,
  detectAvailableBackends,
  whichBinary,
  runBackendTurn,
};
