'use strict';

const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const MAX_PREVIEW_BYTES = 120_000;
const TERMINAL_EDITORS = new Set(['nvim', 'vim', 'vi', 'nano', 'micro', 'helix', 'hx', 'emacs']);
const TERMINAL_EMULATORS = [
  ['kitty', []],
  ['alacritty', ['-e']],
  ['wezterm', ['start', '--']],
  ['foot', []],
  ['gnome-terminal', ['--']],
  ['konsole', ['-e']],
  ['xfce4-terminal', ['-x']],
  ['x-terminal-emulator', ['-e']],
  ['xterm', ['-e']],
];

function expandHome(inputPath) {
  if (!inputPath) return '';
  if (inputPath === '~') return process.env.HOME || inputPath;
  if (inputPath.startsWith('~/')) {
    return path.join(process.env.HOME || '', inputPath.slice(2));
  }
  return inputPath;
}

async function safeReadText(filePath) {
  let data;
  try {
    data = await fsPromises.readFile(filePath);
  } catch (err) {
    return `<Erro ao ler ${filePath}: ${err.message}>`;
  }

  const probeLen = Math.min(data.length, 4096);
  for (let i = 0; i < probeLen; i++) {
    if (data[i] === 0) {
      return `<Arquivo binário (${data.length} bytes)>`;
    }
  }

  if (data.length > MAX_PREVIEW_BYTES) {
    const head = data.subarray(0, MAX_PREVIEW_BYTES).toString('utf-8');
    return `${head}\n\n... [truncado em ${MAX_PREVIEW_BYTES} bytes de ${data.length} totais]`;
  }
  return data.toString('utf-8');
}

function buildUntrackedDiff(relPath, content) {
  const lines = String(content || '').split(/\r?\n/);
  if (lines.length === 1 && lines[0] === '') {
    return `--- /dev/null\n+++ b/${relPath}\n`;
  }
  const header = `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${lines.length} @@\n`;
  const body = lines.map((line) => `+${line}`).join('\n');
  return `${header}${body}\n`;
}

async function collectFilesRecursively(dirPath, rootDir) {
  const results = [];
  const entries = await fsPromises.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFilesRecursively(full, rootDir)));
    } else if (entry.isFile()) {
      results.push({
        rel: path.relative(rootDir, full),
        full,
      });
    }
  }
  return results;
}

async function gitStatusSummary(repoRoot) {
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    return [];
  }

  let stdout = '';
  try {
    const res = await execFileAsync('git', ['-C', repoRoot, 'status', '--porcelain', '-uall'], {
      timeout: 5000,
      maxBuffer: 4 * 1024 * 1024,
    });
    stdout = res.stdout;
  } catch {
    return [];
  }

  const changes = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (line.length < 4) continue;
    const code = line.slice(0, 2);
    let rel = line.slice(3).trim();
    if (rel.startsWith('"') && rel.endsWith('"')) {
      rel = rel.slice(1, -1);
    }
    if (rel.includes(' -> ')) {
      rel = rel.split(' -> ').pop().trim();
    }
    const full = path.join(repoRoot, rel);
    try {
      const st = await fsPromises.stat(full);
      if (!st.isFile()) continue;
    } catch {
      continue;
    }

    let changeType = 'modified';
    if (code.includes('?')) changeType = 'untracked';
    else if (code.includes('A')) changeType = 'created';

    changes.push({
      id: `${repoRoot}::${rel}`,
      path: rel,
      repoRoot,
      changeType,
      displayName: `[${changeType.toUpperCase()}] ${rel}`,
    });
  }
  return changes;
}

