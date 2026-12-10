# Changelog

## Unreleased

### Added
- `metactl env`：输出 `HTTP_PROXY` / `HTTPS_PROXY` 等，供不读系统代理的进程注入（`--json`、`--shell powershell|cmd`）
- `connect` / `status` 的 JSON 增加 `mixedPort` 与 `proxyEnv`
- `select --flush`：切换节点后关闭已有连接
- 测试支持按关键字过滤：`node test/run.js env`
- 网页端：节点测速、活跃连接查看/关闭、运行时分流模式切换；明暗主题与布局重做
- 极简 `skills/metactl/SKILL.md`（只教开/关代理）与 `metactl skill`（先选全局/当前项目，再选 Cursor/Claude/Codex/WorkBuddy；`skill remove` 移除；脚本可用 `--scope` / `--to`）
- `metactl help`：完整命令速查（与 CLI 描述同源；`--json`）

### Fixed
- `restart` 启动失败时恢复悬空系统代理
- `stop` 超时仍存活时不再清 PID、不再谎报成功
- 一行安装：运行态已有内核不覆盖；脚本卸载前先 `metactl fix`
- 网页轮询不再在操作下拉框时拆掉策略组 DOM（修复聚焦下拉时 `box` 未定义）
- 网页：标签页隐藏时暂停轮询；操作防连点；Cookie 令牌可被页面脚本读回
- UA 跟随 `package.json` 版本；过期文案（`mihomo.exe`、`init` 下一步、`fix` 提示、`route --json`）

### Changed
- `init` 在内核运行中提示需 `restart` / 重连；推荐下一步改为 `metactl connect`
- `route` 连接行补充 `id` / `upload` / `download`（网页关单条与展示流量；CLI 展示不变）
- 去掉网页底部与 CLI 里关于「切换不落盘」的提示文案（行为未改：切换仍只影响当前运行态）
