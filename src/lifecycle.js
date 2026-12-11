'use strict';

// 连接 / 断开：把「内核」和「系统代理」两件事合成一条命令。
//
// 顺序是有讲究的，颠倒任何一边都会造成断网：
//   连接 —— 先起内核再开代理。反过来会让系统代理指向一个还没人监听的端口。
//   断开 —— 先关代理再停内核。反过来同样会让代理悬空。
//
// hold 是常驻会话版：connect 后阻塞，退出时 disconnect。短命令语义仍由
// connect / disconnect 本身提供（网页端等组合用法继续调它们）。

const fs = require('fs');
const proc = require('./process');
const proxy = require('./proxy');
const proxyEnv = require('./proxy-env');
const session = require('./session');
const logtail = require('./logtail');
const dnsDirect = require('./dns-direct');
const applyProfile = require('./apply-profile');
const { fail } = require('./errors');

function ensureReady(p) {
  if (!fs.existsSync(p.mihomoExe)) {
    fail('E_KERNEL_NOT_INSTALLED', '内核尚未安装',
      '请执行 metactl kernel install 安装官方内核');
  }
  if (!fs.existsSync(p.profileYaml)) {
    fail('E_NOT_INITIALIZED', '没有配置（缺少 profile.yaml）',
      '请将 Clash/mihomo YAML 放到 .runtime/profile.yaml，或执行 metactl sub --sub <订阅地址>');
  }
}

// 启核前从 profile.yaml 生成配置；已在跑且配置有变（或 --dns-system）则重启。
async function prepareKernel(ctx, opts) {
  const o = opts || {};
  ensureReady(ctx.p);
  const applied = await applyProfile.applyProfile(ctx, { mirror: o.mirror });
  const st = proc.status(ctx);
  const needDns = dnsDirect.wantsDnsSystem(ctx) || dnsDirect.wantsDnsSystem(o);
  let rec = null;
  let started = false;
  if (st.running && (applied.changed || needDns)) {
    if (ctx.logger) {
      if (needDns && !applied.changed) {
        ctx.logger.info(`内核已在运行 (PID ${st.pid})，将按 --dns-system 重启以覆写直连 DNS`);
      } else {
        ctx.logger.info(`配置已更新，重启内核以加载新配置 (PID ${st.pid})`);
      }
    }
    await proc.stop(ctx);
    rec = await proc.start(ctx);
    started = true;
  } else if (st.running) {
    rec = { pid: st.pid, startedAt: st.startedAt || null, version: null };
  } else {
    rec = await proc.start(ctx);
    started = true;
  }
  return { applied, rec, started, reused: !started };
}

// 启动内核。节点选择不落盘，重启后就是订阅里的默认线路。
async function startKernel(ctx, opts) {
  const r = await prepareKernel(ctx, opts);
  return Object.assign({}, r.rec, {
    started: r.started,
    reused: r.reused,
    configChanged: r.applied.changed,
  });
}

async function connect(ctx) {
  const prepared = await prepareKernel(ctx);
  const rec = prepared.rec;
  const started = prepared.started;

  try {
    const pr = proxy.on(ctx, { silent: true });
    const env = proxyEnv.build(ctx.cfg);
    return {
      connected: true,
      kernel: {
        running: true,
        pid: rec.pid,
        started,
        reused: !started,
        version: rec.version || null,
      },
      proxy: { enabled: true, server: pr.server, refreshed: pr.refreshed },
      mixedPort: env.mixedPort,
      proxyEnv: {
        httpProxy: env.httpProxy,
        httpsProxy: env.httpsProxy,
        allProxy: env.allProxy,
        noProxy: env.noProxy,
      },
    };
  } catch (e) {
    // 代理没开成就不算连上：把本次启动的内核收回去，
    // 别留下「内核在跑但没代理」这种半吊子状态
    if (started) {
      try { await proc.stop(ctx); } catch (_) { /* 回滚失败不掩盖原始错误 */ }
    }
    throw e;
  }
}

