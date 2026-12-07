'use strict';

// 给不读 Windows 系统代理的进程（Node / curl / git 等）生成可注入的代理环境变量。
// 智能体编排走 HTTP_PROXY / HTTPS_PROXY；系统代理仍由 proxy.on 负责。

function build(cfg) {
  const mixedPort = cfg && cfg.ports ? cfg.ports.mixedPort : null;
  const url = mixedPort != null ? ('http://127.0.0.1:' + mixedPort) : null;
  return {
    mixedPort: mixedPort == null ? null : mixedPort,
    httpProxy: url,
    httpsProxy: url,
    allProxy: url,
    // 本机回环不走代理，避免控制器 / 网页令牌请求绕出去
    noProxy: 'localhost,127.0.0.1,::1',
  };
}

// shell: powershell | cmd。PowerShell 是本工具安装脚本的默认环境。
function formatShell(env, shell) {
  const sh = String(shell || 'powershell').toLowerCase();
  if (sh === 'cmd') {
    return [
      'set HTTP_PROXY=' + env.httpProxy,
      'set HTTPS_PROXY=' + env.httpsProxy,
      'set ALL_PROXY=' + env.allProxy,
      'set NO_PROXY=' + env.noProxy,
      'set http_proxy=' + env.httpProxy,
      'set https_proxy=' + env.httpsProxy,
      'set all_proxy=' + env.allProxy,
      'set no_proxy=' + env.noProxy,
    ].join('\r\n') + '\r\n';
  }
  return [
    "$env:HTTP_PROXY='" + env.httpProxy + "'",
    "$env:HTTPS_PROXY='" + env.httpsProxy + "'",
    "$env:ALL_PROXY='" + env.allProxy + "'",
    "$env:NO_PROXY='" + env.noProxy + "'",
    "$env:http_proxy='" + env.httpProxy + "'",
    "$env:https_proxy='" + env.httpsProxy + "'",
    "$env:all_proxy='" + env.allProxy + "'",
    "$env:no_proxy='" + env.noProxy + "'",
  ].join('\n') + '\n';
}

module.exports = { build, formatShell };
