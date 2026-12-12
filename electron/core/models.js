'use strict';

const PHASE_LABELS = Object.freeze({
  idle: 'IDLE',
  discovery: 'FASE 0 · DESCOBERTA',
  clarification: 'FASE 0.5 · DÚVIDAS',
  gate1: 'GATE 1 · PLANO (GO/NO-GO)',
  phase2: 'FASE 2 · SWARM DESIGN',
  gate2: 'GATE 2 · EXECUÇÃO (GO/NO-GO)',
  phase3: 'FASE 3 · SWARM EXECUÇÃO',
  done: 'CONCLUÍDO',
  error: 'ERRO',
});

const PHASE_SHORT_LABELS = Object.freeze({
  idle: 'IDLE',
  discovery: 'Fase 0',
  clarification: 'Fase 0.5',
  gate1: 'Gate 1',
  phase2: 'Fase 2',
  gate2: 'Gate 2',
  phase3: 'Fase 3',
  done: 'Concluído',
  error: 'Erro',
});

const SKILL_TO_SQUAD = Object.freeze({
  'qa-swarm-orchestrator': 'Coordinator',
  'test-planning': 'Squad 1 · Discovery',
  'regression-analysis': 'Squad 1 · Discovery',
  'exploratory-testing': 'Squad 1 · Discovery',
  'test-coverage-optimization': 'Squad 1 · Discovery',
  'test-case-creation': 'Squad 2 · Design',
  'edge-case-generation': 'Squad 2 · Design',
  'playwright-frontend-testing': 'Squad 3 · Automation',
  'playwright-backend-testing': 'Squad 3 · Automation',
  'robot-framework-playwright-automation': 'Squad 3 · Automation',
  'maestro-automation': 'Squad 3 · Automation',
  'root-cause-analysis': 'Squad 4 · Triage & Report',
  'bug-reporting': 'Squad 4 · Triage & Report',
  'test-reports': 'Squad 4 · Triage & Report',
});

function inferSquadFromSkill(skill, hintText = '') {
  if (skill && SKILL_TO_SQUAD[skill]) {
    return SKILL_TO_SQUAD[skill];
  }
  const lower = String(hintText || '').toLowerCase();
  if (lower.includes('coordinator') || lower.includes('orchestr')) return 'Coordinator';
  if (lower.includes('explorat') || lower.includes('plan') || lower.includes('regress') || lower.includes('coverage')) {
    return 'Squad 1 · Discovery';
  }
  if (lower.includes('edge') || lower.includes('case') || lower.includes('design')) {
    return 'Squad 2 · Design';
  }
  if (
    lower.includes('playwright') ||
    lower.includes('robot') ||
    lower.includes('maestro') ||
    lower.includes('network') ||
    lower.includes('automation')
  ) {
    return 'Squad 3 · Automation';
  }
  if (lower.includes('rca') || lower.includes('root-cause') || lower.includes('bug') || lower.includes('report')) {
    return 'Squad 4 · Triage & Report';
  }
  return 'Swarm';
}

function inferSkillFromOutputPath(filePath) {
  const norm = String(filePath || '').replaceAll('\\', '/').toLowerCase();
  if (!norm) return '';

  const skillMatch = norm.match(/skills\/([a-z0-9-]+)\/skill\.md$/);
  if (skillMatch) return skillMatch[1];

  if (norm.includes('exploratory') || norm.includes('charter')) return 'exploratory-testing';
  if (norm.includes('edge_case') || norm.includes('edge-case')) return 'edge-case-generation';
  if (norm.includes('coverage')) return 'test-coverage-optimization';
  if (norm.includes('impact_analysis') || norm.includes('regression')) return 'regression-analysis';
  if (norm.includes('request_inventory') || norm.includes('network_capture') || norm.includes('api')) {
    return 'playwright-backend-testing';
  }
  if (norm.includes('output/test-plan/') || norm.includes('test plan')) return 'test-planning';
  if (norm.includes('output/bug-reports/rca') || norm.includes('rca_')) return 'root-cause-analysis';
  if (norm.includes('output/bug-reports/')) return 'bug-reporting';
  if (norm.includes('output/test-reports/') || norm.includes('qa_test_report')) return 'test-reports';
  if (norm.includes('output/test-cases/')) return 'test-case-creation';
  if (norm.endsWith('.robot')) return 'robot-framework-playwright-automation';
  if (norm.endsWith('.spec.ts') || norm.endsWith('.spec.js')) return 'playwright-frontend-testing';
  if ((norm.includes('maestro') || norm.includes('flows/')) && norm.endsWith('.yaml')) {
    return 'maestro-automation';
  }
  return '';
}

