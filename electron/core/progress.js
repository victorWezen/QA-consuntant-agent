'use strict';

const {
  PHASE_LABELS,
  PHASE_SHORT_LABELS,
  inferSkillFromOutputPath,
  inferSquadFromSkill,
  utcNowIso,
} = require('./models');

const PIPELINE_STAGES = Object.freeze([
  { id: 'discovery', label: 'F0 Descoberta', optional: false },
  { id: 'clarification', label: 'F0.5 Dúvidas', optional: true },
  { id: 'gate1', label: 'Gate 1', optional: false },
  { id: 'phase2', label: 'F2 Design', optional: false },
  { id: 'gate2', label: 'Gate 2', optional: false },
  { id: 'phase3', label: 'F3 Execução', optional: false },
  { id: 'done', label: 'Concluído', optional: false },
]);

const STAGE_ORDER = Object.freeze({
  idle: -1,
  discovery: 0,
  clarification: 1,
  gate1: 2,
  phase2: 3,
  gate2: 4,
  phase3: 5,
  done: 6,
  error: -1,
});

function computeStageStates(currentPhase, activeTurn = false, lastKnownPhase = 'discovery') {
  const phase = currentPhase || 'idle';
  const effectivePhase = phase === 'error' ? lastKnownPhase || 'discovery' : phase;
  const targetIdx = STAGE_ORDER[effectivePhase] ?? -1;

  return PIPELINE_STAGES.map((stage) => {
    if (stage.optional && effectivePhase !== 'clarification') {
      return null;
    }

    const idx = STAGE_ORDER[stage.id];
    let state = 'pending';

    if (phase === 'idle') {
      state = 'pending';
    } else if (phase === 'done') {
      state = 'done';
    } else if (phase === 'error') {
      if (idx < targetIdx) state = 'done';
      else if (idx === targetIdx) state = 'error';
    } else if (idx < targetIdx) {
      state = 'done';
    } else if (idx === targetIdx) {
      if (!activeTurn && (stage.id === 'gate1' || stage.id === 'gate2' || stage.id === 'clarification')) {
        state = 'gate';
      } else {
        state = 'active';
      }
    }

    return {
      id: stage.id,
      label: stage.label,
      state,
    };
  }).filter(Boolean);
}

function summarizeWorkers(workers = [], phaseFilter = '') {
  const list = Array.isArray(workers) ? workers : [];
  const scoped = phaseFilter ? list.filter((w) => !w.phase || w.phase === phaseFilter) : list;
  const source = scoped.length > 0 ? scoped : list;

  let running = 0;
  let completed = 0;
  let failed = 0;

  for (const w of source) {
    if (w.status === 'running') running++;
    else if (w.status === 'done') completed++;
    else if (w.status === 'failed') failed++;
  }

  return {
    total: source.length,
    running,
    completed,
    failed,
    subWorkers: source.filter((w) => !w.is_coordinator),
  };
}

function createProgressTracker(phase = 'idle', startedAt = utcNowIso()) {
  const isExecution = ['discovery', 'clarification', 'phase2', 'phase3'].includes(phase);
  return {
    phase,
    lastKnownPhase: isExecution ? phase : 'discovery',
    startedAt: isExecution ? startedAt : '',
    stepsStarted: 0,
    stepsCompleted: 0,
    toolsStarted: 0,
    toolsCompleted: 0,
    textStarted: false,
    textChars: 0,
    maxPercentSeen: isExecution ? 8 : phase === 'done' || phase === 'gate1' || phase === 'gate2' ? 100 : 0,
    activity: isExecution ? `Iniciando ${PHASE_SHORT_LABELS[phase] || phase}...` : '',
  };
}

function computeRunningPercent(tracker, workers = []) {
  const { subWorkers } = summarizeWorkers(workers, tracker.phase);
  const activityUnits =
    tracker.stepsCompleted +
    tracker.toolsCompleted +
    tracker.stepsStarted * 0.4 +
    tracker.toolsStarted * 0.3;
  const activityScore = 1 - Math.exp(-activityUnits / 6);

  let raw = 8 + 74 * activityScore;

  if (subWorkers.length > 0) {
    let doneCount = 0;
    let runningCount = 0;
    for (const w of subWorkers) {
      if (w.status === 'done' || w.status === 'failed') doneCount++;
      else if (w.status === 'running') runningCount++;
    }
    const workerScore = (doneCount + runningCount * 0.25) / subWorkers.length;
    raw = 12 + 78 * (0.65 * workerScore + 0.35 * activityScore);

    if (tracker.textStarted && runningCount === 0) {
      raw = Math.max(raw, 78 + Math.min(14, Math.floor(tracker.textChars / 400)));
    }
  } else if (tracker.textStarted) {
    raw = Math.max(raw, 75 + Math.min(18, Math.floor(tracker.textChars / 350)));
  }

  const clamped = Math.min(95, Math.max(8, Math.round(raw)));
  tracker.maxPercentSeen = Math.max(tracker.maxPercentSeen, clamped);
  return tracker.maxPercentSeen;
}

