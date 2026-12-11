'use strict';

// 常驻会话：拉起/接管内核 + 本地网页操作端。
// 退出（Ctrl+C）时关闭网页服务、repair 系统代理并停止内核。
// UI 只开关代理，不提供启停内核入口——内核生命周期归本会话。

const web = require('../web');
const proc = require('../process');
const proxy = require('../proxy');
const session = require('../session');
const logtail = require('../logtail');
const lifecycle = require('../lifecycle');
const dnsDirect = require('../dns-direct');

async function run(ctx, args, opts) {
  const { logger } = ctx;
  session.rejectJson(opts, 'web');

  session.acquire(ctx, 'web');
  let torn = false;
  let stopWatch = null;
  let stopTail = null;
  let server = null;

  const teardown = async () => {
    if (torn) return;
    torn = true;
    // 最先停日志转发，收尾过程不再进控制台
    if (stopTail) {
      try { stopTail(); } catch (_) { /* ignore */ }
      stopTail = null;
    }
    if (stopWatch) {
      try { stopWatch(); } catch (_) { /* ignore */ }
      stopWatch = null;
    }
    // 掐断 keep-alive 后立刻往下走，不干等 server.close（浏览器轮询会拖到数百毫秒）
    if (server && server.server) {
      const srv = server.server;
      // Node 16 的自救：closeAllConnections 不存在，用 web.js 自己跟踪的连接列表掐
      if (server.destroyConnections) {
        try { server.destroyConnections(); } catch (_) { /* ignore */ }
      }
      try {
        if (srv.closeAllConnections) srv.closeAllConnections();
      } catch (_) { /* ignore */ }
      try { srv.close(); } catch (_) { /* ignore */ }
    }
    // 会话退出求快：跳过 PowerShell 刷新；stop 内部已跳过 tasklist
    try { proxy.repair(ctx, false, { skipRefresh: true, skipAfter: true }); }
    catch (_) { /* ignore */ }
    try { await proc.stop(ctx); } catch (_) { /* ignore */ }
    session.release(ctx);
  };

  try {
    // startKernel 会从 profile.yaml 重新生成配置；有变或 --dns-system 时重启已运行内核
    const rec = await lifecycle.startKernel(ctx, opts);
    if (rec.reused) {
      logger.info(`内核已在运行 (PID ${rec.pid})，由本网页会话接管`);
    } else {
      logger.ok(`内核已启动 (PID ${rec.pid})`);
    }
    // 内核就位即开始转发它的 warning/error 到本会话控制台；历史日志不回放
    stopTail = logtail.start(ctx);

    server = await web.startServer(ctx, {
      port: opts.port,
      dnsSystem: dnsDirect.wantsDnsSystem(opts),
    });
    // 地址里带令牌，不能落进日志文件
    logger.raw(`  OK  网页控制台已启动: ${server.url}`);
    logger.info('常驻会话：内核随本进程运行；页面里只开关系统代理；按 Ctrl+C 停止');

    if (opts.open !== false) {
      if (!web.openBrowser(server.url)) {
        logger.warn('没能自动打开浏览器，请手动访问上面的地址');
      }
    }

    const waiter = session.waitForExit({
      onSignal: () => { logger.info('正在停止网页服务与内核…'); },
    });
    // 网页服务自己关了也算退出
    server.server.on('close', () => waiter.stop('server-close'));

    stopWatch = session.watchKernel(ctx, () => {
      // 内核死了只收代理，网页保持在线，页面轮询会反映状态
      try { proxy.repair(ctx, false); } catch (_) { /* ignore */ }
      logger.warn('内核意外退出，已尝试关闭系统代理；请重启本会话或执行 metactl start');
    }, {
      // 页面切换直连 DNS 会故意停核再起；忽略停机空窗与刚重启后的短暂抖动
      shouldIgnore: () => {
        const s = server && server.session;
        if (!s) return false;
        if (s.kernelRestarting) return true;
        return !!(s.kernelRestartIgnoreUntil && Date.now() < s.kernelRestartIgnoreUntil);
      },
    });

    // 把 HTTP 服务的 SIGINT 处理交给 session.waitForExit，避免双重监听打架：
    // web 旧逻辑里自己挂了 SIGINT；现在统一走 waiter。
    const reason = await waiter.promise;
    await teardown();
    return { url: server.url, port: server.port, stopped: true, reason };
  } catch (e) {
    await teardown();
    throw e;
  }
}

module.exports = { run };
