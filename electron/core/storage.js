'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { normalizeSessionRecord, utcNowIso } = require('./models');

class SessionStore {
  constructor(workspaceRoot) {
    this.sessionsDir = path.join(workspaceRoot, '.qa-tui', 'sessions');
  }

  async ensureDir() {
    await fs.mkdir(this.sessionsDir, { recursive: true });
  }

  newSession() {
    const shortId = crypto.randomBytes(4).toString('hex');
    const ts = utcNowIso().replace(/[-:]/g, '');
    return normalizeSessionRecord({ session_id: `${ts}_${shortId}` });
  }

  async save(record) {
    await this.ensureDir();
    const normalized = normalizeSessionRecord(record);
    normalized.updated_at = utcNowIso();
    const target = path.join(this.sessionsDir, `${normalized.session_id}.json`);
    const tmpTarget = `${target}.tmp`;
    await fs.writeFile(tmpTarget, JSON.stringify(normalized, null, 2), 'utf-8');
    await fs.rename(tmpTarget, target);
    record.updated_at = normalized.updated_at;
    return target;
  }

  async load(sessionId) {
    const safeId = path.basename(String(sessionId));
    const target = path.join(this.sessionsDir, `${safeId}.json`);
    const raw = await fs.readFile(target, 'utf-8');
    return normalizeSessionRecord(JSON.parse(raw));
  }

  async deleteSession(sessionId) {
    const safeId = path.basename(String(sessionId));
    const target = path.join(this.sessionsDir, `${safeId}.json`);
    await fs.unlink(target).catch(() => {});
  }

  async listSessions(limit = 30) {
    await this.ensureDir();
    const entries = await fs.readdir(this.sessionsDir, { withFileTypes: true }).catch(() => []);
    const jsonFiles = entries
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => path.join(this.sessionsDir, e.name));

    const withStats = await Promise.all(
      jsonFiles.map(async (filePath) => {
        try {
          const st = await fs.stat(filePath);
          return { filePath, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
    );

    const sorted = withStats
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit);

    const loaded = await Promise.all(
      sorted.map(async ({ filePath }) => {
        try {
          const raw = await fs.readFile(filePath, 'utf-8');
          return normalizeSessionRecord(JSON.parse(raw));
        } catch {
          return null;
        }
      })
    );

    return loaded.filter(Boolean);
  }
}

module.exports = { SessionStore };