function advanceProgressTracker(tracker, event, workers = []) {
  if (!tracker || !event) return tracker;

  if (event.kind === 'step') {
    if (event.status === 'done') {
      tracker.stepsCompleted++;
    } else {
      tracker.stepsStarted++;
      if (!tracker.activity || tracker.activity.startsWith('Iniciando')) {
        tracker.activity = `Executando etapa ${tracker.stepsStarted}...`;
      }
    }
  } else if (event.kind === 'subagent') {
    if (event.worker_status === 'done' || event.worker_status === 'failed') {
      tracker.toolsCompleted++;
      tracker.activity = `Worker concluído: ${event.worker_role || event.tool_name || 'worker'}`;
    } else {
      tracker.toolsStarted++;
      tracker.activity = `Worker ativo: ${event.worker_role || event.tool_name || 'worker'}`;
    }
  } else if (event.kind === 'tool_call') {
    if (event.status === 'done' || event.status === 'failed') {
      tracker.toolsCompleted++;
    } else {
      tracker.toolsStarted++;
    }
    const target = event.skill_name || event.output_file || event.tool_name || 'ferramenta';
    tracker.activity = `Executando ${event.tool_name || 'tool'}: ${target}`;
  } else if (event.kind === 'tool_result') {
    tracker.toolsCompleted++;
  } else if (event.kind === 'text' && event.text) {
    tracker.textStarted = true;
    tracker.textChars += event.text.length;
    tracker.activity = 'Consolidando resposta da fase...';
  } else if (event.kind === 'error') {
    tracker.activity = event.text ? String(event.text).slice(0, 90) : 'Erro na execução';
  }

  computeRunningPercent(tracker, workers);
  return tracker;
}

function buildProgressSnapshot({
  phase = 'idle',
  tracker = null,
  workers = [],
  activeTurn = false,
  activityOverride = '',
} = {}) {
  const summary = summarizeWorkers(workers);
  const label = PHASE_LABELS[phase] || phase;
  const lastKnown = tracker?.lastKnownPhase || (['discovery', 'phase2', 'phase3'].includes(phase) ? phase : 'discovery');

  let percent = 0;
  let status = 'idle';
  let activity = activityOverride || tracker?.activity || '';

  if (activeTurn) {
    status = 'running';
    percent = tracker ? computeRunningPercent(tracker, workers) : 8;
    if (!activity) {
      activity = `Executando ${PHASE_SHORT_LABELS[phase] || phase}...`;
    }
  } else if (phase === 'gate1') {
    status = 'gate';
    percent = 100;
    activity = activity || 'Fase 0/1 concluída — Aguardando aprovação GO/NO-GO no Gate 1';
  } else if (phase === 'gate2') {
    status = 'gate';
    percent = 100;
    activity = activity || 'Fase 2 concluída — Aguardando aprovação GO/NO-GO no Gate 2';
  } else if (phase === 'clarification') {
    status = 'gate';
    percent = 100;
    activity = activity || 'Fase 0.5 — Aguardando esclarecimentos do usuário';
  } else if (phase === 'done') {
    status = 'done';
    percent = 100;
    activity = activity || 'Execução do Swarm concluída com sucesso';
  } else if (phase === 'error') {
    status = 'error';
    percent = tracker?.maxPercentSeen || 0;
    activity = activity || 'Execução interrompida com erro';
  } else if (phase === 'idle') {
    status = 'idle';
    percent = 0;
    activity = activity || 'Pronto para iniciar o Swarm';
  } else {
    status = summary.total > 0 ? 'done' : 'idle';
    percent = summary.total > 0 ? 100 : 0;
    activity = activity || `${label}`;
  }

  return {
    phase,
    label,
    percent,
    status,
    activity,
    startedAt: activeTurn ? tracker?.startedAt || utcNowIso() : '',
    updatedAt: utcNowIso(),
    runningWorkers: summary.running,
    completedWorkers: summary.completed,
    failedWorkers: summary.failed,
    totalWorkers: summary.total,
    stages: computeStageStates(phase, activeTurn, lastKnown),
  };
}

