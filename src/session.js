'use strict';

// 常驻会话公共件：connect / web / proxy on 共用。
//
// 模型：代理是会话级资源，内核可持久。同一运行态同一时刻只允许一个会话持锁；
// 会话退出时各自决定要不要停内核，但都必须尽量把系统代理收干净。

const fs = require('fs');
const { writeAtomic, readJson } = require('./paths');
const { fail } = require('./errors');
const proc = require('./process');

const KINDS = new Set(['connect', 'web', 'proxy']);
const WATCH_MS = 5000;

// 会话事件留痕：只落盘不打控制台——命令层已有各自的启动/收尾提示，
// 控制台再打一遍是噪音；但日志文件里需要这条时间线，排查「昨晚几点断的」全靠它。
// 防御式检查：测试用的 stub logger 可能没有 writeLog。
function logEvent(ctx, msg) {
  try {
    if (ctx && ctx.logger && typeof ctx.logger.writeLog === 'function') {
      ctx.logger.writeLog(`SESSION ${msg}`);
    }
  } catch (_) { /* 留痕失败不影响会话本身 */ }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM 表示进程存在但当前权限打不到，按存活处理，避免误覆盖别人的锁
    return !!(e && e.code === 'EPERM');
  }
}

function acquire(ctx, kind) {
  if (!KINDS.has(kind)) {
    fail('E_USAGE', `未知会话类型: ${kind}`, '可用: connect / web / proxy');
  }
  const { p, migration } = ctx;
  const existing = readJson(p.sessionLock, null);
  // 经 module.exports 调用，便于测试替换 pidAlive
  if (existing && existing.pid && existing.pid !== process.pid
      && module.exports.pidAlive(existing.pid)) {
    fail('E_SESSION_HELD',
      `已有常驻会话在运行 (kind=${existing.kind || '?'}, PID ${existing.pid})`,
      '先结束那个会话（Ctrl+C），或改用短命令 start / stop / proxy off / disconnect');
  }

  const rec = {
    pid: process.pid,
    kind,
    startedAt: new Date().toISOString(),
    instanceId: migration && migration.instanceId ? migration.instanceId : null,
  };
  writeAtomic(p.sessionLock, JSON.stringify(rec, null, 2) + '\n');
  logEvent(ctx, `acquired kind=${kind} pid=${process.pid}`);
  return rec;
}

function release(ctx) {
  const { p } = ctx;
  const existing = readJson(p.sessionLock, null);
  // 只清自己写的锁，避免误删别的进程刚抢到的锁
  if (!existing || existing.pid !== process.pid) return false;
  try { fs.rmSync(p.sessionLock, { force: true }); } catch (_) { /* ignore */ }
  logEvent(ctx, `released kind=${existing.kind || '?'} pid=${process.pid}`);
  return true;
}

// 返回 { promise, stop }：SIGINT / SIGTERM / 外部 stop() 任一触发即 resolve。
//
// 故意不监听 stdin end/close：Windows 上许多终端（含 IDE 集成终端、无管道的
// 子进程）stdin 不是 TTY 且会立刻结束，一监听会话就「秒退」，常驻语义全废。
// Agent 中断应对准杀进程 / 发信号，而不是靠关 stdin。
//
// 另：Windows 上仅 process.on('SIGINT') 不会占用事件循环句柄，Node 会在
// Promise 还挂着时以 exit 0 直接退出——所以必须再钉一个 ref 住的 timer。
//
// opts.onSignal(reason) 在 resolve 之前同步调用，供命令层立刻打印「正在断开…」，
// 避免 teardown（停内核等）跑完才有反馈。
function waitForExit(opts) {
  let settled = false;
  let resolveFn = null;
  const promise = new Promise((resolve) => { resolveFn = resolve; });
  // 一小时跳一次即可；关键是不要 unref，把会话钉在前台
  const keepAlive = setInterval(() => {}, 60 * 60 * 1000);

  const finish = (reason) => {
    if (settled) return;
    settled = true;
    const why = reason || 'signal';
    // Ctrl+C 后先换行，避免提示粘在同一行像没反应
    try { process.stdout.write('\n'); } catch (_) { /* ignore */ }
    if (opts && typeof opts.onSignal === 'function') {
      try { opts.onSignal(why); } catch (_) { /* ignore */ }
    }
    clearInterval(keepAlive);
    cleanup();
    resolveFn(why);
  };

  const onSig = () => finish('signal');

  function cleanup() {
    process.removeListener('SIGINT', onSig);
    process.removeListener('SIGTERM', onSig);
  }

  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);

  return { promise, stop: finish };
}

// 内核意外死亡时回调一次（带上死因 reason）；返回取消函数。interval 不引用，以免拖住进程退出。
// reason 来自 proc.status：pid-dead / pid-reused / foreign-pid / no-pid——
// 「进程直接退了」和「PID 记录里的进程早就不是内核」在排查时是两种病，必须区分。
// opts.watchMs 仅供测试缩短巡检间隔。
// opts.shouldIgnore(reason)：预期内停机（如网页切换直连 DNS 的 stop→start）返回 true 则
// 本轮跳过且不解除巡检，避免把故意重启当成「内核意外退出」并永久关掉监视。
function watchKernel(ctx, onDead, opts) {
  let fired = false;
  const watchMs = (opts && Number(opts.watchMs) > 0) ? Number(opts.watchMs) : WATCH_MS;
  const timer = setInterval(() => {
    if (fired) return;
    let running = false;
    let reason = null;
    // 巡检走快路径：不必每次 tasklist（约 1s）
    try {
      const st = proc.status(ctx, { skipImageCheck: true });
      running = !!st.running;
      reason = (st && st.reason) || null;
    } catch (_) { running = false; }
    if (!running) {
      if (opts && typeof opts.shouldIgnore === 'function') {
        try {
          if (opts.shouldIgnore(reason)) return;
        } catch (_) { /* 忽略判定失败，按意外死亡处理 */ }
      }
      fired = true;
      clearInterval(timer);
      try { onDead(reason); } catch (_) { /* ignore */ }
    }
  }, watchMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => {
    fired = true;
    clearInterval(timer);
  };
}

// 会话与 proxy 命令不提供 --json：connect / web / proxy 装配时已不注册该选项
//（on / off / fix 三个动作都不给），这里兜底拦住 program 级传进来的
// metactl --json connect 这类写法。独立短命令（fix / status 等）的 --json 不受影响。
function rejectJson(opts, name) {
  if (opts && opts.json) {
    fail('E_USAGE', `${name || '本命令'} 不提供 --json（前台交互命令，无结构化输出）`,
      '脚本请以退出码判断结果；需要结构化输出可用 metactl status --json 或 metactl fix --json');
  }
}

module.exports = {
  KINDS,
  WATCH_MS,
  acquire,
  release,
  waitForExit,
  watchKernel,
  pidAlive,
  rejectJson,
};
