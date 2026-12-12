'use strict';

const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');

const {
  PHASE_LABELS,
  PHASE_SHORT_LABELS,
  createChatMessage,
  hasAnyContextInput,
  inferSquadFromSkill,
  normalizeContext,
  utcNowIso,
} = require('./core/models');
const {
  advanceProgressTracker,
  buildProgressSnapshot,
  createProgressTracker,
  reconstructSessionMonitorData,
} = require('./core/progress');
const { HELP_TEXT, SLASH_SUGGESTIONS, parseSlashCommand } = require('./core/slashCommands');
const {
  buildInitialPrompt,
  detectAvailableBackends,
  detectPhaseFromOutput,
  runBackendTurn,
} = require('./core/backends');
const { SessionStore } = require('./core/storage');
const {
  collectChangesSummary,
  getChangeDetail,
  openExternalEditor,
} = require('./core/workspaceInspector');
const { listSkills, readSkillContent } = require('./core/skillsCatalog');

const workspaceRoot = path.resolve(process.env.QA_SWARM_WORKSPACE || process.cwd());
const store = new SessionStore(workspaceRoot);

let mainWindow = null;
let currentSession = store.newSession();
let swarmWorkers = new Map();
let sessionEvents = [];
let progressTracker = createProgressTracker(currentSession.phase);
let currentProgress = buildProgressSnapshot({ phase: currentSession.phase, tracker: progressTracker, workers: [] });
let cachedChanges = [];
let cachedSkills = [];
let activeProc = null;
let activeTurn = false;
let stopRequested = false;
let lastGateText = '';

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function serializeWorkers() {
  return Array.from(swarmWorkers.values());
}

function computeDurationSeconds(startedAt, endedAt) {
  const s = Date.parse(startedAt);
  const e = Date.parse(endedAt);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  return Math.max(0, (e - s) / 1000);
}

function finalizeWorkerStatus(worker, status, endedAt = utcNowIso(), explicitDuration = null) {
  worker.status = status;
  worker.ended_at = endedAt;
  worker.duration_seconds =
    explicitDuration !== null && explicitDuration !== undefined
      ? explicitDuration
      : worker.duration_seconds ?? computeDurationSeconds(worker.started_at, endedAt);
}

function buildPublicState(extra = {}) {
  const workers = serializeWorkers();
  currentProgress = buildProgressSnapshot({
    phase: currentSession.phase,
    tracker: progressTracker,
    workers,
    activeTurn,
    activityOverride: extra.activityOverride || '',
  });
  return {
    session: currentSession,
    workers,
    events: sessionEvents,
    progress: currentProgress,
    changes: cachedChanges,
    lastGateText,
    activeTurn,
    phaseLabels: PHASE_LABELS,
    ...extra,
  };
}

function appendMessage(role, content, level = 'info') {
  const msg = createChatMessage(role, content, level);
  currentSession.messages.push(msg);
  return msg;
}

async function refreshChangesList(repoPathOverride) {
  const repo = repoPathOverride !== undefined ? repoPathOverride : currentSession.context.repo_path;
  cachedChanges = await collectChangesSummary(workspaceRoot, repo);
  return cachedChanges;
}

