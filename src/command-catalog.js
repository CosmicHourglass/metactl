'use strict';

// 命令短说明的唯一来源：cli 装配、metactl help、文档摘要都读这里，避免三处漂移。

const COMMANDS = [
  { name: 'sub', summary: '拉取/更新 URL 订阅并生成配置（本地 profile 直接 start/connect 即可）', usage: 'metactl sub [--sub <地址>]' },
  { name: 'connect', summary: '常驻会话：启动内核并开启系统代理，Ctrl+C 自动断开', usage: 'metactl connect' },
  { name: 'disconnect', summary: '一键断开：关闭系统代理并停止内核（硬杀残留用）', usage: 'metactl disconnect [--force]' },
  { name: 'env', summary: '输出代理环境变量（HTTP_PROXY 等），供不读系统代理的进程注入', usage: 'metactl env [--shell powershell|cmd]' },
  { name: 'start', summary: '启动内核（持久；不自动开启系统代理）', usage: 'metactl start' },
  { name: 'stop', summary: '停止内核（不自动关闭系统代理）', usage: 'metactl stop' },
  { name: 'restart', summary: '重启内核（系统代理设置保持不变）', usage: 'metactl restart' },
  { name: 'status', summary: '查看内核、进程、控制器与系统代理状态', usage: 'metactl status' },
  { name: 'proxy', summary: 'on=前台代理会话；off/fix=关代理或救网', usage: 'metactl proxy <on|off|fix> [--force]' },
  { name: 'fix', summary: '断网自救：清除关机残留的 metactl 系统代理，一键恢复上网', usage: 'metactl fix [--force]' },
  { name: 'select', summary: '切换线路：交互编号选组/节点，或模糊匹配组名与节点名', usage: 'metactl select [组] [节点] [--flush] [--test]' },
  { name: 'mode', summary: '切换分流模式：规则 / 全局 / 直连（只影响当前内核，不落盘）', usage: 'metactl mode [rule|global|direct]' },
  { name: 'speed', summary: '节点延迟测速：全量节点按延迟排行（需内核正在运行）', usage: 'metactl speed [--group <名>] [--url <地址>] [--timeout <ms>] [--limit <n>]' },
  { name: 'route', summary: '查看当前代理路线：系统代理、分流模式、策略组选中与连接命中的规则', usage: 'metactl route' },
  { name: 'web', summary: '常驻会话：拉起内核与本地网页端（页面只开关代理）', usage: 'metactl web [--port <端口>] [--no-open]' },
  { name: 'kernel', summary: '查看 / 补装 / 升级 mihomo 官方内核', usage: 'metactl kernel [status|install|update]' },
  { name: 'test', summary: '自检运行态（内核/配置/端口/控制器）', usage: 'metactl test' },
  { name: 'version', summary: '显示工具、Node 与运行态目录信息', usage: 'metactl version' },
  { name: 'skill', summary: '交互安装极简 metactl skill（先选全局/项目，再选智能体；remove 可移除）', usage: 'metactl skill | metactl skill remove' },
  { name: 'help', summary: '完整命令速查（短说明；--json 供脚本/智能体发现）', usage: 'metactl help' },
  { name: 'uninstall', summary: '卸载 metactl：恢复系统代理、删内核、移除 PATH 并删除程序目录', usage: 'metactl uninstall [--purge]' },
];

function descriptions() {
  const out = {};
  for (const c of COMMANDS) out[c.name] = c.summary;
  return out;
}

function list() {
  return COMMANDS.slice();
}

module.exports = { COMMANDS, descriptions, list };
