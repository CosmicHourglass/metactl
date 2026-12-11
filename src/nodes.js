'use strict';

// 策略组与节点：读 /proxies、切换 select 组选中的节点。
// 命令层与网页端共用这里的逻辑，避免两套实现各自漂移。
//
// mihomo 的组类型决定能不能手动挑：
//   Selector      —— 能切，本模块只对这类组提供切换
//   URLTest       —— 不能切，内核按延迟自动选（订阅里的「自动选择」就是它）
//   Fallback      —— 不能切，按可用性自动降级
//   LoadBalance   —— 不能切，按权重分流
//
// 切换是运行时的：内核一重启就回到订阅里 select 组的第一个候选，也就是默认线路。
// 本工具不做持久化，重启后连默认是明确的设计取舍。

const proc = require('./process');
const sessionEvents = require('./session-events');
const { fail } = require('./errors');

const SWITCHABLE_TYPE = 'selector';

function isSwitchable(group) {
  return !!group && Array.isArray(group.all) && group.all.length > 0
    && String(group.type || '').toLowerCase() === SWITCHABLE_TYPE;
}

// 取节点 history 末条延迟。内核未测过时没有 history；超时常见为大值，交给展示层分类。
function lastHistoryDelay(proxy) {
  if (!proxy || !Array.isArray(proxy.history) || !proxy.history.length) return null;
  const last = proxy.history[proxy.history.length - 1];
  const ms = Number(last && last.delay);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return ms;
}

// 把候选名列表扩成 { name, type, delay }，delay 来自 history 末条（可能为 null）。
function enrichCandidates(proxies, names) {
  const list = Array.isArray(names) ? names : [];
  return list.map((name) => {
    const n = String(name);
    const p = proxies && proxies[n];
    return {
      name: n,
      type: p && p.type != null ? String(p.type) : '',
      delay: lastHistoryDelay(p),
    };
  });
}

// 模糊匹配：精确 → 忽略大小写精确 → 唯一子串。多命中抛 AMBIGUOUS，零命中抛 BAD_*。
function matchName(names, query, kind) {
  const label = kind === 'group' ? '策略组' : '节点';
  const code = kind === 'group' ? 'E_SELECT_BAD_GROUP' : 'E_SELECT_BAD_NODE';
  const q = String(query == null ? '' : query).trim();
  const list = (Array.isArray(names) ? names : []).map((n) => String(n));
  if (!q) {
    fail(code, `缺少${label}名`, kind === 'group'
      ? '可用组名见 metactl select'
      : '候选节点见 metactl select <组名>');
  }

  if (list.indexOf(q) >= 0) return q;

  const lower = q.toLowerCase();
  const exactCi = list.filter((n) => n.toLowerCase() === lower);
  if (exactCi.length === 1) return exactCi[0];
  if (exactCi.length > 1) {
    fail('E_SELECT_AMBIGUOUS', `${label}名「${q}」匹配到多个（大小写不同）`,
      `请改用完整名称：${exactCi.slice(0, 8).join(' / ')}${exactCi.length > 8 ? ' ...' : ''}`);
  }

  const partial = list.filter((n) => n.toLowerCase().indexOf(lower) >= 0);
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    fail('E_SELECT_AMBIGUOUS', `${label}名「${q}」匹配到 ${partial.length} 个`,
      `请写得更完整：${partial.slice(0, 8).join(' / ')}${partial.length > 8 ? ' ...' : ''}`);
  }

  const head = list.slice(0, 10).join(' / ');
  fail(code, `找不到${label}: ${q}`,
    list.length
      ? `可选：${head}${list.length > 10 ? ' ...' : ''}`
      : (kind === 'group' ? '可用组名见 metactl select' : '该组没有候选节点'));
}

// 解析交互编号（1-based）。返回索引或 null（取消 / 空）；非法抛 USAGE。
function parseChoiceIndex(answer, count) {
  const raw = String(answer == null ? '' : answer).trim().toLowerCase();
  if (!raw || raw === 'q' || raw === 'quit') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > count) {
    fail('E_USAGE', `无效编号: ${answer}`, `请输入 1-${count}，或 q 取消`);
  }
  return n - 1;
}

