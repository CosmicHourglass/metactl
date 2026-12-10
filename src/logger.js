'use strict';

const fs = require('fs');
const path = require('path');

// 全局脱敏池：登记订阅 URL / token / secret 等，任何输出前统一替换。
let secrets = [];
function registerSecret(s) {
  if (s && typeof s === 'string' && s.length >= 4 && !secrets.includes(s)) secrets.push(s);
}
function maskText(s) {
  let out = String(s == null ? '' : s);
  for (const sec of secrets) out = out.split(sec).join('***');
  return out;
}
function maskUrl(raw) {
  try {
    const u = new URL(raw);
    const segs = u.pathname.split('/').filter(Boolean);
    const masked = segs.map((s) => (s.length <= 4 ? s : s.slice(0, 4) + '***'));
    return u.origin + '/' + masked.join('/');
  } catch (_) {
    return String(raw).slice(0, 24) + '***';
  }
}

let ctx = null;
function init(p, opts) {
  ctx = { p, opts: opts || {}, secrets };
  return api;
}

function pad2(n) { return String(n).length < 2 ? '0' + n : String(n); }

// 控制台时间戳：今天只打 HH:mm:ss；不是今天带 MM-dd，跨天回看不歧义。
// 文件日志（writeLog）已有完整 ISO 时间戳，控制台保持简短。
function stampOf(input) {
  const d = input instanceof Date ? input : new Date(input);
  const n = isNaN(d.getTime()) ? new Date() : d;
  const hms = `${pad2(n.getHours())}:${pad2(n.getMinutes())}:${pad2(n.getSeconds())}`;
  const now = new Date();
  const sameDay = n.getFullYear() === now.getFullYear()
    && n.getMonth() === now.getMonth() && n.getDate() === now.getDate();
  return sameDay ? hms : `${pad2(n.getMonth() + 1)}-${pad2(n.getDate())} ${hms}`;
}

function writeLog(line) {
  if (!ctx || !ctx.p) return;
  try {
    fs.mkdirSync(ctx.p.logsDir, { recursive: true });
    fs.appendFileSync(ctx.p.logCli, `[${new Date().toISOString()}] ${maskText(line)}\n`, 'utf8');
  } catch (_) { /* 日志失败不影响主流程 */ }
}

function emit(stream, prefix, msg, ts) {
  const safe = maskText(msg);
  writeLog(prefix + ' ' + safe);
  if (ctx && ctx.opts.quiet) return;
  // json 模式：stdout 只留结构化结果，info/ok/debug 全静默；
  // 但 warn/err 走 stderr，是运行期诊断（内核报错、意外退出、页面审计），
  // 静默的话常驻会话 --json 挂着就是黑洞。stderr 不污染 stdout 的 JSON 流水，
  // 脚本照常解析，人还能看到出事了。
  if (ctx && ctx.opts.json && stream !== process.stderr) return;
  // 控制台行带时间戳；ts 是可覆盖的「事件原时刻」（logtail 转发内核日志时传内核时间）。
  // 文件日志里 writeLog 已有完整 ISO 时间戳，这里保持简短。
  (stream || process.stdout).write((ts || stampOf(new Date())) + ' ' + prefix + safe + '\n');
}

const api = {
  registerSecret, maskText, maskUrl,
  init, writeLog, stampOf,
  info: (m, ts) => emit(process.stdout, '', m, ts),
  ok: (m, ts) => emit(process.stdout, '  OK  ', m, ts),
  warn: (m, ts) => emit(process.stderr, ' WARN ', m, ts),
  err: (m, ts) => emit(process.stderr, ' ERR  ', m, ts),
  // 操作审计：页面上的开关代理 / 切节点等操作回显。走 stderr 而不是 ok 的
  // stdout——json 模式下仍要实时可见（常驻会话的排查线索），同时不污染
  // stdout 的结构化输出。WARN/ERR 是坏消息的语义，审计不该借用。
  audit: (m, ts) => emit(process.stderr, ' AUD  ', m, ts),
  debug: (m, ts) => { if (ctx && ctx.opts.verbose) emit(process.stdout, ' DBG  ', m, ts); },
  // 供命令输出机器可读结果（json 模式有效）
  json(obj) { if (ctx && ctx.opts.json) process.stdout.write(JSON.stringify(obj) + '\n'); },
  // 直接写 stdout，但不落日志文件。给含一次性令牌之类的地址用：
  // 令牌进了日志文件就等于把操作权限留在了磁盘上。
  raw(m) {
    const safe = maskText(m);
    if (ctx && ctx.opts.quiet) return;
    process.stdout.write(safe + '\n');
  },
  printError(err) {
    const code = (err && err.code) || 'E_UNKNOWN';
    const msg = maskText((err && err.message) || String(err));
    const hint = maskText((err && err.hint) || '');
    writeLog(`ERROR ${code} ${msg} | ${hint}`);
    if (ctx && ctx.opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: { code, message: msg, hint } }) + '\n');
    } else {
      process.stderr.write(`${stampOf(new Date())} 错误 [${code}]: ${msg}\n`);
      if (hint) process.stderr.write(`提示: ${hint}\n`);
      if (ctx && ctx.opts.verbose && err && err.stack) process.stderr.write(maskText(err.stack) + '\n');
    }
  },
};

module.exports = api;
