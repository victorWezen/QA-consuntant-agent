(() => {
  'use strict';

  const MAX_EVENT_LOG_NODES = 800;
  const MAX_DIFF_LINES_INITIAL = 1500;

  const state = {
    session: null,
    phaseLabels: {},
    availableBackends: {},
    skills: [],
    sessions: [],
    slashSuggestions: [],
    changes: [],
    selectedChange: null,
    selectedSessionId: null,
    lastGateText: '',
    activeTurn: false,
    progress: null,
    liveTickerId: null,
    detailCache: new Map(),
    workerRows: new Map(),
    streamingText: '',
    streamBubbleEl: null,
    streamRafId: null,
    slashMatches: [],
    slashActiveIndex: 0,
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const el = {
    activityDot: $('activity-dot'),
    pillPhase: $('pill-phase'),
    pillBackend: $('pill-backend'),
    pillWorkers: $('pill-workers'),
    pillFiles: $('pill-files'),
    pillSession: $('pill-session'),
    progressPhaseLabel: $('progress-phase-label'),
    progressActivityLabel: $('progress-activity-label'),
    progressWorkersCount: $('progress-workers-count'),
    progressElapsed: $('progress-elapsed'),
    progressPercent: $('progress-percent'),
    progressTrack: $('progress-track'),
    progressFill: $('progress-fill'),
    phaseStepper: $('phase-stepper'),
    contextCard: document.querySelector('.context-card'),
    toggleContextBtn: $('toggle-context-btn'),
    contextChevron: $('context-chevron'),
    selBackend: $('sel-backend'),
    selEnv: $('sel-env'),
    selStack: $('sel-stack'),
    selMode: $('sel-mode'),
    inpJira: $('inp-jira'),
    inpRepo: $('inp-repo'),
    inpDoc: $('inp-doc'),
    inpUrl: $('inp-url'),
    inpModel: $('inp-model'),
    promptBox: $('prompt-box'),
    btnPickRepo: $('btn-pick-repo'),
    btnPickDoc: $('btn-pick-doc'),
    btnStart: $('btn-start-swarm'),
    btnStop: $('btn-stop-swarm'),
    btnNewSession: $('btn-new-session'),
    btnHelp: $('btn-help'),
    attachmentsBadge: $('attachments-badge'),
    chatLog: $('chat-log'),
    chatInput: $('chat-input'),
    btnSendChat: $('btn-send-chat'),
    slashPopup: $('slash-autocomplete'),
    workersTbody: $('workers-tbody'),
    workersEmptyRow: $('workers-empty-row'),
    eventsLog: $('swarm-events-log'),
    eventsFilter: $('events-filter'),
    btnClearEvents: $('btn-clear-events'),
    monRunning: $('mon-stat-running'),
    monDone: $('mon-stat-done'),
    monFailed: $('mon-stat-failed'),
    gateBanner: $('gate-banner'),
    btnGo: $('btn-go'),
    btnRevise: $('btn-revise'),
    btnNogo: $('btn-nogo'),
    btnOpenEditor: $('btn-open-editor'),
    btnRefreshDiffs: $('btn-refresh-diffs'),
    filesFilter: $('files-filter'),
    filesCountBadge: $('files-count-badge'),
    filesList: $('changed-files-list'),
    selectedFileLabel: $('selected-file-label'),
    diffContainer: $('diff-container'),
    filePreviewContainer: $('file-preview-container'),
    gateMarkdownContainer: $('gate-markdown-container'),
    revisionInput: $('revision-input'),
    btnSendRevision: $('btn-send-revision'),
    sessionsFilter: $('sessions-filter'),
    sessionsList: $('sessions-list'),
    btnLoadSession: $('btn-load-session'),
    btnDeleteSession: $('btn-delete-session'),
    selSkill: $('sel-skill'),
    skillPreviewContainer: $('skill-preview-container'),
  };

  // Safe HTML sanitizer for rendered Markdown
  function sanitizeHtml(dirtyHtml) {
    const tpl = document.createElement('template');
    tpl.innerHTML = dirtyHtml;
    const blockedTags = new Set(['SCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'STYLE', 'LINK', 'META']);

    const walk = (node) => {
      const children = Array.from(node.children);
      for (const child of children) {
        if (blockedTags.has(child.tagName)) {
          child.remove();
          continue;
        }
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          const val = attr.value.trim().toLowerCase();
          if (name.startsWith('on')) {
            child.removeAttribute(attr.name);
          } else if ((name === 'href' || name === 'src') && (val.startsWith('javascript:') || val.startsWith('vbscript:'))) {
            child.removeAttribute(attr.name);
          }
        }
        walk(child);
      }
    };
    walk(tpl.content);
    return tpl.innerHTML;
  }

  function renderMarkdownHtml(mdText) {
    const raw = String(mdText || '');
    if (window.marked && typeof window.marked.parse === 'function') {
      const html = window.marked.parse(raw, { breaks: true, gfm: true });
      return sanitizeHtml(html);
    }
    const pre = document.createElement('pre');
    pre.textContent = raw;
    return pre.outerHTML;
  }

  function escapeHtml(text) {
    return String(text || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');
  }

  function isNearBottom(container) {
    return container.scrollHeight - container.scrollTop - container.clientHeight < 65;
  }

  function scrollToBottom(container) {
    container.scrollTop = container.scrollHeight;
  }

  function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === tabId);
    });
  }

  function switchSubtab(subtabId) {
    document.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subtab === subtabId);
    });
    document.querySelectorAll('.subtab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === subtabId);
    });
  }

  function readFormContext() {
    const existingAttachments = state.session?.context?.attachments || [];
    return {
      backend: el.selBackend.value,
      environment: el.selEnv.value,
      stack: el.selStack.value,
      mode: el.selMode.value,
      jira_key: el.inpJira.value.trim(),
      repo_path: el.inpRepo.value.trim(),
      docs_path: el.inpDoc.value.trim(),
      target_url: el.inpUrl.value.trim(),
      model: el.inpModel.value.trim(),
      prompt: el.promptBox.value.trim(),
      attachments: existingAttachments,
    };
  }

  function writeFormContext(ctx) {
    if (!ctx) return;
    el.selBackend.value = ctx.backend || 'agy';
    el.selEnv.value = ctx.environment || 'local';
    el.selStack.value = ctx.stack || 'auto';
    el.selMode.value = ctx.mode || 'accept-edits';
    el.inpJira.value = ctx.jira_key || '';
    el.inpRepo.value = ctx.repo_path || '';
    el.inpDoc.value = ctx.docs_path || '';
    el.inpUrl.value = ctx.target_url || '';
    el.inpModel.value = ctx.model || '';
    el.promptBox.value = ctx.prompt || '';

    const attachments = ctx.attachments || [];
    if (attachments.length > 0) {
      el.attachmentsBadge.textContent = `Anexos (${attachments.length}): ${attachments.join(', ')}`;
      el.attachmentsBadge.classList.remove('hidden');
    } else {
      el.attachmentsBadge.classList.add('hidden');
    }
  }

  function updateStatusBar() {
    if (!state.session) return;
    const phase = state.session.phase || 'idle';
    const label = state.phaseLabels[phase] || phase;
    el.pillPhase.textContent = `Fase: ${label}`;
    el.pillPhase.classList.toggle('gate-alert', phase === 'gate1' || phase === 'gate2');
    el.pillPhase.classList.toggle('error-alert', phase === 'error');

    const backend = state.session.context?.backend || 'agy';
    const avail = state.availableBackends[backend];
    const availTag = avail === undefined ? '' : avail ? ' ✓' : ' (ausente)';
    el.pillBackend.textContent = `Backend: ${backend}${availTag}`;

    let running = 0;
    let done = 0;
    let failed = 0;
    for (const rowData of state.workerRows.values()) {
      if (rowData.status === 'running') running++;
      else if (rowData.status === 'done') done++;
      else if (rowData.status === 'failed') failed++;
    }
    const total = state.workerRows.size;
    el.pillWorkers.textContent = `Workers: ${running}/${total}`;
    el.monRunning.textContent = `Em execução: ${running}`;
    el.monDone.textContent = `Concluídos: ${done}`;
    el.monFailed.textContent = `Falhas: ${failed}`;

    el.pillFiles.textContent = `Arquivos: ${state.changes.length}`;
    const sid = state.session.conversation_id
      ? state.session.conversation_id.slice(0, 8)
      : (state.session.session_id || 'nova').slice(-8);
    el.pillSession.textContent = `Sessão: ${sid}`;

    el.activityDot.classList.toggle('running', state.activeTurn);
    el.btnStart.disabled = state.activeTurn;
    el.btnStop.disabled = !state.activeTurn;

    updateGateBanner(phase);
    syncLiveTicker();
  }

  function formatElapsedSeconds(startedAtIso) {
    if (!startedAtIso) return '0.0s';
    const ms = Date.now() - Date.parse(startedAtIso);
    if (!Number.isFinite(ms) || ms < 0) return '0.0s';
    return `${(ms / 1000).toFixed(1)}s`;
  }

  function renderPhaseProgress(progress) {
    if (!progress || !el.progressFill) return;
    state.progress = progress;

    const pct = Math.max(0, Math.min(100, Number(progress.percent ?? 0)));
    el.progressPhaseLabel.textContent = progress.label || 'IDLE';
    el.progressActivityLabel.textContent = progress.activity || '';
    el.progressWorkersCount.textContent = `${progress.completedWorkers ?? 0}/${progress.totalWorkers ?? 0} workers`;
    el.progressPercent.textContent = `${pct}%`;
    el.progressTrack.setAttribute('aria-valuenow', String(pct));
    el.progressFill.style.width = `${pct}%`;

    el.progressFill.classList.remove('is-running', 'is-gate', 'is-done', 'is-error');
    if (progress.status === 'running') el.progressFill.classList.add('is-running');
    else if (progress.status === 'gate') el.progressFill.classList.add('is-gate');
    else if (progress.status === 'done') el.progressFill.classList.add('is-done');
    else if (progress.status === 'error') el.progressFill.classList.add('is-error');

    if (progress.startedAt && state.activeTurn) {
      el.progressElapsed.textContent = formatElapsedSeconds(progress.startedAt);
    } else if (pct === 100) {
      el.progressElapsed.textContent = 'concluído';
    } else {
      el.progressElapsed.textContent = '0.0s';
    }

    if (Array.isArray(progress.stages) && el.phaseStepper) {
      const frag = document.createDocumentFragment();
      progress.stages.forEach((st, idx) => {
        if (idx > 0) {
          const sep = document.createElement('span');
          sep.className = 'phase-step-sep';
          sep.textContent = '›';
          frag.appendChild(sep);
        }
        const chip = document.createElement('span');
        chip.className = `phase-step state-${st.state || 'pending'}`;
        const icon =
          st.state === 'done'
            ? '✔ '
            : st.state === 'active'
              ? '▶ '
              : st.state === 'gate'
                ? '🚦 '
                : st.state === 'error'
                  ? '✖ '
                  : '';
        chip.textContent = `${icon}${st.label}`;
        frag.appendChild(chip);
      });
      el.phaseStepper.replaceChildren(frag);
    }
  }

  function tickLiveDurations() {
    if (state.progress?.startedAt && state.activeTurn && el.progressElapsed) {
      el.progressElapsed.textContent = formatElapsedSeconds(state.progress.startedAt);
    }
    for (const rowData of state.workerRows.values()) {
      if (rowData.status === 'running' && rowData.startedAt && !rowData.hasExplicitDuration) {
        rowData.tr.children[6].textContent = formatElapsedSeconds(rowData.startedAt);
      }
    }
  }

  function syncLiveTicker() {
    if (state.activeTurn && state.liveTickerId === null) {
      state.liveTickerId = setInterval(tickLiveDurations, 500);
    } else if (!state.activeTurn && state.liveTickerId !== null) {
      clearInterval(state.liveTickerId);
      state.liveTickerId = null;
    }
  }

  function updateGateBanner(phase) {
    if (phase === 'gate1') {
      el.gateBanner.textContent =
        '🚦 GATE 1 AGUARDANDO APROVAÇÃO (Plano de Execução): Revise em "Texto do Gate / Plano", pressione [F6] para GO, [F7] para revisar ou [F8] para NO-GO.';
      el.gateBanner.classList.add('gate-alert');
    } else if (phase === 'gate2') {
      el.gateBanner.textContent =
        '🚦 GATE 2 AGUARDANDO APROVAÇÃO (Manifesto de Execução & Alterações): Revise os diffs, pressione [F9] para editar, [F6] para GO, [F7] para revisar ou [F8] para NO-GO.';
      el.gateBanner.classList.add('gate-alert');
    } else {
      const label = state.phaseLabels[phase] || phase;
      el.gateBanner.textContent = `Estado atual: ${label}. Pressione F5 para atualizar diffs.`;
      el.gateBanner.classList.remove('gate-alert');
    }
  }

  function createMessageCard(msg) {
    const card = document.createElement('article');
    card.className = `chat-msg role-${msg.role || 'system'} level-${msg.level || 'info'}`;

    const header = document.createElement('div');
    header.className = 'chat-msg-header';

    const author = document.createElement('span');
    author.className = 'chat-msg-author';
    const titleMap = { user: 'Você', coordinator: 'QA Swarm Coordinator', system: 'Sistema' };
    author.textContent = titleMap[msg.role] || msg.role;

    const time = document.createElement('span');
    time.className = 'chat-msg-time';
    time.textContent = msg.timestamp ? msg.timestamp.slice(11, 19) : '';

    header.append(author, time);

    const body = document.createElement('div');
    body.className = 'markdown-body';
    if (msg.role === 'user') {
      const p = document.createElement('div');
      p.style.whiteSpace = 'pre-wrap';
      p.textContent = msg.content;
      body.appendChild(p);
    } else {
      body.innerHTML = renderMarkdownHtml(msg.content);
    }

    card.append(header, body);
    return card;
  }

  function renderFullChat(messages) {
    const frag = document.createDocumentFragment();
    for (const msg of messages || []) {
      frag.appendChild(createMessageCard(msg));
    }
    el.chatLog.replaceChildren(frag);
    state.streamBubbleEl = null;
    state.streamingText = '';
    scrollToBottom(el.chatLog);
  }

  function appendChatMessage(msg) {
    if (!msg) return;
    const stick = isNearBottom(el.chatLog);
    if (state.streamBubbleEl) {
      state.streamBubbleEl.remove();
      state.streamBubbleEl = null;
      state.streamingText = '';
    }
    el.chatLog.appendChild(createMessageCard(msg));
    if (stick) scrollToBottom(el.chatLog);
  }

  function scheduleStreamingBubbleRender() {
    if (state.streamRafId !== null) return;
    state.streamRafId = requestAnimationFrame(() => {
      state.streamRafId = null;
      const stick = isNearBottom(el.chatLog);
      if (!state.streamBubbleEl) {
        state.streamBubbleEl = createMessageCard({
          role: 'coordinator',
          content: '',
          timestamp: '',
          level: 'info',
        });
        state.streamBubbleEl.querySelector('.chat-msg-time').textContent = 'transmitindo...';
        el.chatLog.appendChild(state.streamBubbleEl);
      }
      const body = state.streamBubbleEl.querySelector('.markdown-body');
      body.innerHTML = `<pre style="white-space:pre-wrap;margin:0;border:none;background:transparent;padding:0;font-family:inherit;">${escapeHtml(
        state.streamingText
      )}</pre>`;
      if (stick) scrollToBottom(el.chatLog);
    });
  }

  function formatWorkerPhase(phase) {
    const shortMap = {
      discovery: 'Fase 0',
      clarification: 'Fase 0.5',
      gate1: 'Gate 1',
      phase2: 'Fase 2',
      gate2: 'Gate 2',
      phase3: 'Fase 3',
      done: 'Fim',
    };
    return shortMap[phase] || phase || '-';
  }

  // Incremental O(1) worker row update
  function upsertWorkers(workersList) {
    if (!Array.isArray(workersList) || workersList.length === 0) return;
    if (el.workersEmptyRow && el.workersEmptyRow.parentElement) {
      el.workersEmptyRow.remove();
    }

    for (const w of workersList) {
      const phaseLabel = formatWorkerPhase(w.phase);
      const durText =
        w.duration_seconds != null
          ? `${w.duration_seconds.toFixed(1)}s`
          : w.status === 'running' && w.started_at
            ? formatElapsedSeconds(w.started_at)
            : '-';
      const existing = state.workerRows.get(w.worker_id);
      if (existing) {
        existing.status = w.status;
        existing.startedAt = w.started_at || existing.startedAt;
        existing.hasExplicitDuration = w.duration_seconds != null;
        const cells = existing.tr.children;
        cells[0].textContent = w.role;
        cells[1].innerHTML = `<span class="phase-chip">${escapeHtml(phaseLabel)}</span>`;
        cells[2].textContent = w.squad || 'Swarm';
        cells[3].textContent = w.skill || '-';
        cells[4].innerHTML = `<span class="status-badge status-${escapeHtml(w.status)}">${escapeHtml(w.status)}</span>`;
        cells[5].textContent = w.started_at ? w.started_at.slice(11, 19) : '-';
        cells[6].textContent = durText;
        cells[7].textContent = w.output_file || w.detail || '';
      } else {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${escapeHtml(w.role)}</td>
          <td><span class="phase-chip">${escapeHtml(phaseLabel)}</span></td>
          <td>${escapeHtml(w.squad || 'Swarm')}</td>
          <td class="mono">${escapeHtml(w.skill || '-')}</td>
          <td><span class="status-badge status-${escapeHtml(w.status)}">${escapeHtml(w.status)}</span></td>
          <td class="mono">${escapeHtml(w.started_at ? w.started_at.slice(11, 19) : '-')}</td>
          <td class="mono">${escapeHtml(durText)}</td>
          <td class="mono">${escapeHtml(w.output_file || w.detail || '')}</td>
        `;
        el.workersTbody.appendChild(tr);
        state.workerRows.set(w.worker_id, {
          tr,
          status: w.status,
          startedAt: w.started_at || '',
          hasExplicitDuration: w.duration_seconds != null,
        });
      }
    }
  }

  function resetWorkersTable(workersList = []) {
    state.workerRows.clear();
    el.workersTbody.replaceChildren();
    if (!workersList.length) {
      el.workersTbody.appendChild(el.workersEmptyRow);
    } else {
      upsertWorkers(workersList);
    }
  }

  function appendSwarmEvents(events) {
    if (!Array.isArray(events) || events.length === 0) return;
    const stick = isNearBottom(el.eventsLog);
    const filter = el.eventsFilter.value.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    for (const ev of events) {
      const div = document.createElement('div');
      div.className = `event-line kind-${ev.kind || 'tool_call'}`;
      const ts = ev.timestamp ? `[${ev.timestamp.slice(11, 19)}] ` : '';
      div.textContent = `${ts}${ev.text || ''}`;
      if (filter && !div.textContent.toLowerCase().includes(filter)) {
        div.classList.add('hidden');
      }
      frag.appendChild(div);
    }
    el.eventsLog.appendChild(frag);

    while (el.eventsLog.childElementCount > MAX_EVENT_LOG_NODES) {
      el.eventsLog.firstElementChild.remove();
    }
    if (stick) scrollToBottom(el.eventsLog);
  }

  function filterEventLog() {
    const filter = el.eventsFilter.value.trim().toLowerCase();
    for (const node of el.eventsLog.children) {
      const visible = !filter || node.textContent.toLowerCase().includes(filter);
      node.classList.toggle('hidden', !visible);
    }
  }

  function renderChangesList() {
    const query = el.filesFilter.value.trim().toLowerCase();
    const frag = document.createDocumentFragment();
    let visibleCount = 0;

    for (const ch of state.changes) {
      if (query && !ch.path.toLowerCase().includes(query) && !ch.changeType.toLowerCase().includes(query)) {
        continue;
      }
      visibleCount++;
      const li = document.createElement('li');
      li.className = 'file-item';
      if (state.selectedChange && state.selectedChange.id === ch.id) {
        li.classList.add('selected');
      }
      li.dataset.id = ch.id;

      const tag = document.createElement('span');
      tag.className = `file-tag tag-${ch.changeType}`;
      tag.textContent = ch.changeType.toUpperCase();

      const label = document.createElement('span');
      label.textContent = ch.path;

      li.append(tag, label);
      li.addEventListener('click', () => selectChange(ch));
      frag.appendChild(li);
    }

    el.filesList.replaceChildren(frag);
    el.filesCountBadge.textContent = String(visibleCount);
  }

  function renderDiffLines(diffText, limit = MAX_DIFF_LINES_INITIAL) {
    if (!diffText) {
      el.diffContainer.innerHTML = '<div class="empty-state">Nenhuma alteração ou artefato detectado ainda.</div>';
      return;
    }

    const lines = diffText.split(/\r?\n/);
    const truncated = lines.length > limit;
    const slice = truncated ? lines.slice(0, limit) : lines;
    const htmlParts = [];

    for (let i = 0; i < slice.length; i++) {
      const line = slice[i];
      let cls = '';
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') || line.startsWith('index ')) {
        cls = 'diff-meta';
      } else if (line.startsWith('@@')) {
        cls = 'diff-hunk';
      } else if (line.startsWith('+')) {
        cls = 'diff-add';
      } else if (line.startsWith('-')) {
        cls = 'diff-del';
      }
      htmlParts.push(
        `<div class="diff-line ${cls}"><span class="diff-ln">${i + 1}</span><span>${escapeHtml(line)}</span></div>`
      );
    }

    el.diffContainer.innerHTML = htmlParts.join('');
    if (truncated) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-ghost';
      btn.style.marginTop = '10px';
      btn.textContent = `Carregar todas as ${lines.length} linhas (mostrando ${limit})`;
      btn.addEventListener('click', () => renderDiffLines(diffText, lines.length));
      el.diffContainer.appendChild(btn);
    }
  }

  async function selectChange(ch) {
    state.selectedChange = ch;
    for (const li of el.filesList.children) {
      li.classList.toggle('selected', li.dataset.id === ch?.id);
    }

    if (!ch) {
      el.selectedFileLabel.textContent = '';
      el.diffContainer.innerHTML = '<div class="empty-state">Nenhuma alteração ou artefato detectado ainda.</div>';
      el.filePreviewContainer.innerHTML = '<p class="muted">Nenhum arquivo selecionado.</p>';
      return;
    }

    el.selectedFileLabel.textContent = `${ch.repoRoot} :: ${ch.path}`;
    let detail = state.detailCache.get(ch.id);
    if (!detail) {
      el.diffContainer.innerHTML = '<div class="empty-state">Carregando diff...</div>';
      detail = await window.qaSwarm.getChangeDetail(ch);
      if (state.selectedChange?.id !== ch.id) return;
      state.detailCache.set(ch.id, detail);
    }

    renderDiffLines(detail.diffText);
    if (ch.path.endsWith('.md')) {
      el.filePreviewContainer.innerHTML = renderMarkdownHtml(detail.previewText);
    } else {
      el.filePreviewContainer.innerHTML = `<pre><code>${escapeHtml(detail.previewText)}</code></pre>`;
    }
  }

  function renderGateMarkdown() {
    if (!state.lastGateText) {
      el.gateMarkdownContainer.innerHTML = '<p class="muted">Aguardando plano ou manifesto do Gate 1 / Gate 2...</p>';
    } else {
      el.gateMarkdownContainer.innerHTML = renderMarkdownHtml(state.lastGateText);
    }
  }

  function renderSessionsList() {
    const query = el.sessionsFilter.value.trim().toLowerCase();
    const frag = document.createDocumentFragment();

    for (const rec of state.sessions) {
      const target = rec.context?.jira_key || rec.context?.repo_path || 'prompt';
      const label = `${rec.session_id} | ${rec.backend} | ${rec.phase} | ${target}`;
      if (query && !label.toLowerCase().includes(query)) continue;

      const li = document.createElement('li');
      li.className = 'session-item';
      if (state.selectedSessionId === rec.session_id) {
        li.classList.add('selected');
      }
      li.dataset.sessionId = rec.session_id;
      li.textContent = label;
      li.addEventListener('click', () => {
        state.selectedSessionId = rec.session_id;
        for (const item of el.sessionsList.children) {
          item.classList.toggle('selected', item.dataset.sessionId === rec.session_id);
        }
      });
      li.addEventListener('dblclick', () => loadSelectedSession(rec.session_id));
      frag.appendChild(li);
    }

    el.sessionsList.replaceChildren(frag);
  }

  async function loadSelectedSession(sessionId) {
    if (!sessionId) return;
    const synced = await window.qaSwarm.loadSession(sessionId);
    applyFullState(synced, { rebuildChat: true });
    switchTab('tab-context');
  }

  function renderSkillsSelect() {
    const frag = document.createDocumentFragment();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecione uma skill...';
    frag.appendChild(placeholder);

    for (const sk of state.skills) {
      const opt = document.createElement('option');
      opt.value = sk.path;
      opt.textContent = sk.name;
      frag.appendChild(opt);
    }
    el.selSkill.replaceChildren(frag);
  }

  function applyFullState(payload, { rebuildChat = false } = {}) {
    if (!payload) return;
    if (payload.session) {
      state.session = payload.session;
      writeFormContext(payload.session.context);
      if (rebuildChat) {
        renderFullChat(payload.session.messages);
      }
    }
    if (payload.phaseLabels) state.phaseLabels = payload.phaseLabels;
    if (payload.lastGateText !== undefined) {
      state.lastGateText = payload.lastGateText;
      renderGateMarkdown();
    }
    if (payload.activeTurn !== undefined) state.activeTurn = payload.activeTurn;
    if (payload.workers) resetWorkersTable(payload.workers);
    if (rebuildChat && Array.isArray(payload.events)) {
      el.eventsLog.replaceChildren();
      appendSwarmEvents(payload.events);
    }
    if (payload.progress) renderPhaseProgress(payload.progress);
    if (payload.sessions) {
      state.sessions = payload.sessions;
      renderSessionsList();
    }
    if (payload.changes) {
      state.detailCache.clear();
      state.changes = payload.changes;
      const prevId = state.selectedChange?.id;
      const stillExists = state.changes.find((c) => c.id === prevId) || state.changes[0] || null;
      renderChangesList();
      selectChange(stillExists);
    }
    if (payload.appendedMessage && !rebuildChat) {
      appendChatMessage(payload.appendedMessage);
    }
    updateStatusBar();
  }

  // Slash command autocomplete
  function updateSlashAutocomplete() {
    const val = el.chatInput.value;
    if (!val.startsWith('/') || val.includes(' ')) {
      hideSlashAutocomplete();
      return;
    }
    const query = val.toLowerCase();
    const matches = state.slashSuggestions.filter((s) => s.cmd.startsWith(query));
    if (matches.length === 0) {
      hideSlashAutocomplete();
      return;
    }
    state.slashMatches = matches;
    state.slashActiveIndex = 0;
    renderSlashAutocomplete();
  }

  function renderSlashAutocomplete() {
    const frag = document.createDocumentFragment();
    state.slashMatches.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `slash-item${idx === state.slashActiveIndex ? ' active' : ''}`;
      row.innerHTML = `<span class="slash-item-cmd">${escapeHtml(item.cmd)}</span><span class="slash-item-hint">${escapeHtml(
        item.hint
      )}</span>`;
      row.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        applySlashSuggestion(item.cmd);
      });
      frag.appendChild(row);
    });
    el.slashPopup.replaceChildren(frag);
    el.slashPopup.classList.remove('hidden');
  }

  function applySlashSuggestion(cmd) {
    const needsArg = !['/start', '/go', '/nogo', '/clear', '/help'].includes(cmd);
    el.chatInput.value = needsArg ? `${cmd} ` : cmd;
    hideSlashAutocomplete();
    el.chatInput.focus();
  }

  function hideSlashAutocomplete() {
    state.slashMatches = [];
    el.slashPopup.classList.add('hidden');
  }

  // Actions
  async function submitChat() {
    const text = el.chatInput.value.trim();
    if (!text) return;
    el.chatInput.value = '';
    hideSlashAutocomplete();
    const res = await window.qaSwarm.executeSlashOrChat(text, readFormContext());
    if (res?.state) {
      applyFullState(res.state);
    }
  }

  async function refreshChanges() {
    state.detailCache.clear();
    const res = await window.qaSwarm.refreshChanges(el.inpRepo.value.trim());
    state.changes = res.changes || [];
    const prevId = state.selectedChange?.id;
    const next = state.changes.find((c) => c.id === prevId) || state.changes[0] || null;
    renderChangesList();
    await selectChange(next);
    updateStatusBar();
  }

  async function approveGate() {
    const phase = state.session?.phase;
    if (!['gate1', 'gate2', 'clarification'].includes(phase)) {
      appendChatMessage({
        role: 'system',
        content: 'Nenhum Gate aguardando aprovação agora (ainda assim você pode responder via chat).',
        level: 'info',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const res = await window.qaSwarm.sendDecision('GO');
    if (res?.state) applyFullState(res.state);
  }

  async function rejectGate() {
    const phase = state.session?.phase;
    if (!['gate1', 'gate2'].includes(phase)) {
      appendChatMessage({
        role: 'system',
        content: 'Nenhum Gate ativo para rejeitar.',
        level: 'info',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    const res = await window.qaSwarm.sendDecision('NO-GO');
    if (res?.state) applyFullState(res.state);
  }

  async function submitRevision() {
    const feedback = el.revisionInput.value.trim();
    if (!feedback) return;
    el.revisionInput.value = '';
    const res = await window.qaSwarm.sendRevision(feedback);
    if (res?.state) applyFullState(res.state);
  }

  async function openExternalEditor() {
    const res = await window.qaSwarm.openExternalEditor(state.selectedChange);
    if (res?.message) {
      appendChatMessage({
        role: 'system',
        content: res.message,
        level: res.ok ? 'info' : 'warning',
        timestamp: new Date().toISOString(),
      });
    }
  }

  function syncContextSoon() {
    window.qaSwarm.updateContext(readFormContext()).then((res) => {
      if (res?.session) {
        state.session = res.session;
        updateStatusBar();
      }
    });
  }

  // Wire UI Events
  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('.subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSubtab(btn.dataset.subtab));
    });

    el.toggleContextBtn.addEventListener('click', () => {
      const collapsed = el.contextCard.classList.toggle('collapsed');
      el.contextChevron.textContent = collapsed ? '▸ Expandir' : '▾ Recolher';
    });

    [el.selBackend, el.selEnv, el.selStack, el.selMode].forEach((node) => {
      node.addEventListener('change', syncContextSoon);
    });
    [el.inpJira, el.inpRepo, el.inpDoc, el.inpUrl, el.inpModel, el.promptBox].forEach((node) => {
      node.addEventListener('change', syncContextSoon);
    });

    el.btnPickRepo.addEventListener('click', async () => {
      const chosen = await window.qaSwarm.pickDirectory(el.inpRepo.value.trim());
      if (chosen) {
        el.inpRepo.value = chosen;
        syncContextSoon();
      }
    });

    el.btnPickDoc.addEventListener('click', async () => {
      const chosen = await window.qaSwarm.pickFile(el.inpDoc.value.trim());
      if (chosen) {
        el.inpDoc.value = chosen;
        syncContextSoon();
      }
    });

    el.btnStart.addEventListener('click', async () => {
      const res = await window.qaSwarm.startSwarm(readFormContext());
      if (res?.state) applyFullState(res.state);
    });

    el.btnStop.addEventListener('click', async () => {
      const res = await window.qaSwarm.stopSwarm();
      if (res?.state) applyFullState(res.state);
    });

    el.btnNewSession.addEventListener('click', async () => {
      const synced = await window.qaSwarm.newSession();
      el.eventsLog.replaceChildren();
      applyFullState(synced, { rebuildChat: true });
    });

    el.btnHelp.addEventListener('click', async () => {
      const res = await window.qaSwarm.executeSlashOrChat('/help', readFormContext());
      if (res?.state) applyFullState(res.state);
    });

    el.btnSendChat.addEventListener('click', submitChat);
    el.chatInput.addEventListener('input', updateSlashAutocomplete);
    el.chatInput.addEventListener('keydown', (ev) => {
      if (!el.slashPopup.classList.contains('hidden')) {
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          state.slashActiveIndex = (state.slashActiveIndex + 1) % state.slashMatches.length;
          renderSlashAutocomplete();
          return;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          state.slashActiveIndex =
            (state.slashActiveIndex - 1 + state.slashMatches.length) % state.slashMatches.length;
          renderSlashAutocomplete();
          return;
        }
        if (ev.key === 'Tab') {
          ev.preventDefault();
          applySlashSuggestion(state.slashMatches[state.slashActiveIndex].cmd);
          return;
        }
        if (ev.key === 'Escape') {
          ev.preventDefault();
          hideSlashAutocomplete();
          return;
        }
      }
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        if (!el.slashPopup.classList.contains('hidden') && el.slashMatches.length > 0 && !el.chatInput.value.includes(' ')) {
          const picked = state.slashMatches[state.slashActiveIndex].cmd;
          if (['/start', '/go', '/nogo', '/clear', '/help'].includes(picked)) {
            el.chatInput.value = picked;
            hideSlashAutocomplete();
            submitChat();
          } else {
            applySlashSuggestion(picked);
          }
          return;
        }
        submitChat();
      }
    });

    el.eventsFilter.addEventListener('input', filterEventLog);
    el.btnClearEvents.addEventListener('click', () => el.eventsLog.replaceChildren());

    el.btnGo.addEventListener('click', approveGate);
    el.btnNogo.addEventListener('click', rejectGate);
    el.btnRevise.addEventListener('click', () => {
      switchTab('tab-review');
      el.revisionInput.focus();
    });
    el.btnSendRevision.addEventListener('click', submitRevision);
    el.revisionInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitRevision();
      }
    });
    el.btnOpenEditor.addEventListener('click', openExternalEditor);
    el.btnRefreshDiffs.addEventListener('click', refreshChanges);
    el.filesFilter.addEventListener('input', renderChangesList);

    el.sessionsFilter.addEventListener('input', renderSessionsList);
    el.btnLoadSession.addEventListener('click', () => loadSelectedSession(state.selectedSessionId));
    el.btnDeleteSession.addEventListener('click', async () => {
      if (!state.selectedSessionId) return;
      const res = await window.qaSwarm.deleteSession(state.selectedSessionId);
      state.selectedSessionId = null;
      state.sessions = res.sessions || [];
      renderSessionsList();
    });

    el.selSkill.addEventListener('change', async () => {
      const skillPath = el.selSkill.value;
      if (!skillPath) {
        el.skillPreviewContainer.innerHTML = '<p class="muted">Selecione uma skill para ler seu SKILL.md.</p>';
        return;
      }
      const res = await window.qaSwarm.readSkill(skillPath);
      el.skillPreviewContainer.innerHTML = renderMarkdownHtml(res.content);
    });

    // Global F1-F9 & Ctrl+Q shortcuts
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'F1') {
        ev.preventDefault();
        switchTab('tab-context');
      } else if (ev.key === 'F2') {
        ev.preventDefault();
        switchTab('tab-monitor');
      } else if (ev.key === 'F3') {
        ev.preventDefault();
        switchTab('tab-review');
      } else if (ev.key === 'F4') {
        ev.preventDefault();
        switchTab('tab-history');
      } else if (ev.key === 'F5') {
        ev.preventDefault();
        refreshChanges();
      } else if (ev.key === 'F6') {
        ev.preventDefault();
        approveGate();
      } else if (ev.key === 'F7') {
        ev.preventDefault();
        switchTab('tab-review');
        el.revisionInput.focus();
      } else if (ev.key === 'F8') {
        ev.preventDefault();
        rejectGate();
      } else if (ev.key === 'F9') {
        ev.preventDefault();
        openExternalEditor();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'q') {
        ev.preventDefault();
        window.qaSwarm.quitApp();
      }
    });

    // IPC streaming listeners
    window.qaSwarm.onStreamBatch((batch) => {
      if (batch.conversationId && state.session) {
        state.session.conversation_id = batch.conversationId;
      }
      if (batch.textDelta) {
        state.streamingText += batch.textDelta;
        scheduleStreamingBubbleRender();
      }
      if (batch.events && batch.events.length > 0) {
        appendSwarmEvents(batch.events);
      }
      if (batch.workersUpdated && batch.workersUpdated.length > 0) {
        upsertWorkers(batch.workersUpdated);
        updateStatusBar();
      }
      if (batch.progress) {
        renderPhaseProgress(batch.progress);
      }
    });

    window.qaSwarm.onStateSync((payload) => {
      applyFullState(payload);
    });
  }

  async function bootstrap() {
    bindEvents();
    const initial = await window.qaSwarm.init();
    state.availableBackends = initial.availableBackends || {};
    state.skills = initial.skills || [];
    state.slashSuggestions = initial.slashSuggestions || [];
    renderSkillsSelect();
    applyFullState(initial, { rebuildChat: true });
  }

  bootstrap();
})();
