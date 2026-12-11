'use strict';

// 常驻会话日志转发器（connect / web / proxy on）：
//   1) mihomo.log 的 warning/error、mihomo.err.log 的裸 stderr → 控制台
//   2) session.events 里其它终端写来的操作（mode / select）→ 控制台审计行
// info 级内核日志一律不转发——连接日志一行一个连接，转发等于刷屏。
//
// 为什么轮询而不是 fs.watch：Windows 的 ReadDirectoryChangesW 对「文件被追加」
// 的通知极不可靠（常只报一次或干脆不报），轮询是 Windows 上做 tail 的标准做法。
// timer 不引用（unref），不会拖住会话退出。
//
// 输出走 logger.warn / err / audit：自动获得脱敏与 --quiet 静默；
// warn/err/audit 都走 stderr，不污染 JSON 模式的 stdout，并同管道落盘 metactl.log。

const fs = require('fs');
const { stampOf } = require('./logger');

const DEFAULT_INTERVAL_MS = 2000;
const DEFAULT_DEDUP_MS = 5000;

// 去重键归一化：拨号失败类的 warning 里带着客户端源端口（127.0.0.1:14421），
// 每条都不同，直接拿 msg 做键等于不去重。把 IPv4:port 折叠成 IPv4:* 后，
// 同一个「节点 + 目标 + 错误」的连续失败才能折叠成一条。
function dedupKey(msg) {
  return String(msg).replace(/(\d{1,3}(?:\.\d{1,3}){3}):\d+/g, '$1:*');
}

// mihomo 行格式: time="..." level=warning msg="..."
// 不锚定行首（前缀可能变），但要求 level 紧邻 msg 且 msg 在行尾，
// 避免 msg 正文里恰好出现 "level=error" 字样被误判。
const LINE_RE = /\blevel=(warning|error)\s+msg="((?:[^"\\]|\\.)*)"\s*$/;
const TIME_RE = /\btime="([^"]*)"/;

// 内核 time="2026-12-10T18:19:38.194253100+08:00" 是内核进程的本地时间
// （同一台机器同一时区），直接字符串切片最稳，不经过 Date 解析
// （纳秒小数秒各引擎解析行为不一）。日期不是今天时带上 MM-dd，
// 跨天回看滚动输出不歧义。解析不出来就回退转发时刻。
function stampFromRaw(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/.exec(String(raw || ''));
  if (!m) return null;
  const now = new Date();
  const pad2 = (n) => (String(n).length < 2 ? '0' + n : String(n));
  const today = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  return (m[1] + '-' + m[2] + '-' + m[3]) === today ? m[4] : `${m[2]}-${m[3]} ${m[4]}`;
}

function parseLine(line) {
  const m = LINE_RE.exec(line);
  if (!m) return null;
  const tm = TIME_RE.exec(line);
  // Go %q 风格转义：\" -> "，\\ -> \。处理不完美也够用——正文里这两种序列极少。
  return {
    level: m[1],
    msg: m[2].replace(/\\(["\\])/g, '$1'),
    ts: stampFromRaw(tm ? tm[1] : ''),
  };
}

function parseEvent(line) {
  try {
    const o = JSON.parse(line);
    if (!o || typeof o !== 'object') return null;
    const msg = o.msg == null ? '' : String(o.msg).trim();
    if (!msg) return null;
    const pid = Number(o.pid);
    return {
      msg,
      pid: Number.isFinite(pid) ? pid : null,
      ts: stampFromRaw(o.t) || null,
    };
  } catch (_) {
    return null;
  }
}

// 读文件新增字节，按行回调。carry 用 Buffer 攒半行，避免中文被切在多字节中间。
function readNewLines(f, onTextLine) {
  let st;
  try { st = fs.statSync(f.path); } catch (_) { return; }
  if (st.size < f.offset) {
    // 文件被删了重建 / 手动清空：重置到新末尾，不把旧内容当新日志回放
    f.offset = st.size;
    f.carry = Buffer.alloc(0);
    return;
  }
  if (st.size === f.offset) return;

  let fd = null;
  try {
    fd = fs.openSync(f.path, 'r');
    const len = st.size - f.offset;
    const buf = Buffer.alloc(len);
    const read = fs.readSync(fd, buf, 0, len, f.offset);
    if (read > 0) {
      f.offset += read;
      const whole = Buffer.concat([f.carry, buf.slice(0, read)]);
      const idx = whole.lastIndexOf(0x0a);
      if (idx < 0) {
        f.carry = whole;
      } else {
        f.carry = whole.slice(idx + 1);
        const text = whole.slice(0, idx).toString('utf8');
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          onTextLine(line);
        }
      }
    }
  } catch (_) { /* 单轮读失败不影响下一轮 */ }
  finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* ignore */ } }
  }
}