function extractDeliverablesFromText(text) {
  const results = [];
  const seen = new Set();
  const re = /`((?:\.\/)?(?:output|tests|Artifacts)\/[^`\s)]+)`/g;
  let match;
  while ((match = re.exec(String(text || ''))) !== null) {
    const clean = match[1].replace(/^\.\//, '');
    if (!seen.has(clean)) {
      seen.add(clean);
      results.push(clean);
    }
  }
  return results;
}

function reconstructSessionMonitorData(session) {
  const workers = [];
  const events = [];
  const workerMap = new Map();

  const messages = Array.isArray(session?.messages) ? session.messages : [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || msg.role !== 'coordinator') continue;

    const text = String(msg.content || '');
    const lower = text.toLowerCase();
    const ts = msg.timestamp || session.updated_at || utcNowIso();

    let msgPhase = 'discovery';
    if (/fase\s*3|execu[cç][aã]o\s+e\s+consolida/i.test(lower)) msgPhase = 'phase3';
    else if (/fase\s*2|manifesto de execu/i.test(lower)) msgPhase = 'phase2';
    else if (/fase\s*0|descoberta|plano de execu/i.test(lower)) msgPhase = 'discovery';

    // Coordinator entry per phase
    const coordId = `coord-${msgPhase}`;
    if (!workerMap.has(coordId)) {
      const coord = {
        worker_id: coordId,
        role: `Coordinator (${PHASE_SHORT_LABELS[msgPhase] || msgPhase})`,
        squad: 'Coordinator',
        skill: 'qa-swarm-orchestrator',
        phase: msgPhase,
        status: 'done',
        started_at: ts,
        ended_at: ts,
        detail: 'Sessão reconstruída do histórico',
        output_file: '',
        duration_seconds: null,
        is_coordinator: true,
      };
      workerMap.set(coordId, coord);
      workers.push(coord);
    }

    // Parse Gate 1 topology table rows: | Worker A (...) | `skill` | ... | ... | `output` |
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim().startsWith('|')) continue;
      const cols = line
        .split('|')
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      if (
        cols.length >= 2 &&
        /worker/i.test(cols[0]) &&
        !/^worker(?:\s*\/\s*squad)?$/i.test(cols[0]) &&
        !/^:?-+:?$/.test(cols[0])
      ) {
        const roleName = cols[0].replaceAll('`', '');
        const rawSkill = cols[1].replaceAll('`', '').trim();
        const skillMatch = rawSkill.match(/([a-z0-9-]+-[a-z0-9-]+)/i);
        const skill = skillMatch ? skillMatch[1] : '-';
        const output = cols[cols.length - 1].replaceAll('`', '').replace(/^\.\//, '');
        const wid = `hist-${roleName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        const existingBySkill =
          skill !== '-' ? workers.find((w) => !w.is_coordinator && w.phase === 'phase2' && w.skill === skill) : null;
        if (existingBySkill) {
          existingBySkill.role = roleName;
          existingBySkill.squad = inferSquadFromSkill(skill, roleName);
          if (cols[2]) existingBySkill.detail = cols[2].slice(0, 60);
          if (!existingBySkill.output_file && output.includes('/')) existingBySkill.output_file = output;
        } else if (!workerMap.has(wid)) {
          const w = {
            worker_id: wid,
            role: roleName,
            squad: inferSquadFromSkill(skill, roleName),
            skill,
            phase: 'phase2',
            status: 'done',
            started_at: ts,
            ended_at: ts,
            detail: cols[2] ? cols[2].slice(0, 60) : 'Design Swarm',
            output_file: output.includes('/') ? output : '',
            duration_seconds: null,
            is_coordinator: false,
          };
          workerMap.set(wid, w);
          workers.push(w);
        }
      }
    }

    // Parse deliverables in Phase 2 / Phase 3
    if (msgPhase === 'phase2' || msgPhase === 'phase3') {
      const files = extractDeliverablesFromText(text);
      for (const filePath of files) {
        const skill = inferSkillFromOutputPath(filePath);
        const existingBySkill = workers.find(
          (w) => !w.is_coordinator && w.phase === msgPhase && skill && w.skill === skill
        );
        if (existingBySkill) {
          if (!existingBySkill.output_file) existingBySkill.output_file = filePath;
          continue;
        }
        const wid = `hist-${msgPhase}-${skill || pathSlug(filePath)}`;
        if (!workerMap.has(wid)) {
          const w = {
            worker_id: wid,
            role: skill ? `Worker · ${skill}` : `Worker · ${filePath.split('/').pop()}`,
            squad: inferSquadFromSkill(skill, filePath),
            skill: skill || '-',
            phase: msgPhase,
            status: 'done',
            started_at: ts,
            ended_at: ts,
            detail: msgPhase === 'phase3' ? 'Execução / Consolidação' : 'Design / Análise',
            output_file: filePath,
            duration_seconds: null,
            is_coordinator: false,
          };
          workerMap.set(wid, w);
          workers.push(w);
        }
      }
    }

    events.push({
      kind: 'subagent',
      text: `[Histórico] ${PHASE_LABELS[msgPhase] || msgPhase} registrada`,
      timestamp: ts,
    });
  }

  return { workers, events };
}

function pathSlug(p) {
  return String(p || 'item')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 32);
}

module.exports = {
  PIPELINE_STAGES,
  computeStageStates,
  summarizeWorkers,
  createProgressTracker,
  advanceProgressTracker,
  buildProgressSnapshot,
  reconstructSessionMonitorData,
};
