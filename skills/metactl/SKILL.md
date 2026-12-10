---
name: metactl
description: >-
  Windows mihomo 代理开/关。需要出网、系统代理、HTTP_PROXY、外网失败或用户提到
  metactl / connect / disconnect 时使用。只做开启与关闭代理，其它命令先查
  metactl help。
---

# metactl

Windows 专用。任务需要出网时开代理，结束后关；不要把精力花在代理细节上。

## 开启代理

```bat
metactl connect --json
```

把返回里的 `proxyEnv`（`httpProxy` / `httpsProxy` / `allProxy` / `noProxy`）注入当前环境（如 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY`），再继续原任务。

## 关闭代理

```bat
metactl disconnect --json
```

## 更多

完整命令与短说明：`metactl help` 或 `metactl help --json`。
