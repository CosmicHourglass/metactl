'use strict';

// 本地网页操作端：在回环地址上开一个 HTTP 服务，用浏览器完成日常操作
// （看状态、切节点、开关系统代理）。内核生命周期归 metactl web 常驻会话。
//
// 安全约束：
//   - 只监听 127.0.0.1，不对外暴露，也不提供改成外网地址的选项
//   - 所有 /api/* 都要求带一次性令牌（启动时随机生成，随地址一起给页面）
//     浏览器里的恶意页面读不到本机地址栏里的令牌，也就调不动这些接口

const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const proc = require('./process');
const proxy = require('./proxy');
const nodes = require('./nodes');
const modeApi = require('./mode');
const speed = require('./commands/speed');
const route = require('./commands/route');
const { PAGE } = require('./web-page');
const { fail } = require('./errors');
const { resolveExe } = require('./system');

function syncDnsOpt(ctx, enabled) {
  ctx.opts = Object.assign({}, ctx.opts || {}, { dnsSystem: !!enabled });
}

const HOST = '127.0.0.1';
const MAX_BODY = 64 * 1024;
const COOKIE_NAME = 'metactl_token';
const CONNECTIONS_CAP = 200;

// 从 Cookie 里取令牌：用户从 metactl web 打开过一次之后，
// 直接访问根路径（没带 ?token=）也能继续用，不会因为丢了地址参数就废掉。
function cookieToken(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); }
      catch (_) { return null; }
    }
  }
  return null;
}

function clampPort(value, fallback) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1024 || n > 65535) return fallback;
  return n;
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    // 必须按字节攒完再一次性解码：中文是 3 字节 UTF-8，
    // 边收边 toString 的话，一个汉字被切在两个数据块之间就会解成乱码。
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { tooLarge = true; req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) { resolve(null); return; }
      let raw = '';
      try { raw = Buffer.concat(chunks).toString('utf8'); } catch (_) { resolve(null); return; }
      try { resolve(JSON.parse(raw || '{}')); } catch (_) { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

// 注册表读不到时不能把整个页面拖垮：状态照常给，代理那一栏显示未知。
function safeProxyState(ctx) {
  try {
    const s = proxy.current();
    return { enabled: !!s.enabled, server: s.server || null, error: null };
  } catch (e) {
    return { enabled: false, server: null, error: (e && e.code) || 'E_UNKNOWN' };
  }
}

function groupRowsFull(proxies) {
  // candidates 已是 { name, type, delay }；delay 来自 history 末条
  return nodes.groupRows(proxies).map((g) => {
    const d = nodes.groupDetail(proxies, g.name);
    return {
      name: g.name,
      type: g.type,
      now: g.now,
      switchable: g.switchable,
      candidates: d ? d.candidates : [],
    };
  });
}

async function statusPayload(ctx, session) {
  const st = proc.status(ctx);
  const px = safeProxyState(ctx);
  const out = {
    ok: true,
    running: !!st.running,
    pid: st.pid || null,
    proxy: px,
    mixedPort: ctx.cfg.ports.mixedPort,
    controller: ctx.cfg.ports.externalController,
    mode: ctx.cfg.mode,
    // 会话内存态：不落盘；页面用它回显「直连 DNS」开关
    dnsSystem: !!(session && session.dnsSystem),
    version: null,
    groups: [],
  };
  if (!st.running) return out;

  const v = await proc.controllerRequest(ctx, '/version', 1500);
  if (v && v.data && v.data.version) out.version = String(v.data.version);
  const c = await proc.controllerRequest(ctx, '/configs', 3000);
  if (c && c.data && c.data.mode) out.mode = String(c.data.mode);
  const px2 = await proc.controllerRequest(ctx, '/proxies', 5000);
  if (px2 && px2.data && px2.data.proxies) out.groups = groupRowsFull(px2.data.proxies);
  return out;
}

// 网页测速：复用 speed 模块导出的纯函数，不走 speed.run（那条路径会打 CLI 日志，
// 且全部失败就抛错；网页需要把失败明细也带回前端）。
async function speedPayload(ctx, body) {
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_SPEED_NO_KERNEL', '内核未运行，无法测速', '请先一键连接或启动内核');
  }
  const timeout = Math.min(30000, Math.max(200,
    parseInt(body && body.timeout, 10) || speed.DEFAULT_TIMEOUT));
  const list = await proc.controllerRequest(ctx, '/proxies', 8000);
  if (!list || list.status !== 200 || !list.data || !list.data.proxies) {
    fail('E_SPEED_CONTROLLER', '无法读取代理列表（外部控制器不可达或鉴权失败）',
      '请确认内核已启动；可执行 metactl status 排查');
  }
  const proxies = list.data.proxies;
  const groups = speed.collectGroups(proxies);
  if (!groups.length) {
    fail('E_SPEED_NO_NODES', '订阅里没有可测速的代理组',
      '请更新 profile.yaml 或执行 metactl sub 后重新连接');
  }
  // body.group：字符串或数组，只测指定组；缺省仍全量测速
  let only = null;
  if (body && body.group != null) {
    only = Array.isArray(body.group) ? body.group.map(String) : [String(body.group)];
    only = only.filter((x) => x.trim());
    if (!only.length) only = null;
  }
  const { chosen, universe } = speed.pickGroups(groups, only);
  const names = speed.leafNodes(proxies, universe);
  if (!names.length) {
    fail('E_SPEED_NO_NODES', '没有可测速的实际节点',
      '请检查订阅内容');
  }
  const groupUrls = speed.readGroupUrls(ctx.p.configYaml);
  const url = speed.resolveUrl({}, groupUrls, chosen.map((g) => g.name));
  const measured = await speed.measureAll(ctx, names, url, timeout);
  const ok = measured.filter((r) => r.state === 'measured')
    .map((r) => ({ name: r.name, delay: r.delay }))
    .sort((a, b) => a.delay - b.delay);
  const bad = measured.filter((r) => r.state !== 'measured');
  const timeoutCount = bad.filter((r) => r.state === 'timeout').length;
  const errorCount = bad.length - timeoutCount;
  const stats = {
    total: names.length,
    ok: ok.length,
    failed: bad.length,
    timeout: timeoutCount,
    error: errorCount,
    fastest: ok.length ? ok[0].delay : null,
    slowest: ok.length ? ok[ok.length - 1].delay : null,
    average: ok.length
      ? Math.round(ok.reduce((s, x) => s + x.delay, 0) / ok.length)
      : null,
  };
  return {
    ok: true,
    url,
    timeout,
    stats,
    results: ok.map((r, i) => ({ rank: i + 1, name: r.name, delay: r.delay })),
    failures: bad.map((r) => ({ name: r.name, state: r.state, detail: r.detail || null })),
  };
}

