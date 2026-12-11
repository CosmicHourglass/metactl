'use strict';

// 分流模式：只改运行时（PATCH /configs），不落盘。
// 重启后回到 config.json / 订阅生成配置里的默认值——与切换线路不落盘一致。
// CLI（metactl mode）与网页端共用，避免两处实现漂移。

const proc = require('./process');
const sessionEvents = require('./session-events');
const { fail } = require('./errors');

const MODES = ['rule', 'global', 'direct'];
const MODE_SET = new Set(MODES);

const LABELS = {
  rule: '规则',
  global: '全局',
  direct: '直连',
};

function labelOf(mode) {
  const m = String(mode || '').toLowerCase();
  return LABELS[m] || m || '?';
}

function normalize(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase();
}

async function current(ctx) {
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_MODE_NO_KERNEL', '内核未运行，无法查看或切换分流模式',
      '请先执行 metactl start，或用 metactl connect 一条命令连上');
  }
  const r = await proc.controllerRequest(ctx, '/configs', 3000);
  if (!r || r.status !== 200 || !r.data) {
    fail('E_MODE_CONTROLLER', '无法读取内核配置（外部控制器不可达或鉴权失败）',
      '请执行 metactl status 排查');
  }
  const mode = normalize(r.data.mode) || 'rule';
  return { mode, running: true, pid: st.pid || null };
}

async function set(ctx, rawMode) {
  const mode = normalize(rawMode);
  if (!MODE_SET.has(mode)) {
    fail('E_USAGE', '分流模式无效',
      '可用: rule（规则）/ global（全局）/ direct（直连）');
  }
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_MODE_NO_KERNEL', '内核未运行，无法切换分流模式',
      '请先执行 metactl start，或用 metactl connect 一条命令连上');
  }
  // 只改运行时，不写 config.json；重启后仍回配置默认值
  const r = await proc.controllerPatch(ctx, '/configs', { mode });
  if (!r || (r.status !== 204 && r.status !== 200)) {
    const detail = r && r.data && r.data.message ? String(r.data.message) : '';
    fail('E_MODE_FAILED', '切换分流模式失败' + (detail ? '：' + detail : ''),
      '请确认内核仍在运行后重试');
  }
  // 广播给常驻会话控制台（另一个终端里的 connect / web / proxy on）
  sessionEvents.emit(ctx, `分流模式 → ${mode}（${labelOf(mode)}）`);
  return { mode, label: labelOf(mode), running: true, pid: st.pid || null };
}

module.exports = { MODES, MODE_SET, LABELS, labelOf, normalize, current, set };