async function scanOutputDirsSummary(workspaceRoot, seenKeys) {
  const changes = [];
  for (const folderName of ['output', 'Artifacts']) {
    const folder = path.join(workspaceRoot, folderName);
    if (!fs.existsSync(folder)) continue;
    const files = await collectFilesRecursively(folder, workspaceRoot);
    for (const { rel } of files) {
      const key = `${workspaceRoot}::${rel}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      changes.push({
        id: key,
        path: rel,
        repoRoot: workspaceRoot,
        changeType: 'output',
        displayName: `[OUTPUT] ${rel}`,
      });
    }
  }
  return changes;
}

async function collectChangesSummary(workspaceRoot, targetRepo = '') {
  const resolvedWorkspace = path.resolve(workspaceRoot);
  const roots = [resolvedWorkspace];

  if (targetRepo && targetRepo.trim()) {
    const candidate = path.resolve(expandHome(targetRepo.trim()));
    if (fs.existsSync(candidate) && candidate !== resolvedWorkspace) {
      roots.push(candidate);
    }
  }

  const gitResults = await Promise.all(roots.map((r) => gitStatusSummary(r)));
  const allChanges = [];
  const seen = new Set();

  for (const list of gitResults) {
    for (const ch of list) {
      if (!seen.has(ch.id)) {
        seen.add(ch.id);
        allChanges.push(ch);
      }
    }
  }

  const outputChanges = await scanOutputDirsSummary(resolvedWorkspace, seen);
  allChanges.push(...outputChanges);
  return allChanges;
}

async function getChangeDetail(change) {
  if (!change || !change.repoRoot || !change.path) {
    return { diffText: '', previewText: '' };
  }
  const full = path.join(change.repoRoot, change.path);
  const previewText = await safeReadText(full);

  if (change.changeType === 'modified') {
    let diffText = '';
    try {
      const res = await execFileAsync('git', ['-C', change.repoRoot, 'diff', '--', change.path], {
        timeout: 4000,
        maxBuffer: 4 * 1024 * 1024,
      });
      diffText = res.stdout.trim();
      if (!diffText) {
        const staged = await execFileAsync(
          'git',
          ['-C', change.repoRoot, 'diff', '--cached', '--', change.path],
          { timeout: 4000, maxBuffer: 4 * 1024 * 1024 }
        );
        diffText = staged.stdout.trim();
      }
    } catch {
      diffText = '';
    }
    if (!diffText) {
      diffText = `(Sem diff textual disponível em ${change.path})`;
    }
    return { diffText, previewText };
  }

  return {
    diffText: buildUntrackedDiff(change.path, previewText),
    previewText,
  };
}

async function whichSyncOrAsync(bin) {
  try {
    const { stdout } = await execFileAsync('which', [bin], { timeout: 1500 });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function resolveEditorCommand() {
  for (const envVar of ['VISUAL', 'EDITOR']) {
    const val = (process.env[envVar] || '').trim();
    if (!val) continue;
    const parts = val.split(/\s+/).filter(Boolean);
    if (parts.length > 0 && (await whichSyncOrAsync(parts[0]))) {
      return parts;
    }
  }
  for (const candidate of ['code', 'cursor', 'nvim', 'vim', 'nano', 'xdg-open']) {
    if (await whichSyncOrAsync(candidate)) {
      return [candidate];
    }
  }
  return null;
}

async function openExternalEditor(targetPath) {
  const cmd = await resolveEditorCommand();
  if (!cmd) {
    return { ok: false, message: 'Nenhum editor encontrado ($VISUAL, $EDITOR, code, nvim, vim, nano, xdg-open).' };
  }
  const binName = path.basename(cmd[0]);
  if (TERMINAL_EDITORS.has(binName)) {
    for (const [term, termArgs] of TERMINAL_EMULATORS) {
      if (await whichSyncOrAsync(term)) {
        const child = spawn(term, [...termArgs, ...cmd, targetPath], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        return { ok: true, message: `Aberto em ${binName} (${term}): ${targetPath}` };
      }
    }
    if (await whichSyncOrAsync('xdg-open')) {
      const child = spawn('xdg-open', [targetPath], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, message: `Aberto via xdg-open: ${targetPath}` };
    }
    return {
      ok: false,
      message: `Editor de terminal '${binName}' encontrado, mas nenhum emulador de terminal disponível.`,
    };
  }

  const child = spawn(cmd[0], [...cmd.slice(1), targetPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return { ok: true, message: `Aberto no editor externo (${binName}): ${targetPath}` };
}

module.exports = {
  collectChangesSummary,
  getChangeDetail,
  resolveEditorCommand,
  openExternalEditor,
  safeReadText,
  buildUntrackedDiff,
};
