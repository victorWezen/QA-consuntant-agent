'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createChatMessage, createDefaultContext } = require('../../electron/core/models');
const {
  advanceProgressTracker,
  buildProgressSnapshot,
  createProgressTracker,
  reconstructSessionMonitorData,
} = require('../../electron/core/progress');
const { parseSlashCommand } = require('../../electron/core/slashCommands');
const {
  buildBackendCommand,
  buildInitialPrompt,
  detectPhaseFromOutput,
  parseStreamLine,
} = require('../../electron/core/backends');
const { SessionStore } = require('../../electron/core/storage');
const { collectChangesSummary, getChangeDetail } = require('../../electron/core/workspaceInspector');
const { listSkills, readSkillContent } = require('../../electron/core/skillsCatalog');

test('slash commands update context and return expected actions', () => {
  const ctx = createDefaultContext();

  assert.equal(parseSlashCommand('/jira PROJ-777', ctx).action, 'updated_context');
  assert.equal(ctx.jira_key, 'PROJ-777');

  assert.equal(parseSlashCommand('/repo /tmp/my-app', ctx).action, 'updated_context');
  assert.equal(ctx.repo_path, '/tmp/my-app');

  assert.equal(parseSlashCommand('/doc docs/openapi.yaml', ctx).action, 'updated_context');
  assert.equal(ctx.docs_path, 'docs/openapi.yaml');

  assert.equal(parseSlashCommand('/url http://localhost:8080', ctx).action, 'updated_context');
  assert.equal(ctx.target_url, 'http://localhost:8080');

  assert.equal(parseSlashCommand('/env staging', ctx).action, 'updated_context');
  assert.equal(ctx.environment, 'staging');

  assert.equal(parseSlashCommand('/stack robot-framework', ctx).action, 'updated_context');
  assert.equal(ctx.stack, 'robot-framework');

  assert.equal(parseSlashCommand('/backend opencode', ctx).action, 'updated_context');
  assert.equal(ctx.backend, 'opencode');

  assert.equal(parseSlashCommand('/attach spec.md', ctx).action, 'updated_context');
  assert.deepEqual(ctx.attachments, ['spec.md']);

  assert.equal(parseSlashCommand('/go', ctx).action, 'go');
  assert.equal(parseSlashCommand('/nogo', ctx).action, 'nogo');

  const rev = parseSlashCommand('/revise add negative cases', ctx);
  assert.equal(rev.action, 'revise');
  assert.equal(rev.payload, 'add negative cases');

  const badEnv = parseSlashCommand('/env invalid', ctx);
  assert.equal(badEnv.action, 'error');

  parseSlashCommand('/clear', ctx);
  assert.deepEqual(ctx.attachments, []);
  assert.equal(ctx.prompt, '');
});

