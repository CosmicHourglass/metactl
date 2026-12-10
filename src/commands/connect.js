'use strict';

// 常驻会话：启动内核 + 开启系统代理，前台阻塞；退出（Ctrl+C / 信号）
// 时自动 disconnect。火后不管请改用 metactl start + metactl proxy on。
// 交互式前台命令，不提供 --json。

const lifecycle = require('../lifecycle');
const session = require('../session');

async function run(ctx, args, opts) {
  const { logger } = ctx;
  session.rejectJson(opts, 'connect');

  const result = await lifecycle.hold(ctx, {
    onConnected: async (r) => {
      if (r.kernel.started) {
        logger.ok(`内核已启动 (PID ${r.kernel.pid})`);
      } else {
        logger.info(`内核已在运行 (PID ${r.kernel.pid})，直接复用`);
      }
      logger.ok(`系统代理已开启 -> ${r.proxy.server}`);
      logger.info('提示: Node / curl / git 默认不读系统代理；注入用环境变量见 metactl env');
      logger.info('常驻会话中：按 Ctrl+C 断开（自动关闭代理并停止内核）');
    },
    // 信号一到立刻提示，别等停内核跑完才说话
    onStopping: (reason) => {
      if (reason === 'kernel-dead') {
        logger.warn('内核意外退出，已尝试关闭系统代理');
      } else {
        logger.info('正在断开…');
      }
    },
  });

  const d = result.disconnected;
  if (d) {
    if (d.proxy && d.proxy.changed) {
      logger.ok(d.proxy.restored ? '系统代理已关闭并恢复到开启前的设置' : '系统代理已关闭');
    }
    if (d.kernel && d.kernel.stopped) {
      logger.ok(`内核已停止 (PID ${d.kernel.pid})`);
    }
  }

  return {
    connected: false,
    held: true,
    reason: result.reason,
    stopped: true,
  };
}

module.exports = { run };