async function connectionsPayload(ctx) {
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_ROUTE_NO_KERNEL', '内核未运行，无法查看连接', '请先一键连接或启动内核');
  }
  const con = await proc.controllerRequest(ctx, '/connections', 8000);
  if (!con || con.status !== 200) {
    fail('E_ROUTE_CONTROLLER', '无法读取活跃连接（外部控制器不可达或鉴权失败）',
      '请执行 metactl status 排查');
  }
  const rows = route.connectionRows(
    con.data && con.data.connections, CONNECTIONS_CAP);
  return { ok: true, connections: rows };
}

async function closeConnections(ctx, body) {
  const st = proc.status(ctx);
  if (!st.running) {
    fail('E_ROUTE_NO_KERNEL', '内核未运行，无法关闭连接', '请先一键连接或启动内核');
  }
  const id = body && body.id != null && String(body.id).trim()
    ? String(body.id).trim() : '';
  const apiPath = id
    ? '/connections/' + encodeURIComponent(id)
    : '/connections';
  const d = await proc.controllerDelete(ctx, apiPath);
  const closed = !!(d && (d.status === 204 || d.status === 200));
  if (!closed) {
    fail('E_WEB_FAILED', id ? '关闭该连接失败' : '关闭全部连接失败',
      '请确认内核仍在运行后重试');
  }
  return { ok: true, closed: true, id: id || null, all: !id };
}

