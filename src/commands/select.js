'use strict';

// 切换线路：查看策略组、查看候选节点、把某个组切到指定节点。
//
// 用法：
//   metactl select                      列出组；TTY 下可编号交互选择
//   metactl select <组名>                列出候选；TTY 下可编号选节点
//   metactl select <组名> <节点名>         切换（组名/节点名支持模糊匹配）
//   metactl select <组名> --test         先测该组延迟再列出/选择
//
// 只有 Selector 类型的组能手动挑节点；「自动选择」这类 URLTest 组由内核按延迟自动选，
// 对它执行切换会被内核拒绝，所以这里提前拦下来并说明原因。

const readline = require('readline');
const proc = require('../process');
const nodes = require('../nodes');
const speed = require('./speed');
const { fail } = require('../errors');

// 中文是全角，按字符数补空格会歪。这里按显示宽度算。
function displayWidth(s) {
  let w = 0;
  for (const ch of String(s == null ? '' : s)) {
    const c = ch.codePointAt(0);
    const wide = (c >= 0x1100 && c <= 0x115f)
      || (c >= 0x2e80 && c <= 0xa4cf)
      || (c >= 0xac00 && c <= 0xd7a3)
      || (c >= 0xf900 && c <= 0xfaff)
      || (c >= 0xfe30 && c <= 0xfe4f)
      || (c >= 0xff00 && c <= 0xff60)
      || (c >= 0xffe0 && c <= 0xffe6)
      || (c >= 0x20000 && c <= 0x3fffd);
    w += wide ? 2 : 1;
  }
  return w;
}

function pad(s, n) {
  const str = String(s == null ? '' : s);
  return str + ' '.repeat(Math.max(0, n - displayWidth(str)));
}

function isInteractive(opts) {
  return !(opts && opts.json) && !!(process.stdin.isTTY && process.stdout.isTTY);
}

function ask(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(String(answer || '').trim()));
  });
}

function delayText(c, timeout) {
  const ms = c && typeof c.delay === 'number' ? c.delay : null;
  if (ms == null) return '-';
  const state = speed.classifyDelay(ms, timeout || speed.DEFAULT_TIMEOUT);
  if (state === 'timeout') return '超时';
  if (state === 'error') return '错误';
  if (state === 'measured') return String(ms) + ' ms';
  return '-';
}

function sortCandidates(list, byDelay) {
  const arr = list.slice();
  if (!byDelay) return arr;
  const timeout = speed.DEFAULT_TIMEOUT;
  arr.sort((a, b) => {
    const sa = speed.classifyDelay(a.delay, timeout);
    const sb = speed.classifyDelay(b.delay, timeout);
    const ra = sa === 'measured' ? 0 : (sa === 'timeout' ? 1 : 2);
    const rb = sb === 'measured' ? 0 : (sb === 'timeout' ? 1 : 2);
    if (ra !== rb) return ra - rb;
    if (ra === 0) return a.delay - b.delay;
    return String(a.name).localeCompare(String(b.name));
  });
  return arr;
}

function applyDelayMap(candidates, delayMap) {
  if (!delayMap) return candidates;
  return candidates.map((c) => {
    const m = delayMap[c.name];
    if (!m) return c;
    if (m.state === 'measured' && typeof m.delay === 'number') {
      return Object.assign({}, c, { delay: m.delay });
    }
    // 超时/错误用大值写入，展示层 classifyDelay 能认出
    if (m.state === 'timeout') {
      return Object.assign({}, c, { delay: speed.DEFAULT_TIMEOUT });
    }
    if (m.state === 'error') {
      return Object.assign({}, c, { delay: 1e6 });
    }
    return c;
  });
}

