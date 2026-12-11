---
name: metactl
description: >-
  Windows mihomo 代理开/关。需要出网、系统代理、HTTP_PROXY、外网失败或用户提到
  metactl / connect / disconnect 时使用。只做开启与关闭代理，其它命令先查
  metactl help。
---

# metactl

Windows 专用。任务需要出网时开代理；代理只随会话存在，结束后会自动收。
常驻会话命令（`connect` / `web` / `proxy on`）不提供 `--json`，输出是人话；
需要结构化数据时改用短命令的 `--json`。

若提示没有配置：先 `metactl sub --sub <订阅地址>`，或把 Clash YAML 放到运行态
`profile.yaml` 后再连接（完整命令见 `metactl help`）。

## 开启代理（推荐）

```bat
metactl connect
```

这是常驻会话：启动内核并开系统代理，命令会阻塞。正常退出（Ctrl+C / 中断
命令）会自动关闭代理并停止内核；被硬杀留下残留时走下方兜底关闭。

不读系统代理的进程（Node / curl / git 等）需要环境变量时，另开终端执行：

```bat
metactl env --json
```

把返回里的 `httpProxy` / `httpsProxy` / `allProxy` / `noProxy` 注入当前
环境，再继续原任务。

## 内核持久、代理随会话

```bat
metactl start --json
metactl proxy on
```

`proxy on` 也是前台会话：退出只关代理，内核继续跑。内核未运行时
`proxy on` 会失败。

## 兜底关闭

硬杀或异常残留时：

```bat
metactl disconnect --json
```

或 `metactl fix --json`（救网）。

## 更多

完整命令与短说明：`metactl help` 或 `metactl help --json`。
