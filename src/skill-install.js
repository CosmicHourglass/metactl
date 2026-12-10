'use strict';

// 把仓库内置的极简 skill 复制到智能体技能目录。
// 范围：global = 用户主目录；project = 当前项目目录（默认 cwd）。
// 测试可注入 homedir / projectRoot。

const fs = require('fs');
const path = require('path');
const os = require('os');
const { writeAtomic } = require('./paths');
const { fail } = require('./errors');

const SKILL_NAME = 'metactl';
const SKILL_REL = path.join('skills', SKILL_NAME, 'SKILL.md');
const SCOPES = ['global', 'project'];

// globalParts：相对用户主目录；projectParts：相对项目根
const TARGETS = [
  {
    id: 'cursor', label: 'Cursor',
    globalParts: ['.cursor', 'skills'],
    projectParts: ['.cursor', 'skills'],
  },
  {
    id: 'claude', label: 'Claude Code',
    globalParts: ['.claude', 'skills'],
    projectParts: ['.claude', 'skills'],
  },
  {
    // Codex：用户级仍用 legacy .codex/skills；项目级走官方 .agents/skills
    id: 'codex', label: 'Codex',
    globalParts: ['.codex', 'skills'],
    projectParts: ['.agents', 'skills'],
  },
  {
    id: 'workbuddy', label: 'WorkBuddy',
    globalParts: ['.workbuddy', 'skills'],
    projectParts: ['.workbuddy', 'skills'],
  },
];

const TARGET_IDS = TARGETS.map((t) => t.id);

function normalizeScope(raw) {
  const s = String(raw == null ? 'global' : raw).trim().toLowerCase();
  if (s === 'global' || s === 'user' || s === 'home') return 'global';
  if (s === 'project' || s === 'local' || s === 'cwd') return 'project';
  fail('E_USAGE', `未知安装范围: ${raw}`, '可用: global（全局）或 project（当前项目）');
}

function baseDir(scope, opts) {
  const o = opts || {};
  if (scope === 'project') {
    return path.resolve(o.projectRoot || process.cwd());
  }
  return o.homedir || os.homedir();
}

function targetDir(id, scope, opts) {
  const t = TARGETS.find((x) => x.id === id);
  if (!t) return null;
  const parts = scope === 'project' ? t.projectParts : t.globalParts;
  return path.join(baseDir(scope, opts), ...parts, SKILL_NAME);
}

function skillFile(dir) {
  return path.join(dir, 'SKILL.md');
}

function listTargets(scope, opts) {
  const sc = normalizeScope(scope);
  return TARGETS.map((t) => {
    const dir = targetDir(t.id, sc, opts);
    const file = skillFile(dir);
    let enabled = false;
    try { enabled = fs.statSync(file).isFile(); } catch (_) { /* 未安装 */ }
    return {
      id: t.id,
      label: t.label || t.id,
      scope: sc,
      dir,
      path: file,
      enabled,
      restartHint: t.id === 'workbuddy',
    };
  });
}

function resolveSource(programRoot) {
  if (!programRoot) {
    fail('E_SKILL_SOURCE', '无法定位程序根目录', '请在完整安装的 metactl 下执行');
  }
  const file = path.join(programRoot, SKILL_REL);
  try {
    if (!fs.statSync(file).isFile()) throw new Error('not file');
  } catch (_) {
    fail('E_SKILL_SOURCE', '内置 skill 文件缺失: skills/metactl/SKILL.md',
      '包装不完整，请重装 metactl 或从源码树运行');
  }
  return file;
}

function normalizeIds(rawIds) {
  const ids = [];
  const seen = new Set();
  for (const raw of rawIds || []) {
    const id = String(raw || '').trim().toLowerCase();
    if (!id) continue;
    if (id === 'all') {
      for (const t of TARGET_IDS) {
        if (!seen.has(t)) { seen.add(t); ids.push(t); }
      }
      continue;
    }
    if (!TARGET_IDS.includes(id)) {
      fail('E_SKILL_BAD_TARGET', `未知安装通道: ${id}`,
        '可用: ' + TARGET_IDS.join(', ') + ', all');
    }
    if (!seen.has(id)) { seen.add(id); ids.push(id); }
  }
  return ids;
}

function install(ids, opts) {
  const o = opts || {};
  const scope = normalizeScope(o.scope);
  const source = resolveSource(o.programRoot);
  const body = fs.readFileSync(source, 'utf8');
  const selected = normalizeIds(ids);
  if (!selected.length) {
    fail('E_USAGE', '未指定安装通道', '使用 --to cursor|claude|codex|workbuddy|all');
  }
  const results = [];
  for (const id of selected) {
    const dir = targetDir(id, scope, o);
    const file = skillFile(dir);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(file, body);
    results.push({
      id, scope, dir, path: file, ok: true, enabled: true,
      restartHint: id === 'workbuddy',
    });
  }
  return results;
}

function remove(ids, opts) {
  const o = opts || {};
  const scope = normalizeScope(o.scope);
  const selected = normalizeIds(ids);
  if (!selected.length) {
    fail('E_USAGE', '未指定移除通道', '使用 --to cursor|claude|codex|workbuddy|all');
  }
  const results = [];
  for (const id of selected) {
    const dir = targetDir(id, scope, o);
    const file = skillFile(dir);
    let removed = false;
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        removed = true;
      }
      if (fs.existsSync(dir)) {
        const left = fs.readdirSync(dir);
        if (left.length === 0) fs.rmdirSync(dir);
      }
    } catch (err) {
      fail('E_IO', `移除 skill 失败 (${id}): ${err.message}`,
        '请检查该目录权限后重试', err);
    }
    results.push({
      id, scope, dir, path: file, ok: true, enabled: false, removed,
      restartHint: id === 'workbuddy',
    });
  }
  return results;
}

module.exports = {
  TARGETS, TARGET_IDS, SCOPES, SKILL_NAME, SKILL_REL,
  normalizeScope, listTargets, resolveSource, normalizeIds,
  install, remove, targetDir, baseDir,
};