async function setMode(ctx, body) {
  // 逻辑在 mode.js；网页只负责审计留痕，避免与 CLI 两套实现漂移
  const r = await modeApi.set(ctx, body && body.mode);
  try { ctx.logger.audit(`页面操作: 分流模式 → ${r.mode}`); } catch (_) { /* ignore */ }
  return { ok: true, mode: r.mode };
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// stop 之后端口可能还占着（Windows 常见）；短暂重试，避免切回「DNS 默认」时起不来、内核停在半路。
async function startKernelWithRetry(ctx, attempts) {
  const n = attempts || 3;
  let last = null;
  for (let i = 0; i < n; i++) {
    try {
      await proc.start(ctx);
      return;
    } catch (e) {
      last = e;
      if (e && e.code === 'E_ALREADY_RUNNING') return;
      // 端口未释放 / 健康检查抖动：等一下再试
      if (i + 1 < n) await delay(250 * (i + 1));
    }
  }
  throw last;
}

// 直连 DNS 覆写只能靠换配置重启内核；系统代理保持不动（短暂中断可接受）
async function setDnsSystem(ctx, session, body) {
  if (!body || typeof body.enabled !== 'boolean') {
    fail('E_USAGE', '缺少 enabled 布尔字段', '请求体示例：{"enabled":true}');
  }
  const enabled = body.enabled;
  const prev = !!session.dnsSystem;
  if (prev === enabled) {
    return { ok: true, dnsSystem: enabled, restarted: false };
  }

  session.dnsSystem = enabled;
  syncDnsOpt(ctx, enabled);

  let restarted = false;
  if (proc.status(ctx).running) {
    // 告知 watchKernel：这段 stop→start 是预期内的；成功后再给一小段宽限，
    // 避免 finally 清旗后的空窗被判成「内核意外退出」。
    session.kernelRestarting = true;
    try {
      await proc.stop(ctx);
      await delay(200);
      try {
        await startKernelWithRetry(ctx, 3);
        restarted = true;
      } catch (e) {
        // 新设置起不来：滚回旧 DNS 设置并尽量把内核拉起来，别让会话空转
        session.dnsSystem = prev;
        syncDnsOpt(ctx, prev);
        try {
          if (!proc.status(ctx).running) {
            await delay(200);
            await startKernelWithRetry(ctx, 3);
          }
        } catch (_) { /* 恢复失败不掩盖原始错误 */ }
        throw e;
      }
    } finally {
      session.kernelRestartIgnoreUntil = Date.now() + 8000;
      session.kernelRestarting = false;
    }
  }

  try {
    ctx.logger.audit(`页面操作: 直连 DNS → ${enabled ? 'system' : '默认'}${restarted ? '（已重启内核）' : ''}`);
  } catch (_) { /* ignore */ }
  return { ok: true, dnsSystem: session.dnsSystem, restarted };
}

async function handleApi(ctx, pathname, req, body, session) {
  if (pathname === '/api/status' && req.method === 'GET') return statusPayload(ctx, session);

  if (pathname === '/api/groups' && req.method === 'GET') {
    const proxies = await nodes.loadProxies(ctx);
    return { ok: true, groups: groupRowsFull(proxies) };
  }

  if (pathname === '/api/select' && req.method === 'POST') {
    const group = body && body.group ? String(body.group) : '';
    const node = body && body.node ? String(body.node) : '';
    if (!group || !node) {
      fail('E_USAGE', '缺少策略组或节点名', '请求体需要 group 与 node 两个字段');
    }
    // 网页切换默认 flush，避免「切了浏览器还走旧节点」的错觉
    const flush = !(body && body.flush === false);
    const r = await nodes.switchNode(ctx, group, node, { flush });
    // 页面操作留痕：CLI select 有自己的输出，页面切换此前毫无痕迹，排查「走错节点」全靠这条
    try { ctx.logger.audit(`页面操作: 切换节点 ${group} → ${node}`); } catch (_) { /* ignore */ }
    return { ok: true, selected: r };
  }

  // 网页会话已拥有内核：页面只开关系统代理，不提供启停内核 / 一键连接
  if (pathname === '/api/proxy/on' && req.method === 'POST') {
    if (!proc.status(ctx).running) {
      fail('E_KERNEL_NOT_RUNNING', '内核未运行，不能开启系统代理',
        '请重启 metactl web 会话，或先执行 metactl start');
    }
    const r = proxy.on(ctx, { silent: true });
    try { ctx.logger.audit(`页面操作: 开启系统代理 -> ${r.server}`); } catch (_) { /* ignore */ }
    return { ok: true, enabled: true, server: r.server, refreshed: r.refreshed };
  }

  if (pathname === '/api/proxy/off' && req.method === 'POST') {
    const r = proxy.off(ctx, false);
    try { ctx.logger.audit('页面操作: 关闭系统代理'); } catch (_) { /* ignore */ }
    return {
      ok: true,
      enabled: false,
      restored: !!r.restored,
      disabled: !!r.disabled,
    };
  }

  if (pathname === '/api/speed' && req.method === 'POST') {
    return speedPayload(ctx, body);
  }

  if (pathname === '/api/connections' && req.method === 'GET') {
    return connectionsPayload(ctx);
  }

  if (pathname === '/api/connections/close' && req.method === 'POST') {
    return closeConnections(ctx, body);
  }

  if (pathname === '/api/mode' && req.method === 'POST') {
    return setMode(ctx, body);
  }

  if (pathname === '/api/dns-system' && req.method === 'POST') {
    return setDnsSystem(ctx, session, body);
  }

  fail('E_USAGE', `未知接口: ${req.method} ${pathname}`, '可用接口见 README');
}

function makeHandler(ctx, token, session) {
  const state = session || { dnsSystem: false };
  return async (req, res) => {
    let url;
    try { url = new URL(req.url, 'http://' + HOST); }
    catch (_) { res.writeHead(400); res.end('bad request'); return; }
    const pathname = url.pathname;

    if (pathname === '/' || pathname === '/index.html') {
      const headers = {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      };
      // 地址里带了正确的令牌就顺手存进 Cookie，之后刷新或直接访问根路径都还能用
      const q = url.searchParams.get('token');
      if (q && q === token) {
        headers['Set-Cookie'] = COOKIE_NAME + '=' + encodeURIComponent(token)
          + '; Path=/; SameSite=Strict; Max-Age=86400';
      }
      res.writeHead(200, headers);
      res.end(PAGE);
      return;
    }

    if (pathname.indexOf('/api/') !== 0) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }

    const given = req.headers['x-metactl-token'] || url.searchParams.get('token') || cookieToken(req);
    if (!given || given !== token) {
      json(res, 403, {
        ok: false,
        error: { code: 'E_WEB_FORBIDDEN', message: '令牌无效', hint: '请用 metactl web 输出的地址打开本页面' },
      });
      return;
    }

    let body = {};
    if (req.method === 'POST') {
      const b = await readBody(req);
      if (b === null) {
        json(res, 400, { ok: false, error: { code: 'E_USAGE', message: '请求体不是合法 JSON' } });
        return;
      }
      body = b;
    }

    try {
      const out = await handleApi(ctx, pathname, req, body, state);
      json(res, 200, out);
    } catch (e) {
      json(res, 200, {
        ok: false,
        error: {
          code: (e && e.code) || 'E_UNKNOWN',
          message: ctx.logger.maskText((e && e.message) || String(e)),
          hint: ctx.logger.maskText((e && e.hint) || ''),
        },
      });
    }
  };
}