async function launchTurn(prompt, nextPhase, displayUser = null) {
  if (activeTurn) {
    return {
      ok: false,
      message: 'Já existe uma execução em andamento. Pare ou aguarde antes de iniciar outra.',
    };
  }

  activeTurn = true;
  stopRequested = false;
  currentSession.phase = nextPhase;
  progressTracker = createProgressTracker(nextPhase);

  const activeExecutionPhases = new Set(['discovery', 'clarification', 'phase2', 'phase3']);
  if (activeExecutionPhases.has(nextPhase)) {
    const coordId = `coord-${nextPhase}`;
    const existingCoord = swarmWorkers.get(coordId);
    swarmWorkers.set(coordId, {
      worker_id: coordId,
      role: `Coordinator (${PHASE_SHORT_LABELS[nextPhase] || nextPhase})`,
      squad: 'Coordinator',
      skill: 'qa-swarm-orchestrator',
      phase: nextPhase,
      status: 'running',
      started_at: existingCoord?.started_at || utcNowIso(),
      ended_at: '',
      detail: 'Orquestrando fase...',
      output_file: existingCoord?.output_file || '',
      duration_seconds: null,
      is_coordinator: true,
    });
  }

  const userMsg = appendMessage('user', displayUser || prompt);
  currentSession.workers = serializeWorkers();
  currentSession.events = sessionEvents.slice(-300);
  await store.save(currentSession);

  sendToRenderer('swarm:state-sync', buildPublicState({ appendedMessage: userMsg }));

  const collectedText = [];
  let pendingTextDelta = '';
  const pendingEvents = [];
  const pendingWorkerIds = new Set();
  let flushTimer = null;

  const pushEvent = (evObj) => {
    pendingEvents.push(evObj);
    sessionEvents.push(evObj);
    if (sessionEvents.length > 300) {
      sessionEvents.splice(0, sessionEvents.length - 300);
    }
  };

  const flushBatch = () => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (!pendingTextDelta && pendingEvents.length === 0 && pendingWorkerIds.size === 0) {
      return;
    }
    const workersUpdated = [];
    for (const wid of pendingWorkerIds) {
      const w = swarmWorkers.get(wid);
      if (w) workersUpdated.push(w);
    }
    currentProgress = buildProgressSnapshot({
      phase: currentSession.phase,
      tracker: progressTracker,
      workers: serializeWorkers(),
      activeTurn,
    });
    const batch = {
      textDelta: pendingTextDelta,
      events: pendingEvents.splice(0, pendingEvents.length),
      workersUpdated,
      progress: currentProgress,
      conversationId: currentSession.conversation_id,
    };
    pendingTextDelta = '';
    pendingWorkerIds.clear();
    sendToRenderer('swarm:stream-batch', batch);
  };

  const scheduleFlush = () => {
    if (!flushTimer) {
      flushTimer = setTimeout(flushBatch, 45);
    }
  };

  // Run async turn without blocking IPC call return
  (async () => {
    try {
      await runBackendTurn({
        backend: currentSession.context.backend,
        prompt,
        ctx: currentSession.context,
        workspaceRoot,
        conversationId: currentSession.conversation_id,
        onProcess: (proc) => {
          activeProc = proc;
        },
        onEvent: (ev) => {
          if (ev.kind === 'session_id' && ev.session_id) {
            currentSession.conversation_id = ev.session_id;
            scheduleFlush();
          } else if (ev.kind === 'subagent') {
            const wid = ev.worker_id || `w-${swarmWorkers.size + 1}`;
            const existing = swarmWorkers.get(wid);
            const wStatus = ev.worker_status || 'running';
            const startedAt = existing?.started_at || utcNowIso();
            const isTerminal = wStatus === 'done' || wStatus === 'failed';
            const endedAt = isTerminal ? utcNowIso() : '';
            const skill = ev.worker_skill && ev.worker_skill !== '-' ? ev.worker_skill : existing?.skill || '-';
            swarmWorkers.set(wid, {
              worker_id: wid,
              role: ev.worker_role || existing?.role || wid,
              squad: ev.worker_squad || existing?.squad || inferSquadFromSkill(skill, ev.worker_role),
              skill,
              phase: existing?.phase || nextPhase,
              status: wStatus,
              started_at: startedAt,
              ended_at: endedAt,
              detail: ev.detail || ev.tool_name || existing?.detail || '',
              output_file: ev.output_file || existing?.output_file || '',
              duration_seconds: isTerminal
                ? ev.duration_seconds ?? computeDurationSeconds(startedAt, endedAt) ?? existing?.duration_seconds ?? null
                : null,
              is_coordinator: false,
            });
            pendingWorkerIds.add(wid);
            pushEvent({ kind: 'subagent', text: ev.text, timestamp: utcNowIso() });
            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            scheduleFlush();
          } else if (ev.kind === 'tool_result') {
            const existing = ev.tool_use_id ? swarmWorkers.get(ev.tool_use_id) : null;
            if (existing && existing.status === 'running') {
              finalizeWorkerStatus(existing, ev.failed ? 'failed' : 'done');
              pendingWorkerIds.add(existing.worker_id);
            }
            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            scheduleFlush();
          } else if (ev.kind === 'tool_call') {
            pushEvent({ kind: 'tool_call', text: ev.text, timestamp: utcNowIso() });

            if (ev.skill_name && activeExecutionPhases.has(nextPhase)) {
              const skillWid = `skill-${nextPhase}-${ev.skill_name}`;
              for (const [wid, w] of swarmWorkers.entries()) {
                if (wid.startsWith(`skill-${nextPhase}-`) && wid !== skillWid && w.status === 'running') {
                  finalizeWorkerStatus(w, 'done');
                  pendingWorkerIds.add(wid);
                }
              }
              const existingSkill = swarmWorkers.get(skillWid);
              const wStatus = ev.status === 'failed' ? 'failed' : 'running';
              const startedAt = existingSkill?.started_at || utcNowIso();
              swarmWorkers.set(skillWid, {
                worker_id: skillWid,
                role: existingSkill?.role || `Worker · ${ev.skill_name}`,
                squad: inferSquadFromSkill(ev.skill_name),
                skill: ev.skill_name,
                phase: nextPhase,
                status: wStatus,
                started_at: startedAt,
                ended_at: wStatus === 'failed' ? utcNowIso() : '',
                detail: ev.tool_name || existingSkill?.detail || '',
                output_file: ev.output_file || existingSkill?.output_file || '',
                duration_seconds:
                  wStatus === 'failed'
                    ? ev.duration_seconds ?? computeDurationSeconds(startedAt, utcNowIso())
                    : null,
                is_coordinator: false,
              });
              pendingWorkerIds.add(skillWid);
            }

            const allWorkers = Array.from(swarmWorkers.values());
            let targetWorker = null;
            for (let i = allWorkers.length - 1; i >= 0; i--) {
              if (allWorkers[i].status === 'running' && !allWorkers[i].is_coordinator) {
                targetWorker = allWorkers[i];
                break;
              }
            }
            if (!targetWorker) {
              targetWorker = swarmWorkers.get(`coord-${nextPhase}`) || allWorkers.find((w) => w.status === 'running');
            }
            if (targetWorker) {
              if (ev.output_file) targetWorker.output_file = ev.output_file;
              if (ev.tool_name) targetWorker.detail = ev.tool_name;
              pendingWorkerIds.add(targetWorker.worker_id);
            }

            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            scheduleFlush();
          } else if (ev.kind === 'step') {
            const coord = swarmWorkers.get(`coord-${nextPhase}`);
            if (coord && coord.status === 'running' && ev.status === 'running') {
              coord.detail = `Etapa ${progressTracker.stepsStarted + 1} em andamento...`;
              pendingWorkerIds.add(coord.worker_id);
            }
            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            scheduleFlush();
          } else if (ev.kind === 'warning') {
            pushEvent({ kind: 'warning', text: ev.text, timestamp: utcNowIso() });
            scheduleFlush();
          } else if (ev.kind === 'text') {
            if (ev.text) {
              if (ev.is_final_text) {
                // Only add final response if deltas didn't already capture it identically
                const joined = collectedText.join('');
                if (!joined.trim()) {
                  collectedText.push(ev.text);
                  pendingTextDelta += ev.text;
                }
              } else {
                collectedText.push(ev.text);
                pendingTextDelta += ev.text;
              }
              advanceProgressTracker(progressTracker, ev, serializeWorkers());
              scheduleFlush();
            }
          } else if (ev.kind === 'error') {
            currentSession.phase = 'error';
            for (const [wid, w] of swarmWorkers.entries()) {
              if (w.status === 'running') {
                finalizeWorkerStatus(w, 'failed');
                pendingWorkerIds.add(wid);
              }
            }
            const errMsg = appendMessage('system', `[Erro] ${ev.text}`, 'error');
            pushEvent({ kind: 'error', text: ev.text, timestamp: utcNowIso() });
            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            flushBatch();
            sendToRenderer('swarm:state-sync', buildPublicState({ appendedMessage: errMsg }));
          } else if (ev.kind === 'done') {
            for (const [wid, w] of swarmWorkers.entries()) {
              if (w.status === 'running') {
                finalizeWorkerStatus(
                  w,
                  ev.cancelled ? 'failed' : 'done',
                  utcNowIso(),
                  w.is_coordinator ? ev.duration_seconds : null
                );
                pendingWorkerIds.add(wid);
              }
            }
            advanceProgressTracker(progressTracker, ev, serializeWorkers());
            flushBatch();
          }
        },
      });

      for (const w of swarmWorkers.values()) {
        if (w.status === 'running') {
          finalizeWorkerStatus(w, stopRequested ? 'failed' : 'done');
        }
      }

      const fullReply = collectedText.join(collectedText.some((c) => c.includes('\n')) ? '' : '\n').trim();
      let appendedMsg = null;
      if (stopRequested) {
        currentSession.phase = 'idle';
        appendedMsg = appendMessage('system', 'Execução interrompida pelo usuário.', 'warning');
      } else if (fullReply) {
        appendedMsg = appendMessage('coordinator', fullReply);
        let inferred = detectPhaseFromOutput(fullReply, currentSession.phase);
        if (inferred === currentSession.phase && currentSession.phase === 'phase3') {
          inferred = 'done';
        }
        currentSession.phase = inferred;
        if (inferred === 'gate1' || inferred === 'gate2') {
          lastGateText = fullReply;
        }
      }

      activeProc = null;
      activeTurn = false;
      currentSession.workers = serializeWorkers();
      currentSession.events = sessionEvents.slice(-300);
      await refreshChangesList();
      await store.save(currentSession);
      const sessions = await store.listSessions();

      sendToRenderer(
        'swarm:state-sync',
        buildPublicState({
          appendedMessage: appendedMsg,
          sessions,
          turnFinished: true,
        })
      );
    } catch (err) {
      activeProc = null;
      activeTurn = false;
      currentSession.phase = 'error';
      for (const w of swarmWorkers.values()) {
        if (w.status === 'running') {
          finalizeWorkerStatus(w, 'failed');
        }
      }
      currentSession.workers = serializeWorkers();
      currentSession.events = sessionEvents.slice(-300);
      const errMsg = appendMessage('system', `[Erro inesperado] ${err.message}`, 'error');
      await store.save(currentSession);
      sendToRenderer('swarm:state-sync', buildPublicState({ appendedMessage: errMsg, turnFinished: true }));
    }
  })();

  return { ok: true };
}