async function measureGroupDelays(ctx, proxies, groupName) {
  const groups = speed.collectGroups(proxies);
  const { chosen, universe } = speed.pickGroups(groups, [groupName]);
  const names = speed.leafNodes(proxies, universe);
  if (!names.length) return { delayMap: Object.create(null), url: null, timeout: speed.DEFAULT_TIMEOUT };
  const groupUrls = speed.readGroupUrls(ctx.p.configYaml);
  const url = speed.resolveUrl({}, groupUrls, chosen.map((g) => g.name));
  const timeout = speed.DEFAULT_TIMEOUT;
  const measured = await speed.measureAll(ctx, names, url, timeout);
  const delayMap = Object.create(null);
  for (const r of measured) {
    delayMap[r.name] = { state: r.state, delay: r.delay, detail: r.detail || null };
  }
  return { delayMap, url, timeout, tested: names.length };
}

function printCandidateList(logger, detail, candidates, timeout) {
  const wName = Math.max(4, ...candidates.map((c) => displayWidth(c.name)));
  const wType = Math.max(4, ...candidates.map((c) => displayWidth(c.type || '-')));
  const width = String(candidates.length).length;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const mark = c.name === detail.now ? '   ← 当前' : '';
    const dl = pad(delayText(c, timeout), 8);
    const ty = pad(c.type || '-', wType);
    logger.info(`  ${String(i + 1).padStart(width)}. ${dl}  [${ty}]  ${pad(c.name, wName)}${mark}`);
  }
}

async function promptPick(logger, title, lines, count) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    logger.info(title);
    for (const line of lines) logger.info(line);
    logger.info('  q) 取消');
    const answer = await ask(rl, '请输入编号: ');
    const idx = nodes.parseChoiceIndex(answer, count);
    if (idx == null) {
      fail('E_USAGE', '已取消', '需要时可再执行 metactl select');
    }
    return idx;
  } finally {
    rl.close();
  }
}

async function finishSwitch(ctx, logger, groupName, nodeName, proxies, opts) {
  const r = await nodes.switchNode(ctx, groupName, nodeName, {
    proxies,
    flush: !!(opts && opts.flush),
  });
  const out = { selected: r };
  logger.json(out);
  if (r.confirmed) {
    logger.ok(`已切换: ${r.group} → ${r.node}`);
  } else {
    logger.warn(`已请求切换 ${r.group} → ${r.node}，但内核回读到的选中项是 ${r.now || '(空)'}`);
  }
  if (r.flushed) {
    logger.info('已关闭旧连接，新流量将走当前节点');
  } else {
    logger.info('提示: 切换只影响新建立的连接，已有的连接仍走原来的节点；加 --flush 可关闭旧连接');
  }
  return out;
}

async function pickNodeInteractive(ctx, logger, detail, proxies, opts, delayMap, timeout) {
  let candidates = applyDelayMap(detail.candidates, delayMap);
  candidates = sortCandidates(candidates, !!(opts && opts.test) || !!delayMap);
  const lines = [];
  const wName = Math.max(4, ...candidates.map((c) => displayWidth(c.name)));
  const wType = Math.max(4, ...candidates.map((c) => displayWidth(c.type || '-')));
  const width = String(candidates.length).length;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const mark = c.name === detail.now ? '   ← 当前' : '';
    const dl = pad(delayText(c, timeout), 8);
    const ty = pad(c.type || '-', wType);
    lines.push(`  ${String(i + 1).padStart(width)}. ${dl}  [${ty}]  ${pad(c.name, wName)}${mark}`);
  }
  const idx = await promptPick(logger,
    `策略组 ${detail.name} 候选节点（${candidates.length} 个）:`, lines, candidates.length);
  return finishSwitch(ctx, logger, detail.name, candidates[idx].name, proxies, opts);
}

