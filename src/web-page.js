'use strict';

// 网页操作端的页面。单独放一个文件，避免服务端逻辑里塞一大坨 HTML。
// 纯内联：不引外部字体 / CDN，断网也能用。
// 注意不要出现盘符路径、其它客户端名、写死的端口与版本号字面量（禁词扫描会拦）。

const PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>metactl</title>
<style>
:root{
  --bg0:#f4f7fb; --bg1:#e8eef7; --panel:rgba(255,255,255,.78); --panel-solid:#fff;
  --line:#d5deeb; --fg:#1a2332; --dim:#5b6b82; --muted:#8796ab;
  --accent:#1f6feb; --accent-soft:#dbe8ff; --ok:#1a7f37; --ok-soft:#dcfce7;
  --warn:#9a6700; --bad:#cf222e; --bad-soft:#ffebe9;
  --shadow:0 10px 30px rgba(26,35,50,.08); --radius:14px;
  --font:"Segoe UI Variable","Segoe UI",Bahnschrift,"Microsoft YaHei UI","Microsoft YaHei",sans-serif;
  --mono:ui-monospace,Consolas,"Segoe UI Mono",monospace;
  --grid:rgba(31,111,235,.06);
}
@media (prefers-color-scheme: dark){
  :root{
    --bg0:#0e141d; --bg1:#162033; --panel:rgba(22,30,44,.82); --panel-solid:#151d2b;
    --line:#2a364a; --fg:#e8eef7; --dim:#9aa8bd; --muted:#7a879c;
    --accent:#4f8cff; --accent-soft:#1a2c4d; --ok:#3fb950; --ok-soft:#16321f;
    --warn:#d29922; --bad:#f85149; --bad-soft:#3a1d1d;
    --shadow:0 12px 36px rgba(0,0,0,.35); --grid:rgba(79,140,255,.07);
  }
}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{
  color:var(--fg); font:14px/1.5 var(--font);
  background:
    radial-gradient(900px 420px at 8% -10%, var(--accent-soft), transparent 60%),
    radial-gradient(700px 380px at 100% 0%, rgba(26,127,55,.08), transparent 55%),
    linear-gradient(180deg, var(--bg1), var(--bg0) 42%, var(--bg0));
}
body::before{
  content:""; position:fixed; inset:0; pointer-events:none; z-index:0;
  background-image:
    linear-gradient(var(--grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--grid) 1px, transparent 1px);
  background-size:28px 28px; mask-image:linear-gradient(#000, transparent 88%);
}
header,main,#toast{position:relative;z-index:1}
header{
  display:flex; align-items:center; gap:14px; flex-wrap:wrap;
  padding:18px 22px; border-bottom:1px solid var(--line);
  background:color-mix(in srgb, var(--panel-solid) 82%, transparent);
  backdrop-filter:blur(10px);
}
.brand{display:flex; flex-direction:column; gap:2px; min-width:0}
.brand h1{
  margin:0; font-size:28px; line-height:1.1; letter-spacing:-.03em; font-weight:700;
}
.brand .sub{color:var(--dim); font-size:12px}
.pill{
  margin-left:auto; font-size:12px; padding:6px 12px; border-radius:999px;
  background:var(--panel-solid); color:var(--dim); border:1px solid var(--line);
  transition:color .2s, border-color .2s, background .2s;
}
.pill.on{color:var(--ok); border-color:color-mix(in srgb, var(--ok) 35%, var(--line)); background:var(--ok-soft)}
.pill.off{color:var(--bad); border-color:color-mix(in srgb, var(--bad) 35%, var(--line)); background:var(--bad-soft)}
main{max-width:980px; margin:0 auto; padding:22px 18px 48px}
.banner{
  display:none; background:var(--bad-soft); border:1px solid color-mix(in srgb, var(--bad) 35%, var(--line));
  color:var(--bad); border-radius:var(--radius); padding:12px 16px; margin-bottom:16px; font-size:13px;
}
.banner code{font-family:var(--mono); background:rgba(0,0,0,.06); padding:1px 5px; border-radius:4px}
.hero{
  display:flex; flex-wrap:wrap; gap:12px; align-items:center;
  margin-bottom:18px;
}
.hero .lead{flex:1 1 220px; min-width:0}
.hero h2{margin:0 0 4px; font-size:18px; letter-spacing:-.02em}
.hero p{margin:0; color:var(--dim); font-size:13px}
.stats{
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:16px;
}
.stat .k{font-size:11px; color:var(--muted); letter-spacing:.04em}
.stat .v{margin-top:6px; font-size:15px; font-weight:600; word-break:break-all}
.stat .v.good{color:var(--ok)} .stat .v.bad{color:var(--bad)}
.toolbar{display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin:4px 0 18px}
.seg{
  display:inline-flex; padding:3px; border-radius:999px; border:1px solid var(--line);
  background:var(--panel-solid); gap:2px;
}
.seg button{
  border:0; background:transparent; color:var(--dim); border-radius:999px;
  padding:6px 12px; font:inherit; cursor:pointer;
}
.seg button[aria-pressed="true"]{
  background:var(--accent); color:#fff; font-weight:600;
}
button{
  font:inherit; padding:9px 16px; border-radius:10px; border:1px solid var(--line);
  background:var(--panel-solid); color:var(--fg); cursor:pointer;
  transition:transform .12s ease, filter .12s ease, opacity .12s ease;
}
button:hover{filter:brightness(1.03)}
button:active{transform:translateY(1px)}
button.primary{background:var(--accent); border-color:var(--accent); color:#fff; font-weight:650}
button.primary:hover{filter:brightness(1.06)}
button.ghost{background:transparent}
button.busy{position:relative; color:transparent !important}
button.busy::after{
  content:""; position:absolute; left:50%; top:50%; width:14px; height:14px;
  margin:-7px 0 0 -7px; border:2px solid currentColor; border-right-color:transparent;
  border-radius:50%; animation:spin .7s linear infinite; color:var(--accent);
}
button.primary.busy::after{color:#fff}
button:disabled{opacity:.5; cursor:not-allowed; transform:none}
button:focus-visible,select:focus-visible,.seg button:focus-visible{
  outline:2px solid var(--accent); outline-offset:2px;
}
@keyframes spin{to{transform:rotate(360deg)}}
.section-title{
  display:flex; align-items:baseline; gap:10px; flex-wrap:wrap;
  margin:8px 0 10px; font-size:13px; color:var(--dim); font-weight:600;
}
.section-title .meta{margin-left:auto; font-weight:500; color:var(--muted); font-size:12px}
.groups,.conns{display:grid; gap:10px}
.g,.c{
  background:var(--panel); border:1px solid var(--line); border-radius:var(--radius);
  padding:14px 16px; box-shadow:var(--shadow); backdrop-filter:blur(8px);
}
.g .head,.c .head{display:flex; align-items:baseline; gap:10px; flex-wrap:wrap}
.g .name,.c .host{font-weight:650}
.g .type,.c .tag{
  font-size:11px; color:var(--dim); border:1px solid var(--line);
  border-radius:999px; padding:1px 8px;
}
.g .now,.c .meta{font-size:12px; color:var(--dim); margin-left:auto}
.g .now b{color:var(--accent); font-weight:650}
.g .row,.c .row{display:flex; gap:10px; margin-top:12px; align-items:center}
select{
  flex:1; font:inherit; padding:8px 10px; border-radius:10px; min-width:0;
  border:1px solid var(--line); background:var(--panel-solid); color:var(--fg);
}
.delay{
  font-family:var(--mono); font-size:11px; min-width:3.6em; text-align:right; color:var(--muted);
}
.delay.ok{color:var(--ok)} .delay.mid{color:var(--warn)} .delay.bad{color:var(--bad)}
.tip{font-size:12px; color:var(--dim); margin:8px 0 0}
.empty{color:var(--muted); font-size:13px; padding:8px 2px}
.c .chains{font-size:12px; color:var(--dim); margin-top:8px; word-break:break-all}
.c .bytes{font-family:var(--mono); font-size:11px; color:var(--muted)}
#toast{
  position:fixed; left:50%; bottom:24px; transform:translateX(-50%) translateY(8px);
  background:var(--panel-solid); border:1px solid var(--line); border-radius:10px;
  padding:10px 18px; opacity:0; pointer-events:none; max-width:90vw;
  box-shadow:var(--shadow); transition:opacity .2s ease, transform .2s ease;
}
#toast.show{opacity:1; transform:translateX(-50%) translateY(0)}
#toast.err{border-color:color-mix(in srgb, var(--bad) 40%, var(--line)); color:var(--bad)}
#toast.ok{border-color:color-mix(in srgb, var(--ok) 40%, var(--line)); color:var(--ok)}
@media (max-width:720px){
  .stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .brand h1{font-size:24px}
  header{padding:14px 16px}
  .pill{margin-left:0}
}
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1>metactl</h1>
    <div class="sub">本机网页控制台</div>
  </div>
  <span id="pill" class="pill">读取中…</span>
</header>
<main>
  <div class="banner" id="banner">
    缺少访问令牌，所有操作都无法执行。请用 <code>metactl web</code> 输出的完整地址
    （末尾带 <code>?token=…</code>）打开本页；本页会记住令牌，刷新后仍可使用。
  </div>

  <section class="hero">
    <div class="lead">
      <h2>连接与分流</h2>
      <p>先连上内核与系统代理，再按需切换节点或分流模式。</p>
    </div>
    <div class="seg" id="mode-seg" role="group" aria-label="分流模式">
      <button type="button" data-mode="rule" aria-pressed="false">规则</button>
      <button type="button" data-mode="global" aria-pressed="false">全局</button>
      <button type="button" data-mode="direct" aria-pressed="false">直连</button>
    </div>
  </section>

  <section class="stats" aria-label="状态">
    <div class="stat"><div class="k">内核</div><div class="v" id="v-kernel">-</div></div>
    <div class="stat"><div class="k">系统代理</div><div class="v" id="v-proxy">-</div></div>
    <div class="stat"><div class="k">分流模式</div><div class="v" id="v-mode">-</div></div>
    <div class="stat"><div class="k">代理端口</div><div class="v" id="v-port">-</div></div>
  </section>

  <section class="toolbar">
    <button id="b-connect" class="primary">一键连接</button>
    <button id="b-disconnect">一键断开</button>
    <button id="b-start" class="ghost">启动内核</button>
    <button id="b-stop" class="ghost">停止内核</button>
    <button id="b-speed">测速</button>
    <button id="b-refresh" class="ghost">刷新</button>
  </section>

  <div class="section-title">策略组 <span class="meta" id="speed-meta"></span></div>
  <section class="groups" id="groups"></section>

  <div class="section-title">活跃连接 <span class="meta" id="conn-meta"></span>
    <button id="b-flush" class="ghost" style="margin-left:8px;padding:4px 10px;font-size:12px">关闭全部</button>
  </div>
  <section class="conns" id="conns"></section>
</main>
<div id="toast" role="status" aria-live="polite"></div>
<script>
(function(){
  var TOKEN = '';
  var delayMap = Object.create(null);
  var pollTimer = null;
  var busy = Object.create(null);

  function readCookie(name){
    try{
      var parts = String(document.cookie || '').split(';');
      for (var i = 0; i < parts.length; i++){
        var p = parts[i];
        var idx = p.indexOf('=');
        if (idx < 0) continue;
        if (p.slice(0, idx).trim() !== name) continue;
        return decodeURIComponent(p.slice(idx + 1).trim());
      }
    }catch(e){}
    return '';
  }

  try{
    var q = new URLSearchParams(location.search).get('token');
    TOKEN = q || sessionStorage.getItem('metactl_token') || readCookie('metactl_token') || '';
    if (TOKEN) sessionStorage.setItem('metactl_token', TOKEN);
  }catch(e){ TOKEN = ''; }

  function needToken(){
    if (TOKEN) return true;
    document.getElementById('banner').style.display = 'block';
    var pill = document.getElementById('pill');
    pill.textContent = '缺少令牌';
    pill.className = 'pill off';
    var bs = document.querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].disabled = true;
    return false;
  }

  function api(path, body){
    var opt = { headers: { 'x-metactl-token': TOKEN } };
    if (body !== undefined){
      opt.method = 'POST';
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(path, opt).then(function(r){
      var ct = r.headers.get('content-type') || '';
      if (ct.indexOf('application/json') >= 0) return r.json();
      return r.text().then(function(t){ throw new Error(t || ('HTTP ' + r.status)); });
    });
  }

  var toastTimer = null;
  function toast(msg, kind){
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'show' + (kind ? ' ' + kind : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ el.className = ''; }, 3200);
  }

  function el(tag, cls, text){
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  function setText(id, text, cls){
    var e = document.getElementById(id);
    e.textContent = text;
    e.className = cls ? 'v ' + cls : 'v';
  }

  function setBusy(btn, on){
    if (!btn) return;
    if (on){
      btn.disabled = true;
      btn.classList.add('busy');
    } else {
      btn.disabled = false;
      btn.classList.remove('busy');
    }
  }

  function formatBytes(n){
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  function delayLabel(name){
    var d = delayMap[name];
    if (!d) return { text: '-', cls: 'delay' };
    if (d.state === 'timeout') return { text: '超时', cls: 'delay bad' };
    if (d.state === 'error') return { text: '错误', cls: 'delay bad' };
    if (typeof d.delay === 'number'){
      var cls = d.delay < 200 ? 'delay ok' : (d.delay < 800 ? 'delay mid' : 'delay bad');
      return { text: d.delay + ' ms', cls: cls };
    }
    return { text: '-', cls: 'delay' };
  }

  function setModeUI(mode){
    var buttons = document.querySelectorAll('#mode-seg [data-mode]');
    for (var i = 0; i < buttons.length; i++){
      var m = buttons[i].getAttribute('data-mode');
      buttons[i].setAttribute('aria-pressed', m === mode ? 'true' : 'false');
    }
  }

  function renderGroups(groups){
    var box = document.getElementById('groups');
    box.textContent = '';
    if (!groups || !groups.length){
      box.appendChild(el('div', 'empty', '内核未运行，启动后这里会列出可切换的策略组。'));
      return;
    }
    groups.forEach(function(g){
      var card = el('div', 'g');
      var head = el('div', 'head');
      head.appendChild(el('span', 'name', g.name));
      head.appendChild(el('span', 'type', g.type));
      var now = el('span', 'now');
      now.appendChild(document.createTextNode('当前 '));
      now.appendChild(el('b', null, g.now || '(未选中)'));
      var nowDelay = delayLabel(g.now);
      if (g.now && nowDelay.text !== '-'){
        now.appendChild(document.createTextNode(' · '));
        var nd = el('span', nowDelay.cls, nowDelay.text);
        now.appendChild(nd);
      }
      head.appendChild(now);
      card.appendChild(head);

      if (!g.switchable){
        card.appendChild(el('div', 'tip', '该组由内核自动挑选（延迟测速 / 故障转移），不能手动切换。'));
      } else {
        var row = el('div', 'row');
        var sel = document.createElement('select');
        sel.setAttribute('aria-label', g.name + ' 节点');
        (g.candidates || []).forEach(function(n){
          var o = document.createElement('option');
          o.value = n;
          var dl = delayLabel(n);
          o.textContent = dl.text === '-' ? n : (n + '  (' + dl.text + ')');
          if (n === g.now) o.selected = true;
          sel.appendChild(o);
        });
        var btn = el('button', null, '切换');
        btn.onclick = function(){
          if (busy.select) return;
          busy.select = true;
          setBusy(btn, true);
          api('/api/select', { group: g.name, node: sel.value }).then(function(r){
            busy.select = false;
            setBusy(btn, false);
            if (r && r.ok){ toast(g.name + ' → ' + sel.value, 'ok'); refresh(); }
            else toast(errText(r, '切换失败'), 'err');
          }).catch(function(e){
            busy.select = false;
            setBusy(btn, false);
            toast(String(e), 'err');
          });
        };
        row.appendChild(sel);
        row.appendChild(btn);
        card.appendChild(row);
      }
      box.appendChild(card);
    });
  }

  function renderConnections(payload){
    var box = document.getElementById('conns');
    var meta = document.getElementById('conn-meta');
    box.textContent = '';
    if (!payload || !payload.ok){
      meta.textContent = '';
      box.appendChild(el('div', 'empty', '内核未运行或暂时读不到连接。'));
      return;
    }
    var rows = (payload.connections && payload.connections.shown) || [];
    var total = (payload.connections && payload.connections.total) || 0;
    meta.textContent = total + ' 条' + (rows.length < total ? '（显示前 ' + rows.length + '）' : '');
    if (!rows.length){
      box.appendChild(el('div', 'empty', '当前没有活跃连接。'));
      return;
    }
    rows.forEach(function(c){
      var card = el('div', 'c');
      var head = el('div', 'head');
      var host = (c.host || '?') + (c.port ? (':' + c.port) : '');
      head.appendChild(el('span', 'host', host));
      if (c.network) head.appendChild(el('span', 'tag', c.network));
      if (c.rule) head.appendChild(el('span', 'tag', c.rule + (c.rulePayload ? '/' + c.rulePayload : '')));
      var metaEl = el('span', 'meta bytes',
        '↑ ' + formatBytes(c.upload) + '  ↓ ' + formatBytes(c.download));
      head.appendChild(metaEl);
      card.appendChild(head);
      var chains = (c.chains && c.chains.length) ? c.chains.join(' → ') : '(无链路)';
      card.appendChild(el('div', 'chains', chains));
      if (c.id){
        var row = el('div', 'row');
        var btn = el('button', 'ghost', '关闭');
        btn.style.padding = '4px 10px';
        btn.style.fontSize = '12px';
        btn.onclick = function(){ closeConn(c.id, btn); };
        row.appendChild(btn);
        card.appendChild(row);
      }
      box.appendChild(card);
    });
  }

  function errText(r, fallback){
    if (!r || !r.error) return fallback;
    var m = r.error.message || fallback;
    if (r.error.hint) m += '（' + r.error.hint + '）';
    return m;
  }

  function refreshStatus(){
    return api('/api/status').then(function(s){
      if (!s || !s.ok){ toast(errText(s, '读取状态失败'), 'err'); return s; }
      var pill = document.getElementById('pill');
      var on = s.running && s.proxy && s.proxy.enabled;
      pill.textContent = on ? '已连接' : (s.running ? '内核运行中' : '未连接');
      pill.className = 'pill ' + (on ? 'on' : 'off');

      setText('v-kernel',
        s.running
          ? ('运行中 (PID ' + s.pid + ')' + (s.version ? ' · ' + s.version : ''))
          : '未运行',
        s.running ? 'good' : 'bad');

      if (s.proxy && s.proxy.error){
        setText('v-proxy', '未知（' + s.proxy.error + '）', 'bad');
      } else {
        setText('v-proxy',
          s.proxy && s.proxy.enabled ? ('已开启 → ' + s.proxy.server) : '未开启',
          s.proxy && s.proxy.enabled ? 'good' : '');
      }
      setText('v-mode', s.mode || '-');
      setText('v-port', s.mixedPort || '-');
      setModeUI(String(s.mode || '').toLowerCase());

      var box = document.getElementById('groups');
      var ae = document.activeElement;
      var selecting = ae && ae.tagName === 'SELECT' && box && box.contains(ae);
      if (!selecting) renderGroups(s.groups);
      return s;
    });
  }

  function refreshConnections(running){
    if (!running){
      renderConnections(null);
      return Promise.resolve();
    }
    return api('/api/connections').then(function(r){
      renderConnections(r && r.ok ? r : null);
    }).catch(function(){
      renderConnections(null);
    });
  }

  function refresh(){
    if (!needToken()) return Promise.resolve();
    if (document.hidden) return Promise.resolve();
    return refreshStatus().then(function(s){
      return refreshConnections(s && s.ok && s.running);
    }).catch(function(e){ toast(String(e), 'err'); });
  }

  function action(path, body, label, btn){
    if (!needToken()) return Promise.resolve();
    if (busy[path]) return Promise.resolve();
    busy[path] = true;
    setBusy(btn, true);
    return api(path, body).then(function(r){
      busy[path] = false;
      setBusy(btn, false);
      if (r && r.ok) toast(label + '成功', 'ok');
      else toast(errText(r, label + '失败'), 'err');
      return refresh();
    }).catch(function(e){
      busy[path] = false;
      setBusy(btn, false);
      toast(String(e), 'err');
    });
  }

  function runSpeed(){
    if (!needToken()) return;
    var btn = document.getElementById('b-speed');
    if (busy.speed) return;
    busy.speed = true;
    setBusy(btn, true);
    document.getElementById('speed-meta').textContent = '测速中…';
    api('/api/speed', {}).then(function(r){
      busy.speed = false;
      setBusy(btn, false);
      if (!r || !r.ok){
        document.getElementById('speed-meta').textContent = '';
        toast(errText(r, '测速失败'), 'err');
        return;
      }
      delayMap = Object.create(null);
      (r.results || []).forEach(function(x){
        delayMap[x.name] = { state: 'measured', delay: x.delay };
      });
      (r.failures || []).forEach(function(x){
        delayMap[x.name] = { state: x.state || 'error', delay: null };
      });
      var st = r.stats || {};
      document.getElementById('speed-meta').textContent =
        (st.ok || 0) + '/' + (st.total || 0) + ' 可用'
        + (st.fastest != null ? (' · 最快 ' + st.fastest + ' ms') : '')
        + (st.average != null ? (' · 平均 ' + st.average + ' ms') : '');
      toast('测速完成', 'ok');
      refresh();
    }).catch(function(e){
      busy.speed = false;
      setBusy(btn, false);
      document.getElementById('speed-meta').textContent = '';
      toast(String(e), 'err');
    });
  }

  function closeConn(id, btn){
    if (!needToken() || busy.close) return;
    busy.close = true;
    setBusy(btn, true);
    api('/api/connections/close', id ? { id: id } : {}).then(function(r){
      busy.close = false;
      setBusy(btn, false);
      if (r && r.ok) toast(id ? '已关闭连接' : '已关闭全部连接', 'ok');
      else toast(errText(r, '关闭失败'), 'err');
      refresh();
    }).catch(function(e){
      busy.close = false;
      setBusy(btn, false);
      toast(String(e), 'err');
    });
  }

  function setModeBusy(on){
    var buttons = document.querySelectorAll('#mode-seg [data-mode]');
    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = !!on;
  }

  function changeMode(mode){
    if (!needToken() || busy.mode) return;
    busy.mode = true;
    setModeBusy(true);
    api('/api/mode', { mode: mode }).then(function(r){
      busy.mode = false;
      setModeBusy(false);
      if (r && r.ok){ toast('已切换为 ' + mode, 'ok'); setModeUI(mode); }
      else toast(errText(r, '切换模式失败'), 'err');
      refresh();
    }).catch(function(e){
      busy.mode = false;
      setModeBusy(false);
      toast(String(e), 'err');
    });
  }

  document.getElementById('b-connect').onclick = function(){
    action('/api/connect', {}, '连接', this);
  };
  document.getElementById('b-disconnect').onclick = function(){
    action('/api/disconnect', {}, '断开', this);
  };
  document.getElementById('b-start').onclick = function(){
    action('/api/start', {}, '启动内核', this);
  };
  document.getElementById('b-stop').onclick = function(){
    action('/api/stop', {}, '停止内核', this);
  };
  document.getElementById('b-refresh').onclick = function(){ refresh(); };
  document.getElementById('b-speed').onclick = function(){ runSpeed(); };
  document.getElementById('b-flush').onclick = function(){ closeConn(null, this); };

  var modeBtns = document.querySelectorAll('#mode-seg [data-mode]');
  for (var i = 0; i < modeBtns.length; i++){
    modeBtns[i].onclick = function(){
      changeMode(this.getAttribute('data-mode'));
    };
  }

  function startPoll(){
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(function(){
      if (!document.hidden) refresh();
    }, 3000);
  }

  document.addEventListener('visibilitychange', function(){
    if (!document.hidden) refresh();
  });

  if (needToken()){
    refresh();
    startPoll();
  }
})();
</script>
</body>
</html>
`;

module.exports = { PAGE };