// 组列表。all 数组是代理组的标志；节点本身没有 all。
function groupRows(proxies) {
  const rows = [];
  for (const [name, v] of Object.entries(proxies || {})) {
    if (!v || !Array.isArray(v.all) || !v.all.length) continue;
    rows.push({
      name,
      type: String(v.type || ''),
      now: v.now == null ? null : String(v.now),
      candidates: v.all.length,
      switchable: isSwitchable(v),
    });
  }
  return rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// 某个组的候选节点 + 当前选中。candidates 为 enrichment 对象数组。
function groupDetail(proxies, name) {
  const g = proxies && proxies[name];
  if (!g || !Array.isArray(g.all)) return null;
  return {
    name,
    type: String(g.type || ''),
    now: g.now == null ? null : String(g.now),
    switchable: isSwitchable(g),
    candidates: enrichCandidates(proxies, g.all),
  };
}

async function loadProxies(ctx, timeoutMs) {
  const r = await proc.controllerRequest(ctx, '/proxies', timeoutMs || 8000);
  if (!r || r.status !== 200 || !r.data || !r.data.proxies) {
    fail('E_SELECT_CONTROLLER', '无法读取代理列表（外部控制器不可达或鉴权失败）',
      '请确认内核已启动、控制器地址与 secret 正确；可执行 metactl status 排查');
  }
  return r.data.proxies;
}

// 切换。opts.proxies 可传入已读好的代理列表，避免重复请求。
async function switchNode(ctx, groupName, nodeName, opts) {
  const o = opts || {};
  const proxies = o.proxies || await loadProxies(ctx);
  const group = proxies[groupName];
  if (!group || !Array.isArray(group.all)) {
    fail('E_SELECT_BAD_GROUP', `找不到策略组: ${groupName}`,
      '可用组名见 metactl select');
  }
  if (!isSwitchable(group)) {
    fail('E_SELECT_NOT_SWITCHABLE', `策略组 ${groupName} 的类型是 ${group.type}，不能手动切换`,
      '只有 Selector 类型的组可选节点；URLTest / Fallback 由内核自动挑选');
  }
  if (group.all.indexOf(nodeName) < 0) {
    const head = group.all.slice(0, 10).join(' / ');
    fail('E_SELECT_BAD_NODE', `节点 ${nodeName} 不在策略组 ${groupName} 里`,
      `候选节点：${head}${group.all.length > 10 ? ' ...' : ''}`);
  }

  const r = await proc.controllerPut(ctx, '/proxies/' + encodeURIComponent(groupName), { name: nodeName });
  if (!r) {
    fail('E_SELECT_CONTROLLER', '控制器无响应，切换未完成', '请确认内核仍在运行');
  }
  if (r.status !== 204 && r.status !== 200) {
    const detail = (r.data && r.data.message) ? String(r.data.message) : `HTTP ${r.status}`;
    fail('E_SELECT_FAILED', `切换失败: ${detail}`, '请确认内核仍在运行，且该组类型可选');
  }

  // 回读确认，避免内核悄悄拒绝了请求
  const after = await proc.controllerRequest(ctx, '/proxies/' + encodeURIComponent(groupName), 5000);
  const now = (after && after.data && after.data.now != null) ? String(after.data.now) : null;
  const confirmed = now === nodeName;

  // 切换默认只影响新连接；flush 时关掉已有连接，让后续请求立刻走新节点
  let flushed = false;
  if (o.flush) {
    const d = await proc.controllerDelete(ctx, '/connections');
    flushed = !!(d && (d.status === 204 || d.status === 200));
  }

  // 广播给常驻会话控制台（另一个终端里的 connect / web / proxy on）
  sessionEvents.emit(ctx,
    `切换节点 ${groupName} → ${nodeName}` + (flushed ? '（已关闭旧连接）' : ''));

  return { group: groupName, node: nodeName, now, confirmed, flushed };
}

module.exports = {
  SWITCHABLE_TYPE, isSwitchable, groupRows, groupDetail, loadProxies, switchNode,
  lastHistoryDelay, enrichCandidates, matchName, parseChoiceIndex,
};
