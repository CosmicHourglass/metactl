'use strict';

// 跨进程操作广播：另一个终端里的 mode / select 等短命令成功后，
// 往 .runtime/logs/session.events 追加一行；常驻会话的 logtail 尾随这条文件，
// 把操作回显到 connect / web / proxy on 的控制台。
//
// 为什么不用内核日志：mihomo 对切模式 / 切节点几乎不写 warning/error，
// logtail 只盯那些级别，本来就看不见。为什么不 IPC：Windows 上命名管道 /
// 套接字对「可选旁听」过重，追加文件 + 轮询与现有 logtail 同构。
//
// 带 pid：同进程写的事件（网页端已经 logger.audit 过）logtail 会跳过，
// 避免页面操作在控制台打两遍。

const fs = require('fs');
const path = require('path');

function emit(ctx, message) {
  const file = ctx && ctx.p && ctx.p.sessionEvents;
  if (!file) return;
  const msg = String(message == null ? '' : message).trim();
  if (!msg) return;
  const line = JSON.stringify({
    t: new Date().toISOString(),
    pid: process.pid,
    msg,
  }) + '\n';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line, 'utf8');
  } catch (_) { /* 旁路通道，写失败不影响主流程 */ }
}

module.exports = { emit };