test('backend command building and NDJSON stream parsing', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-swarm-test-'));
  try {
    const repo = path.join(tmpRoot, 'target_repo');
    fs.mkdirSync(repo);
    const ctx = createDefaultContext({
      jira_key: 'QA-10',
      repo_path: repo,
      mode: 'plan',
      model: 'gemini-pro',
    });

    const agySpec = buildBackendCommand('agy', 'hello', ctx, tmpRoot, 'conv-123');
    assert.equal(agySpec.binary, 'agy');
    assert.ok(agySpec.cmd.includes('--conversation') && agySpec.cmd.includes('conv-123'));
    assert.ok(agySpec.cmd.includes('--add-dir') && agySpec.cmd.includes(repo));
    assert.ok(agySpec.cmd.includes('--mode') && agySpec.cmd.includes('plan'));

    const ocSpec = buildBackendCommand('opencode', 'hello', ctx, tmpRoot, 'sess-9');
    assert.deepEqual(ocSpec.cmd.slice(0, 4), ['opencode', 'run', '--format', 'json']);
    assert.ok(ocSpec.cmd.includes('--session') && ocSpec.cmd.includes('sess-9'));

    const clSpec = buildBackendCommand('claude', 'hello', ctx, tmpRoot, 'cl-1');
    assert.ok(clSpec.cmd.includes('--resume') && clSpec.cmd.includes('cl-1'));

    const gmSpec = buildBackendCommand('gemini', 'hello', ctx, tmpRoot);
    assert.deepEqual(gmSpec.cmd.slice(0, 3), ['gemini', '-p', 'hello']);

    const subLine = JSON.stringify({
      conversation_id: 'conv-abc',
      type: 'tool_use',
      name: 'invoke_subagent',
      input: { Role: 'Edge Case Worker', Prompt: 'Use edge-case-generation skill' },
    });
    const events = parseStreamLine(subLine);
    const kinds = new Set(events.map((e) => e.kind));
    assert.ok(kinds.has('session_id'));
    assert.ok(kinds.has('subagent'));

    const subEv = events.find((e) => e.kind === 'subagent');
    assert.equal(subEv.worker_role, 'Edge Case Worker');
    assert.equal(subEv.worker_skill, 'edge-case-generation');

    const prompt = buildInitialPrompt(ctx, tmpRoot);
    assert.ok(prompt.includes('QA-10'));
    assert.ok(prompt.includes('GATE 1'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('detectPhaseFromOutput identifies gate1, gate2, and clarification', () => {
  assert.equal(
    detectPhaseFromOutput('## Plano de Execução do Swarm QA (Gate 1 — Aguardando GO / NO-GO)', 'discovery'),
    'gate1'
  );
  assert.equal(
    detectPhaseFromOutput('## Manifesto de Execução & Alterações (Gate 2 — Aguardando GO / NO-GO)', 'phase2'),
    'gate2'
  );
  assert.equal(
    detectPhaseFromOutput('Qual ambiente você deseja testar: local ou staging?', 'discovery'),
    'clarification'
  );
});

test('workspaceInspector summarizes changes quickly and lazily loads diffs', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-swarm-git-'));
  try {
    execFileSync('git', ['init', tmpRoot], { stdio: 'ignore' });
    execFileSync('git', ['-C', tmpRoot, 'config', 'user.email', 'qa@example.com']);
    execFileSync('git', ['-C', tmpRoot, 'config', 'user.name', 'QA']);

    const tracked = path.join(tmpRoot, 'README.md');
    fs.writeFileSync(tracked, 'line 1\n', 'utf-8');
    execFileSync('git', ['-C', tmpRoot, 'add', 'README.md']);
    execFileSync('git', ['-C', tmpRoot, 'commit', '-m', 'init'], { stdio: 'ignore' });

    fs.writeFileSync(tracked, 'line 1\nline 2\n', 'utf-8');
    const outDir = path.join(tmpRoot, 'output', 'test-cases');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'QA-1.md'), '# Test Cases\n', 'utf-8');

    const summary = await collectChangesSummary(tmpRoot);
    const paths = new Set(summary.map((c) => c.path));
    assert.ok(paths.has('README.md'));
    assert.ok(paths.has(path.join('output', 'test-cases', 'QA-1.md')));

    const readmeChange = summary.find((c) => c.path === 'README.md');
    assert.equal(readmeChange.diffText, undefined);

    const detail = await getChangeDetail(readmeChange);
    assert.ok(detail.diffText.includes('+line 2'));
    assert.ok(detail.previewText.includes('line 2'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('SessionStore round-trip and delete', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-swarm-store-'));
  try {
    const store = new SessionStore(tmpRoot);
    const rec = store.newSession();
    rec.context.jira_key = 'PROJ-42';
    rec.messages.push(createChatMessage('user', 'Teste'));
    await store.save(rec);

    const loaded = await store.load(rec.session_id);
    assert.equal(loaded.context.jira_key, 'PROJ-42');
    assert.equal(loaded.messages.length, 1);
    assert.equal((await store.listSessions()).length, 1);

    await store.deleteSession(rec.session_id);
    assert.equal((await store.listSessions()).length, 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('skillsCatalog discovers skills and reads SKILL.md lazily', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-swarm-skills-'));
  try {
    const skillDir = path.join(tmpRoot, 'skills', 'test-case-creation');
    fs.mkdirSync(skillDir, { recursive: true });
    const skillPath = path.join(skillDir, 'SKILL.md');
    fs.writeFileSync(skillPath, '# Skill: Test Case Creation\n', 'utf-8');

    const skills = await listSkills(tmpRoot);
    assert.equal(skills.length, 1);
    assert.equal(skills[0].name, 'test-case-creation');

    const content = await readSkillContent(skills[0].path);
    assert.ok(content.includes('Test Case Creation'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('OpenCode JSON stream parsing supports task subagents, skill tools, step events, and durations', () => {
  const stepLine = JSON.stringify({
    type: 'step_start',
    sessionID: 'ses_d94416b2effeMgNO5Oi6kILgkM',
    part: { id: 'prt_1', type: 'step-start' },
  });
  const stepEvents = parseStreamLine(stepLine);
  assert.ok(stepEvents.some((e) => e.kind === 'session_id' && e.session_id === 'ses_d94416b2effeMgNO5Oi6kILgkM'));
  assert.ok(stepEvents.some((e) => e.kind === 'step' && e.status === 'running'));

  const taskLine = JSON.stringify({
    type: 'tool_use',
    sessionID: 'ses_d944',
    part: {
      id: 'prt_2',
      callID: 'call_task_1',
      type: 'tool',
      tool: 'task',
      state: {
        status: 'completed',
        input: {
          description: 'Explore checkout flow',
          subagent_type: 'general',
          prompt: 'Read skills/exploratory-testing/SKILL.md',
        },
        time: { start: 1000, end: 4500 },
      },
    },
  });
  const taskEvents = parseStreamLine(taskLine);
  const sub = taskEvents.find((e) => e.kind === 'subagent');
  assert.ok(sub);
  assert.equal(sub.worker_id, 'call_task_1');
  assert.equal(sub.worker_role, 'Explore checkout flow');
  assert.equal(sub.worker_skill, 'exploratory-testing');
  assert.equal(sub.worker_squad, 'Squad 1 · Discovery');
  assert.equal(sub.worker_status, 'done');
  assert.equal(sub.duration_seconds, 3.5);

  const skillToolLine = JSON.stringify({
    type: 'tool_use',
    sessionID: 'ses_d944',
    part: {
      id: 'prt_3',
      callID: 'call_skill_1',
      type: 'tool',
      tool: 'skill',
      state: {
        status: 'completed',
        input: { name: 'edge-case-generation' },
        time: { start: 2000, end: 3000 },
      },
    },
  });
  const skillEv = parseStreamLine(skillToolLine).find((e) => e.kind === 'tool_call');
  assert.ok(skillEv);
  assert.equal(skillEv.skill_name, 'edge-case-generation');
  assert.equal(skillEv.duration_seconds, 1.0);

  const writeToolLine = JSON.stringify({
    type: 'tool_use',
    sessionID: 'ses_d944',
    part: {
      id: 'prt_4',
      callID: 'call_write_1',
      type: 'tool',
      tool: 'write',
      state: {
        status: 'completed',
        input: { filePath: 'output/test-cases/MIDO-PORTAL_edge_cases.md' },
      },
    },
  });
  const writeEv = parseStreamLine(writeToolLine).find((e) => e.kind === 'tool_call');
  assert.ok(writeEv);
  assert.equal(writeEv.output_file, 'output/test-cases/MIDO-PORTAL_edge_cases.md');
  assert.equal(writeEv.skill_name, 'edge-case-generation');
});

test('detectPhaseFromOutput does not regress phase3 consolidation mentioning Gate 2 back to gate2', () => {
  const phase3Text = [
    '## Fase 3 — Execução e Consolidação (concluída)',
    '',
    '### Status da execução (Gate 2 aprovado)',
    'Todos os arquivos foram consolidados.',
  ].join('\n');
  assert.equal(detectPhaseFromOutput(phase3Text, 'phase3'), 'done');
});

test('phase progress tracker advances monotonically and marks 100% on gate/done', () => {
  const tracker = createProgressTracker('phase2');
  const startSnap = buildProgressSnapshot({ phase: 'phase2', tracker, workers: [], activeTurn: true });
  assert.equal(startSnap.percent, 8);
  assert.equal(startSnap.status, 'running');

  const workers = [
    { worker_id: 'coord-phase2', phase: 'phase2', status: 'running', is_coordinator: true },
    { worker_id: 'w1', phase: 'phase2', status: 'running', is_coordinator: false },
    { worker_id: 'w2', phase: 'phase2', status: 'running', is_coordinator: false },
  ];
  advanceProgressTracker(tracker, { kind: 'subagent', worker_role: 'Worker 1', worker_status: 'running' }, workers);
  const midSnap = buildProgressSnapshot({ phase: 'phase2', tracker, workers, activeTurn: true });
  assert.ok(midSnap.percent > startSnap.percent && midSnap.percent < 100);

  workers[1].status = 'done';
  advanceProgressTracker(tracker, { kind: 'subagent', worker_role: 'Worker 1', worker_status: 'done' }, workers);
  const afterOneSnap = buildProgressSnapshot({ phase: 'phase2', tracker, workers, activeTurn: true });
  assert.ok(afterOneSnap.percent >= midSnap.percent);

  const gateSnap = buildProgressSnapshot({ phase: 'gate2', tracker, workers, activeTurn: false });
  assert.equal(gateSnap.percent, 100);
  assert.equal(gateSnap.status, 'gate');
  assert.equal(gateSnap.stages.find((s) => s.id === 'gate2').state, 'gate');
  assert.equal(gateSnap.stages.find((s) => s.id === 'phase2').state, 'done');
});

test('reconstructSessionMonitorData recovers workers for legacy sessions like ses_d944 and SessionStore persists workers', async () => {
  const legacySession = {
    session_id: '20261212T190247Z_1d7d5063',
    conversation_id: 'ses_d94416b2effeMgNO5Oi6kILgkM',
    phase: 'gate2',
    messages: [
      {
        role: 'coordinator',
        timestamp: '2026-12-12T19:42:11Z',
        content: [
          '## Fase 0 — Descoberta paralela',
          '## Plano de Execução do Swarm QA (Gate 1)',
          '| Worker A (Squad 1) | `exploratory-testing` | Regras | Paralelo | `./output/test-cases/MIDO-PORTAL_exploratory_charters.md` |',
          '| Worker B (Squad 2) | `test-case-creation` | Casos | Paralelo | `./output/test-cases/MIDO-PORTAL.md` |',
        ].join('\n'),
      },
      {
        role: 'coordinator',
        timestamp: '2026-12-12T19:47:04Z',
        content: [
          '## Fase 3 — Execução e Consolidação (concluída)',
          '- Criado: `output/test-cases/MIDO-PORTAL_live_network_capture.md`',
        ].join('\n'),
      },
    ],
  };

  const reconstructed = reconstructSessionMonitorData(legacySession);
  assert.ok(reconstructed.workers.length >= 4);
  assert.ok(reconstructed.workers.some((w) => w.skill === 'exploratory-testing'));
  assert.ok(reconstructed.workers.some((w) => w.skill === 'test-case-creation'));
  assert.ok(reconstructed.workers.some((w) => w.phase === 'phase3'));

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-swarm-workers-store-'));
  try {
    const store = new SessionStore(tmpRoot);
    const rec = store.newSession();
    rec.workers = reconstructed.workers;
    rec.events = reconstructed.events;
    await store.save(rec);

    const loaded = await store.load(rec.session_id);
    assert.equal(loaded.workers.length, reconstructed.workers.length);
    assert.equal(loaded.events.length, reconstructed.events.length);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