async function run(ctx, args, opts) {
  const { logger } = ctx;
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_SELECT_NO_KERNEL', '内核未运行，无法查看或切换节点',
      '请先执行 metactl start，或用 metactl connect 一条命令连上');
  }

  const interactive = isInteractive(opts);
  const wantTest = !!(opts && opts.test);
  const [groupArg, nodeArg] = args || [];
  const proxies = await nodes.loadProxies(ctx);
  const groups = nodes.groupRows(proxies);
  const groupNames = groups.map((g) => g.name);

  // 一、无组名
  if (!groupArg) {
    if (interactive) {
      const switchable = groups.filter((g) => g.switchable);
      if (!switchable.length) {
        const out = { groups };
        logger.json(out);
        logger.warn('没有可手动切换的 Selector 策略组');
        return out;
      }
      const w = Math.max(...switchable.map((g) => displayWidth(g.name)));
      const lines = switchable.map((g, i) =>
        `  ${i + 1}) ${pad(g.name, w)}  [${g.type}] → ${g.now || '(未选中)'}`);
      const idx = await promptPick(logger, `可切换策略组（${switchable.length} 个）:`, lines, switchable.length);
      const picked = switchable[idx];
      const detail = nodes.groupDetail(proxies, picked.name);
      let delayMap = null;
      let timeout = speed.DEFAULT_TIMEOUT;
      if (wantTest) {
        logger.info(`正在测速策略组 ${detail.name} …`);
        const m = await measureGroupDelays(ctx, proxies, detail.name);
        delayMap = m.delayMap;
        timeout = m.timeout;
        if (m.url) logger.info(`测试地址 ${m.url} | 超时 ${timeout} ms | 节点 ${m.tested}`);
      }
      return pickNodeInteractive(ctx, logger, detail, proxies, opts, delayMap, timeout);
    }

    const out = { groups };
    logger.json(out);
    if (!groups.length) {
      logger.warn('订阅里没有策略组，请更新 profile.yaml 或执行 metactl sub');
      return out;
    }
    logger.info(`策略组（${groups.length} 个）:`);
    const w = Math.max(...groups.map((g) => displayWidth(g.name)));
    for (const g of groups) {
      const mark = g.switchable ? '' : '（内核自动选）';
      logger.info(`  ${pad(g.name, w)}  [${g.type}] → ${g.now || '(未选中)'}${mark}`);
    }
    logger.info('提示: TTY 下直接 metactl select 可编号选择；脚本用 metactl select <组名> <节点名>');
    return out;
  }

  const groupName = nodes.matchName(groupNames, groupArg, 'group');
  const detail = nodes.groupDetail(proxies, groupName);
  if (!detail) {
    fail('E_SELECT_BAD_GROUP', `找不到策略组: ${groupName}`,
      '可用组名见 metactl select');
  }

  let delayMap = null;
  let timeout = speed.DEFAULT_TIMEOUT;
  if (wantTest) {
    logger.info(`正在测速策略组 ${detail.name} …`);
    const m = await measureGroupDelays(ctx, proxies, detail.name);
    delayMap = m.delayMap;
    timeout = m.timeout;
    if (m.url) logger.info(`测试地址 ${m.url} | 超时 ${timeout} ms | 节点 ${m.tested}`);
  }

  // 二、有组名无节点名
  if (!nodeArg) {
    if (interactive && detail.switchable) {
      return pickNodeInteractive(ctx, logger, detail, proxies, opts, delayMap, timeout);
    }

    let candidates = applyDelayMap(detail.candidates, delayMap);
    if (wantTest) candidates = sortCandidates(candidates, true);
    const out = { group: Object.assign({}, detail, { candidates }) };
    logger.json(out);
    logger.info(`策略组 ${detail.name} [${detail.type}] 当前选中: ${detail.now || '(未选中)'}`);
    if (!detail.switchable) {
      logger.warn('该组不是 Selector 类型，由内核自动选择，不能手动切换');
      return out;
    }
    logger.info(`候选节点（${candidates.length} 个）:`);
    printCandidateList(logger, detail, candidates, timeout);
    logger.info('提示: 切换用 metactl select ' + detail.name + ' <节点名>（支持模糊匹配）');
    return out;
  }

  // 三、切换（模糊匹配节点名）
  const nodeNames = detail.candidates.map((c) => c.name);
  const nodeName = nodes.matchName(nodeNames, nodeArg, 'node');
  return finishSwitch(ctx, logger, detail.name, nodeName, proxies, opts);
}

module.exports = {
  run, displayWidth, pad, sortCandidates, applyDelayMap, delayText, measureGroupDelays,
};