// start(ctx, opts) -> stop()。opts: { intervalMs, dedupMs, onLine }。
// onLine(level, msg, ts) 仅供测试注入；不传时走 logger 输出。
function start(ctx, opts) {
  const o = opts || {};
  const p = ctx && ctx.p;
  const logger = ctx && ctx.logger;
  const onLine = typeof o.onLine === 'function' ? o.onLine : null;
  const intervalMs = Math.max(20, parseInt(o.intervalMs, 10) || DEFAULT_INTERVAL_MS);
  const dedupMs = o.dedupMs != null && Number.isFinite(Number(o.dedupMs))
    ? Math.max(0, Number(o.dedupMs)) : DEFAULT_DEDUP_MS;
  const selfPid = process.pid;

  if (!p || !p.logOut || !p.logErr) {
    return function stop() { /* 没有路径可尾随，空操作 */ };
  }
  if (!onLine && !logger) {
    return function stop() { /* 没有输出通道，空操作 */ };
  }

  function outKernel(level, msg, ts) {
    if (onLine) { onLine(level, msg, ts || stampOf(new Date())); return; }
    // 时间戳由 logger 统一拼到行首：有 ts 传内核原时刻，没有则 logger 打转发时刻
    if (level === 'warning') logger.warn('[内核] ' + msg, ts);
    else if (level === 'error') logger.err('[内核] ' + msg, ts);
    else logger.err('[内核/stderr] ' + msg, ts);
  }

  function outAudit(msg, ts) {
    if (onLine) { onLine('audit', msg, ts || stampOf(new Date())); return; }
    logger.audit(msg, ts);
  }

  // parsed=true 的走 mihomo 行解析只放行 warning/error；
  // parsed=false 的是裸 stderr（通常为空，出事时才有货），全量转发。
  const kernelFiles = [
    { path: p.logOut, parsed: true },
    { path: p.logErr, parsed: false },
  ];
  for (const f of kernelFiles) {
    // 启动时从当前末尾开始，不回放历史；文件还不存在则从 0 起，
    // 之后新建出的内容（比如内核崩溃时的 stderr）不会漏
    let size = 0;
    try { size = fs.statSync(f.path).size; } catch (_) { size = 0; }
    f.offset = size;
    f.carry = Buffer.alloc(0);
  }

  // 跨进程操作事件：会话启动时清空，避免上回会话残留刷屏；之后只看新写入
  let eventsFile = null;
  if (p.sessionEvents) {
    try { fs.writeFileSync(p.sessionEvents, ''); } catch (_) { /* 旁路，写失败也不拦会话 */ }
    eventsFile = { path: p.sessionEvents, offset: 0, carry: Buffer.alloc(0) };
  }

  // 去重窗口：key -> { level, count, startedAt }——只作用于内核日志，操作事件不去重
  const recent = new Map();

  function emitKernel(level, msg, ts) {
    const key = level + '\u0000' + dedupKey(msg);
    const e = recent.get(key);
    if (e) { e.count++; return; } // 窗口内重复：只计数不再打
    recent.set(key, { level, count: 1, startedAt: Date.now() });
    outKernel(level, msg, ts);
  }

  // 窗口到期冲账：有累计的补一条汇总（带冲账时刻），没累计的静默清掉
  function flushExpired(now) {
    for (const [k, e] of recent) {
      if (now - e.startedAt < dedupMs) continue;
      if (e.count > 1) outKernel(e.level, `(同样的消息又出现 ${e.count - 1} 次)`);
      recent.delete(k);
    }
  }

  function pollKernel(f) {
    readNewLines(f, (line) => {
      if (f.parsed) {
        const r = parseLine(line);
        if (r) emitKernel(r.level, r.msg, r.ts);
      } else {
        // 裸 stderr 没有内核时间戳，logger 会打转发时刻
        emitKernel('stderr', line);
      }
    });
  }

  function pollEvents(f) {
    readNewLines(f, (line) => {
      const ev = parseEvent(line);
      if (!ev) return;
      // 同进程已通过 logger.audit 即时打过（网页端），跳过避免双打
      if (ev.pid != null && ev.pid === selfPid) return;
      outAudit('CLI 操作: ' + ev.msg, ev.ts);
    });
  }

  function tick() {
    flushExpired(Date.now());
    for (const f of kernelFiles) pollKernel(f);
    if (eventsFile) pollEvents(eventsFile);
  }

  const timer = setInterval(tick, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return function stop() {
    clearInterval(timer);
    recent.clear();
  };
}

module.exports = {
  start, parseLine, parseEvent, dedupKey, DEFAULT_INTERVAL_MS, DEFAULT_DEDUP_MS,
};