function stopActiveProcess() {
  if (!activeProc) return false;
  stopRequested = true;
  const proc = activeProc;
  try {
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (!proc.killed) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }, 1500);
  } catch {
    // ignore
  }
  return true;
}

function registerIpcHandlers() {
  ipcMain.handle('app:init', async () => {
    const [backends, skills, sessions, changes] = await Promise.all([
      detectAvailableBackends(),
      listSkills(workspaceRoot),
      store.listSessions(),
      refreshChangesList(),
    ]);
    cachedSkills = skills;
    if (currentSession.messages.length === 0) {
      appendMessage(
        'system',
        'QA Swarm Desktop pronta. Preencha o contexto acima ou use comandos `/slash` (`/help` para ajuda).'
      );
    }
    return {
      workspaceRoot,
      availableBackends: backends,
      skills: cachedSkills,
      sessions,
      slashSuggestions: SLASH_SUGGESTIONS,
      ...buildPublicState({ changes }),
    };
  });

  ipcMain.handle('context:update', async (_ev, rawCtx) => {
    currentSession.context = normalizeContext(rawCtx);
    currentSession.backend = currentSession.context.backend;
    return {
      session: currentSession,
      phaseLabels: PHASE_LABELS,
    };
  });

  ipcMain.handle('chat:submit', async (_ev, rawText, rawCtx) => {
    if (rawCtx) {
      currentSession.context = normalizeContext(rawCtx);
      currentSession.backend = currentSession.context.backend;
    }

    const trimmed = String(rawText || '').trim();
    if (!trimmed) return { ok: false };

    const parsed = parseSlashCommand(trimmed, currentSession.context);
    currentSession.backend = currentSession.context.backend;

    if (parsed.action === 'help') {
      const msg = appendMessage('system', parsed.feedback || HELP_TEXT);
      return { ok: true, state: buildPublicState({ appendedMessage: msg }) };
    }
    if (parsed.action === 'error') {
      const msg = appendMessage('system', parsed.feedback, 'warning');
      return { ok: true, state: buildPublicState({ appendedMessage: msg }) };
    }
    if (parsed.action === 'updated_context' || parsed.action === 'clear') {
      const msg = appendMessage('system', parsed.feedback);
      await store.save(currentSession);
      return { ok: true, state: buildPublicState({ appendedMessage: msg }) };
    }
    if (parsed.action === 'start') {
      return startSwarmInternal();
    }
    if (parsed.action === 'go') {
      return sendDecisionInternal('GO');
    }
    if (parsed.action === 'nogo') {
      return sendDecisionInternal('NO-GO');
    }
    if (parsed.action === 'revise') {
      return sendRevisionInternal(parsed.payload);
    }

    if (currentSession.phase === 'idle' && !currentSession.conversation_id) {
      currentSession.context.prompt = currentSession.context.prompt
        ? `${currentSession.context.prompt}\n${trimmed}`
        : trimmed;
      return startSwarmInternal();
    }

    const nextPhase = currentSession.phase === 'clarification' ? 'discovery' : currentSession.phase;
    return launchTurn(trimmed, nextPhase);
  });

  async function startSwarmInternal() {
    if (activeTurn) {
      const msg = appendMessage(
        'system',
        'Já existe uma execução em andamento. Pare ou aguarde antes de iniciar outra.',
        'warning'
      );
      return { ok: false, state: buildPublicState({ appendedMessage: msg }) };
    }
    if (!hasAnyContextInput(currentSession.context)) {
      const msg = appendMessage(
        'system',
        'Informe ao menos um campo de contexto (Jira, Repositório, Doc, URL ou Prompt) antes de iniciar.',
        'warning'
      );
      return { ok: false, state: buildPublicState({ appendedMessage: msg }) };
    }
    swarmWorkers.clear();
    sessionEvents = [];
    const prompt = buildInitialPrompt(currentSession.context, workspaceRoot);
    return launchTurn(prompt, 'discovery', 'Iniciar Swarm com o contexto configurado.');
  }

  async function sendDecisionInternal(decision) {
    if (activeTurn) {
      const msg = appendMessage(
        'system',
        'Aguarde a conclusão do turno atual antes de enviar decisão.',
        'warning'
      );
      return { ok: false, state: buildPublicState({ appendedMessage: msg }) };
    }

    let nextPhase = 'phase2';
    let msgText = 'GO — Prossiga para a próxima etapa.';
    if (decision === 'GO') {
      if (currentSession.phase === 'gate1') {
        nextPhase = 'phase2';
        msgText =
          'GO — Plano aprovado no Gate 1. Execute a Fase 2 em paralelo (design/análise/rascunhos não destrutivos) ' +
          'e ao concluir apresente o Manifesto de Execução & Alterações (GATE 2) aguardando meu GO.';
      } else if (currentSession.phase === 'gate2') {
        nextPhase = 'phase3';
        msgText =
          'GO — Manifesto aprovado no Gate 2. Execute a Fase 3 em paralelo conforme aprovado, ' +
          'faça triagem se houver falhas e consolide o resultado final.';
      }
    } else {
      nextPhase = 'idle';
      msgText =
        'NO-GO — Execução interrompida pelo usuário neste Gate. Não execute alterações nem automações.';
    }

    return launchTurn(msgText, nextPhase);
  }

  async function sendRevisionInternal(feedback) {
    if (activeTurn) {
      const msg = appendMessage(
        'system',
        'Aguarde o turno atual terminar antes de enviar revisão.',
        'warning'
      );
      return { ok: false, state: buildPublicState({ appendedMessage: msg }) };
    }
    const clean = String(feedback || '').trim();
    if (!clean) return { ok: false };
    const msgText =
      `REVISÃO SOLICITADA (${currentSession.phase.toUpperCase()}):\n${clean}\n\n` +
      'Ajuste o plano/entregáveis conforme acima e reapresente o Gate correspondente aguardando GO.';
    return launchTurn(msgText, currentSession.phase);
  }

  ipcMain.handle('swarm:start', async (_ev, rawCtx) => {
    if (rawCtx) {
      currentSession.context = normalizeContext(rawCtx);
      currentSession.backend = currentSession.context.backend;
    }
    return startSwarmInternal();
  });

  ipcMain.handle('swarm:stop', async () => {
    const stopped = stopActiveProcess();
    if (!stopped && !activeTurn) {
      const msg = appendMessage('system', 'Nenhuma execução ativa para parar.');
      return { ok: false, state: buildPublicState({ appendedMessage: msg }) };
    }
    return { ok: true };
  });

  ipcMain.handle('swarm:decision', async (_ev, decision) => {
    return sendDecisionInternal(decision);
  });

  ipcMain.handle('swarm:revise', async (_ev, feedback) => {
    return sendRevisionInternal(feedback);
  });

  ipcMain.handle('session:new', async () => {
    stopActiveProcess();
    activeTurn = false;
    swarmWorkers.clear();
    sessionEvents = [];
    lastGateText = '';
    currentSession = store.newSession();
    progressTracker = createProgressTracker(currentSession.phase);
    appendMessage('system', `Nova sessão iniciada: ${currentSession.session_id}`);
    await refreshChangesList();
    return buildPublicState({ sessions: await store.listSessions() });
  });

  ipcMain.handle('session:load', async (_ev, sessionId) => {
    stopActiveProcess();
    activeTurn = false;
    swarmWorkers.clear();
    sessionEvents = [];
    lastGateText = '';
    currentSession = await store.load(sessionId);

    if (Array.isArray(currentSession.workers) && currentSession.workers.length > 0) {
      for (const w of currentSession.workers) {
        swarmWorkers.set(w.worker_id, w);
      }
      sessionEvents = Array.isArray(currentSession.events) ? [...currentSession.events] : [];
    } else if (Array.isArray(currentSession.messages) && currentSession.messages.length > 0) {
      const reconstructed = reconstructSessionMonitorData(currentSession);
      for (const w of reconstructed.workers) {
        swarmWorkers.set(w.worker_id, w);
      }
      sessionEvents = reconstructed.events;
    }

    for (let i = currentSession.messages.length - 1; i >= 0; i--) {
      if (currentSession.messages[i].role === 'coordinator') {
        const lastMsg = currentSession.messages[i].content;
        const lowerLast = String(lastMsg || '').toLowerCase();
        if (currentSession.phase === 'gate2' && /(?:^|\n)#+\s*.*fase\s*3\b/.test(lowerLast)) {
          currentSession.phase = 'done';
        }
        const inferred = detectPhaseFromOutput(lastMsg, currentSession.phase);
        if (inferred === 'gate1' || inferred === 'gate2') {
          lastGateText = lastMsg;
        }
        break;
      }
    }

    progressTracker = createProgressTracker(currentSession.phase);
    await refreshChangesList();
    return buildPublicState({ sessions: await store.listSessions() });
  });

  ipcMain.handle('session:delete', async (_ev, sessionId) => {
    await store.deleteSession(sessionId);
    return { sessions: await store.listSessions() };
  });

  ipcMain.handle('changes:refresh', async (_ev, repoPath) => {
    const changes = await refreshChangesList(repoPath);
    return { changes };
  });

  ipcMain.handle('changes:detail', async (_ev, change) => {
    return getChangeDetail(change);
  });

  ipcMain.handle('editor:open', async (_ev, change) => {
    if (!change || !change.repoRoot || !change.path) {
      return { ok: false, message: 'Selecione um arquivo antes de abrir no editor externo.' };
    }
    const target = path.join(change.repoRoot, change.path);
    return openExternalEditor(target);
  });

  ipcMain.handle('skill:read', async (_ev, skillPath) => {
    try {
      const content = await readSkillContent(skillPath);
      return { ok: true, content };
    } catch (err) {
      return { ok: false, content: `Erro ao ler skill: ${err.message}` };
    }
  });

  ipcMain.handle('dialog:pick-dir', async (_ev, defaultPath) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      defaultPath: defaultPath || workspaceRoot,
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('dialog:pick-file', async (_ev, defaultPath) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      defaultPath: defaultPath || workspaceRoot,
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('app:quit', () => {
    app.quit();
  });
}

function createWindow() {
  const isSmoke = process.env.QA_SWARM_SMOKE_TEST === '1';
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: !isSmoke,
    backgroundColor: '#0e1116',
    title: 'QA Consultant Swarm',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (isSmoke) {
    const errors = [];
    mainWindow.webContents.on('console-message', (_ev, level, message) => {
      if (level >= 3) errors.push(message);
    });
    mainWindow.webContents.on('did-finish-load', async () => {
      try {
        await new Promise((r) => setTimeout(r, 300));
        const check = await mainWindow.webContents.executeJavaScript(`(() => {
          const pill = document.getElementById('pill-phase')?.textContent || '';
          const skillsCount = document.getElementById('sel-skill')?.options?.length || 0;
          const chatCount = document.getElementById('chat-log')?.children?.length || 0;
          const hasMarked = typeof window.marked?.parse === 'function';
          const hasBridge = typeof window.qaSwarm?.init === 'function';
          return { pill, skillsCount, chatCount, hasMarked, hasBridge };
        })()`);
        if (errors.length > 0 || !check.hasBridge || !check.hasMarked || check.chatCount < 1 || check.skillsCount < 2) {
          console.error('SMOKE_FAIL', JSON.stringify({ check, errors }));
          app.exit(1);
        } else {
          console.log('SMOKE_OK', JSON.stringify(check));
          app.exit(0);
        }
      } catch (err) {
        console.error('SMOKE_ERR', err);
        app.exit(1);
      }
    });
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  stopActiveProcess();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
