'use strict';

// proxy on  = 常驻会话：在已运行的内核上开系统代理，退出只收代理、不动内核。
// proxy off / fix = 短命令。

const proxy = require('../proxy');
const proc = require('../process');
const session = require('../session');
const logtail = require('../logtail');
const { fail } = require('../errors');

async function runOn(ctx) {
  const { logger } = ctx;
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_KERNEL_NOT_RUNNING', '内核未运行，不能开启系统代理',
      '请先执行 metactl start，或直接用 metactl connect 一条命令连上');
  }

  session.acquire(ctx, 'proxy');
  let torn = false;
  let stopWatch = null;
  let stopTail = null;
  const teardown = () => {
    if (torn) return null;
    torn = true;
    if (stopTail) {
      try { stopTail(); } catch (_) { /* ignore */ }
      stopTail = null;
    }
    if (stopWatch) {
      try { stopWatch(); } catch (_) { /* ignore */ }
      stopWatch = null;
    }
    let r = null;
    try { r = proxy.repair(ctx, false, { skipRefresh: true, skipAfter: true }); }
    catch (_) { /* 尽量收 */ }
    session.release(ctx);
    return r;
  };

  try {
    const pr = proxy.on(ctx, { silent: true });
    logger.ok(`系统代理已开启 -> ${pr.server}`);
    logger.info(`内核仍由 start 保持运行 (PID ${st.pid})；本会话只管代理`);
    logger.info('常驻会话中：按 Ctrl+C 关闭系统代理（内核继续运行）');
    // json 里的 proxyEnv 已随 --json 一起移除，注入用环境变量见 metactl env
    logger.info('提示: Node / curl / git 默认不读系统代理；注入用环境变量见 metactl env');
    // 内核在跑（前面已校验），顺带把它的 warning/error 转发到本会话控制台
    stopTail = logtail.start(ctx);

    const waiter = session.waitForExit({
      onSignal: (reason) => {
        if (reason === 'kernel-dead') {
          logger.warn('内核意外退出，已尝试关闭系统代理');
        } else {
          logger.info('正在关闭系统代理…');
        }
      },
    });
    stopWatch = session.watchKernel(ctx, () => {
      try { proxy.repair(ctx, false); } catch (_) { /* ignore */ }
      waiter.stop('kernel-dead');
    });

    const reason = await waiter.promise;
    const repaired = teardown();

    if (repaired && repaired.changed) {
      logger.ok(repaired.mode === 'restored'
        ? '系统代理已关闭并恢复到开启前的设置'
        : '系统代理已关闭');
    } else {
      logger.info('系统代理已收尾');
    }

    return {
      enabled: false,
      held: true,
      reason,
      stopped: true,
      kernel: { running: !!proc.status(ctx).running, pid: st.pid },
    };
  } catch (e) {
    teardown();
    throw e;
  }
}

async function run(ctx, args, opts) {
  // 整条 proxy 命令（on / off / fix）都不提供 --json：
  // 装配时已不注册该选项，这里统一兜住 program 级的 metactl --json proxy <action>。
  // 独立命令 metactl fix --json 不受影响。
  session.rejectJson(opts, 'proxy');
  const action = String((args && args[0]) || '').toLowerCase();
  if (action === 'on') return runOn(ctx);
  if (action === 'off') return proxy.off(ctx, !!opts.force); // off 自带人话输出
  if (action === 'fix') return require('./fix').run(ctx, args, opts);
  fail('E_USAGE', 'proxy 只接受 on / off / fix 三个动作',
    '示例: metactl proxy on / metactl proxy off / metactl proxy fix（或简写 metactl fix）');
}

module.exports = { run };
