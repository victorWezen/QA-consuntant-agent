'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

async function listSkills(workspaceRoot) {
  const roots = [
    path.join(workspaceRoot, 'skills'),
    path.join(workspaceRoot, '.agents', 'skills'),
  ];

  const results = [];
  const seen = new Set();

  for (const base of roots) {
    const entries = await fs.readdir(base, { withFileTypes: true }).catch(() => []);
    const dirs = entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name));

    await Promise.all(
      dirs.map(async (dir) => {
        const skillMd = path.join(base, dir.name, 'SKILL.md');
        try {
          const st = await fs.stat(skillMd);
          if (st.isFile() && !seen.has(dir.name)) {
            seen.add(dir.name);
            results.push({ name: dir.name, path: skillMd });
          }
        } catch {
          // ignore missing SKILL.md
        }
      })
    );
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}

async function readSkillContent(skillPath) {
  return fs.readFile(skillPath, 'utf-8');
}

module.exports = {
  listSkills,
  readSkillContent,
};
