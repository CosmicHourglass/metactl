# Changelog

## Unreleased

### Added
- `metactl env`：输出 `HTTP_PROXY` / `HTTPS_PROXY` 等，供不读系统代理的进程注入（`--json`、`--shell powershell|cmd`）
- `connect` / `status` 的 JSON 增加 `mixedPort` 与 `proxyEnv`
- `select --flush`：切换节点后关闭已有连接
- 测试支持按关键字过滤：`node test/run.js env`

### Fixed
- `restart` 启动失败时恢复悬空系统代理
- `stop` 超时仍存活时不再清 PID、不再谎报成功
- 一行安装：运行态已有内核不覆盖；脚本卸载前先 `metactl fix`
- 网页轮询不再在操作下拉框时拆掉策略组 DOM
- UA 跟随 `package.json` 版本；过期文案（`mihomo.exe`、`init` 下一步、`fix` 提示、`route --json`）

### Changed
- `init` 在内核运行中提示需 `restart` / 重连；推荐下一步改为 `metactl connect`