// 启动服务。返回 { server, token, port, url }。
async function startServer(ctx, options) {
  const o = options || {};
  const port = clampPort(o.port, ctx.cfg.webPort || 17893);

  // 先自己 listen 一下，端口被占用时给可读诊断，而不是抛一个裸的 EADDRINUSE
  const probe = await proc.probePort(port);
  if (!probe.ok && probe.code === 'EADDRINUSE') {
    fail('E_WEB_PORT_IN_USE', `网页端口 ${port} 已被占用`,
      '请用 metactl web --port <其他端口> 换一个端口');
  }

  const token = crypto.randomBytes(16).toString('hex');
  // 会话级开关：跟 web 进程同生共死，不写 config.json
  const session = {
    dnsSystem: !!(o.dnsSystem != null ? o.dnsSystem : (ctx.opts && ctx.opts.dnsSystem)),
  };
  syncDnsOpt(ctx, session.dnsSystem);
  const server = http.createServer(makeHandler(ctx, token, session));

  // Node 16 没有 server.closeAllConnections()（18.2+ 才有），srv.close() 只关
  // 监听 socket，浏览器轮询的 keep-alive 连接会 ref 住事件循环——会话收尾
  // 全部完成后进程仍然退不出去，表现成「Ctrl+C 关不掉」。这里自己跟踪连接，
  // teardown 用 destroyConnections() 掐断，Node 16/18 都管用。
  const sockets = new Set();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  function destroyConnections() {
    for (const s of sockets) {
      try { s.destroy(); } catch (_) { /* 尽量掐 */ }
    }
    sockets.clear();
  }

  await new Promise((resolve, reject) => {
    const onError = (e) => {
      // fail() 是抛异常的，事件回调里抛会变成未捕获异常，必须转成 reject
      try {
        if (e && e.code === 'EADDRINUSE') {
          fail('E_WEB_PORT_IN_USE', `网页端口 ${port} 已被占用`,
            '请用 metactl web --port <其他端口> 换一个端口');
        }
        reject(e);
      } catch (err) {
        reject(err);
      }
    };
    server.once('error', onError);
    server.listen(port, HOST, () => {
      server.removeListener('error', onError);
      resolve();
    });
  });

  return {
    server,
    token,
    port,
    host: HOST,
    url: 'http://' + HOST + ':' + port + '/?token=' + token,
    destroyConnections,
    session,
  };
}

// 用系统默认浏览器打开地址。失败也不影响服务本身。
function openBrowser(url) {
  try {
    const child = spawn(resolveExe('cmd.exe'), ['/c', 'start', '', url], {
      detached: true, windowsHide: true, stdio: 'ignore',
    });
    child.on('error', () => { /* 打不开就算了，地址已打印 */ });
    child.unref();
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  HOST, startServer, openBrowser, makeHandler, statusPayload, groupRowsFull,
  safeProxyState, clampPort, json, readBody, setDnsSystem,
};