function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function createDefaultContext(overrides = {}) {
  return {
    jira_key: '',
    repo_path: '',
    docs_path: '',
    target_url: '',
    environment: 'local',
    stack: 'auto',
    prompt: '',
    attachments: [],
    backend: 'agy',
    model: '',
    mode: 'accept-edits',
    ...overrides,
    attachments: Array.isArray(overrides.attachments) ? [...overrides.attachments] : [],
  };
}

function normalizeContext(data = {}) {
  const defaults = createDefaultContext();
  const result = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (key === 'attachments') {
      result.attachments = Array.isArray(data.attachments)
        ? data.attachments.map((item) => String(item))
        : [];
    } else if (data[key] !== undefined && data[key] !== null) {
      result[key] = String(data[key]);
    }
  }
  return result;
}

function hasAnyContextInput(ctx) {
  if (!ctx) return false;
  return Boolean(
    (ctx.jira_key && ctx.jira_key.trim()) ||
      (ctx.repo_path && ctx.repo_path.trim()) ||
      (ctx.docs_path && ctx.docs_path.trim()) ||
      (ctx.target_url && ctx.target_url.trim()) ||
      (ctx.prompt && ctx.prompt.trim()) ||
      (Array.isArray(ctx.attachments) && ctx.attachments.length > 0)
  );
}

function createChatMessage(role, content, level = 'info', timestamp = utcNowIso()) {
  return {
    role,
    content,
    timestamp,
    level,
  };
}

function normalizeWorkerRecord(w) {
  if (!w || typeof w !== 'object') return null;
  return {
    worker_id: String(w.worker_id || ''),
    role: String(w.role || w.worker_id || 'Worker'),
    squad: String(w.squad || 'Swarm'),
    skill: String(w.skill || '-'),
    phase: String(w.phase || ''),
    status: String(w.status || 'done'),
    started_at: String(w.started_at || ''),
    ended_at: String(w.ended_at || ''),
    detail: String(w.detail || ''),
    output_file: String(w.output_file || ''),
    duration_seconds: typeof w.duration_seconds === 'number' ? w.duration_seconds : null,
    is_coordinator: Boolean(w.is_coordinator),
  };
}

function normalizeEventRecord(ev) {
  if (!ev || typeof ev !== 'object') return null;
  return {
    kind: String(ev.kind || 'tool_call'),
    text: String(ev.text || ''),
    timestamp: String(ev.timestamp || ''),
  };
}

function normalizeSessionRecord(data) {
  const now = utcNowIso();
  const msgs = Array.isArray(data.messages)
    ? data.messages.map((m) => ({
        role: m.role || 'system',
        content: String(m.content ?? ''),
        timestamp: m.timestamp || now,
        level: m.level || 'info',
      }))
    : [];

  const workers = Array.isArray(data.workers)
    ? data.workers.map(normalizeWorkerRecord).filter((w) => w && w.worker_id)
    : [];

  const events = Array.isArray(data.events)
    ? data.events.map(normalizeEventRecord).filter(Boolean).slice(-300)
    : [];

  return {
    session_id: String(data.session_id),
    backend: data.backend || 'agy',
    conversation_id: data.conversation_id || '',
    phase: data.phase || 'idle',
    context: normalizeContext(data.context || {}),
    messages: msgs,
    workers,
    events,
    created_at: data.created_at || now,
    updated_at: data.updated_at || now,
  };
}

module.exports = {
  PHASE_LABELS,
  PHASE_SHORT_LABELS,
  SKILL_TO_SQUAD,
  inferSquadFromSkill,
  inferSkillFromOutputPath,
  utcNowIso,
  createDefaultContext,
  normalizeContext,
  hasAnyContextInput,
  createChatMessage,
  normalizeWorkerRecord,
  normalizeSessionRecord,
};