async function disconnect(ctx, force) {
  // 先解除系统代理。代理还指着本工具而内核已经停了，浏览器会直接连不上。
  let pr;
  try {
    pr = proxy.repair(ctx, !!force);
  } catch (e) {
    e.hint = (e.hint ? e.hint + '；' : '') + '系统代理尚未解除，内核保持运行，请先处理代理再执行 metactl disconnect';
    throw e;
  }

  const st = proc.status(ctx);
  let stopped = false;
  let pid = null;
  if (st.running) {
    const r = await proc.stop(ctx);
    stopped = !!(r && r.stopped);
    pid = (r && r.pid) ? r.pid : st.pid;
  }

  return {
    connected: false,
    proxy: {
      changed: !!pr.changed,
      mode: pr.mode || null,
      reason: pr.reason || null,
      restored: pr.mode === 'restored',
    },
    kernel: { running: false, stopped, pid },
  };
}

// 常驻会话：拉起/复用内核并开代理，前台阻塞到退出条件，再一键收干净。
// opts.onConnected(connected) 在阻塞前调用，方便命令层先打 JSON / 人话。
async function hold(ctx, opts) {
  session.acquire(ctx, 'connect');
  let torn = false;
  let stopWatch = null;
  let stopTail = null;
  const teardown = async () => {
    if (torn) return null;
    torn = true;
    // 最先掐断日志转发：后面收代理 / 停内核的过程没必要再进控制台
    if (stopTail) {
      try { stopTail(); } catch (_) { /* ignore */ }
      stopTail = null;
    }
    if (stopWatch) {
      try { stopWatch(); } catch (_) { /* ignore */ }
      stopWatch = null;
    }
    let r = null;
    // 会话退出求快：先收代理（跳过慢的 WinInet 刷新）再停内核
    try {
      let pr;
      try {
        pr = proxy.repair(ctx, false, { skipRefresh: true, skipAfter: true });
      } catch (_) {
        pr = { changed: false, mode: null, reason: 'repair-failed' };
      }
      let stopped = false;
      let pid = null;
      try {
        const sr = await proc.stop(ctx);
        stopped = !!(sr && sr.stopped);
        pid = sr && sr.pid ? sr.pid : null;
      } catch (_) { /* 尽量停 */ }
      r = {
        connected: false,
        proxy: {
          changed: !!pr.changed,
          mode: pr.mode || null,
          reason: pr.reason || null,
          restored: pr.mode === 'restored',
        },
        kernel: { running: false, stopped, pid },
      };
    } catch (_) { /* 尽量收；原始错误由外层处理 */ }
    session.release(ctx);
    return r;
  };

  try {
    const connected = await connect(ctx);
    // 连上即开始转发内核 warning/error 到控制台；历史日志不回放
    stopTail = logtail.start(ctx);
    if (opts && typeof opts.onConnected === 'function') {
      await opts.onConnected(connected);
    }

    const waiter = session.waitForExit({
      onSignal: (reason) => {
        if (opts && typeof opts.onStopping === 'function') opts.onStopping(reason);
      },
    });
    stopWatch = session.watchKernel(ctx, (reason) => {
      // 内核意外死亡：先收代理，再唤醒阻塞，避免悬空。
      // 死因立刻打出来：pid-reused（PID 被复用，内核其实早死了）和
      // pid-dead（进程刚退出）在排查时是两种完全不同的病。
      try { proxy.repair(ctx, false); } catch (_) { /* ignore */ }
      try {
        if (ctx && ctx.logger) {
          ctx.logger.warn(`内核进程已退出${reason ? ` (${reason})` : ''}，正在断开`);
        }
      } catch (_) { /* ignore */ }
      waiter.stop('kernel-dead');
    });

    const reason = await waiter.promise;
    const disconnected = await teardown();
    return { connected, disconnected, reason, held: true };
  } catch (e) {
    await teardown();
    throw e;
  }
}

module.exports = { ensureReady, prepareKernel, startKernel, connect, disconnect, hold };
