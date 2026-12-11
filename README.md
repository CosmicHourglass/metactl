# metactl

Windows 上管理 [mihomo (Clash.Meta)](https://github.com/MetaCubeX/mihomo) 内核的命令行工具。添加订阅、启停内核、开关系统代理、切换线路、节点延迟测速；也可以开本地网页操作端做连接、切节点、测速与看活跃连接。

## 安装

两种方式任选其一。**装完重新打开一个终端，就能直接敲 `metactl`。**

### 方式一：一行安装（目标机不需要 Node.js）

```powershell
irm https://raw.githubusercontent.com/CosmicHourglass/metactl/main/install.ps1 | iex
```

安装包自带 Node 运行时和 mihomo 内核，安装脚本把内核直接落盘，并把命令目录写入用户 PATH —— 全程不需要连 MetaCubeX 的 GitHub。

### 方式二：npm 全局安装（已有 Node.js 16.20.2+）

```bat
npm i -g metactl
```

安装包同样自带 mihomo 内核，安装过程会把内核落到数据目录，并把 npm 全局命令目录写入用户 PATH。

> 两种方式都只改当前用户的 PATH，**不需要管理员权限**，也不影响其他用户。

## 快速开始

```bat
metactl sub --sub "https://example.com/sub/<token>/clash#MySub"
metactl connect
```

也可以直接把 Clash/mihomo YAML 放到运行态的 `profile.yaml`，再 `metactl connect`（无需 `sub`）。`start` / `connect` / `web` 会按 `profile.yaml` 重新生成配置。

`connect` 是常驻会话：启动内核并开启系统代理，前台阻塞；按 `Ctrl+C` 自动关闭代理并停止内核。

只想让内核一直跑、代理随终端开关：

```bat
metactl start
metactl proxy on
```

`proxy on` 也是前台会话：`Ctrl+C` 只关代理，内核继续运行。硬杀残留或误操作可用 `metactl disconnect` / `metactl fix`。

同一时刻只允许一个常驻会话（`connect` / `web` / `proxy on` 互斥）。

## 命令

| 命令 | 说明 |
| --- | --- |
| `sub [--sub <地址>]` | 拉取/更新 URL 订阅并生成配置；无参仅当当前为 URL 来源。本地文件请直接替换 `profile.yaml` |
| `connect` | 常驻会话：启动内核 + 开启系统代理，`Ctrl+C` 自动断开 |
| `disconnect` | 一键断开：关闭系统代理 + 停止内核（硬杀残留用；`--force` 无法精确恢复时仍强行关闭） |
| `env` | 输出代理环境变量（`HTTP_PROXY` 等；`--shell powershell` / `cmd`、`--json`） |
| `start` / `stop` / `restart` | 启停内核（持久内核；不自动改系统代理） |
| `status` | 查看内核、进程、控制器与代理状态 |
| `proxy on` | 常驻会话：在已运行的内核上开系统代理，`Ctrl+C` 只关代理 |
| `proxy off` / `fix` | 关代理 / 断网自救（短命令） |
| `fix` | 断网自救：清除关机残留的代理，幂等可反复执行 |
| `select` | 切换线路：TTY 下编号交互选组/节点；组名与节点名支持模糊匹配；`--test` 先测速再选；`--flush` 关闭旧连接 |
| `mode` | 切换分流模式：`rule`（规则）/ `global`（全局）/ `direct`（直连）；只影响当前内核，不落盘 |
| `speed` | 节点延迟测速排行（按节点测、默认超时 10000 ms、测试地址取订阅健康检查地址；`--limit 10`、`--group <名称>`、`--url <地址>`、`--timeout <ms>`、`--json`） |
| `route` | 查看当前代理路线：系统代理指向、分流模式、策略组选中、活跃连接命中的规则与链路 |
| `web` | 常驻会话：拉起内核与本地网页端（页面只开关代理；`--port`、`--no-open`） |
| `kernel status` | 查看内核版本与校验信息 |
| `kernel install` / `kernel update` | 补装 / 升级内核（联网从 MetaCubeX 官方 release 获取） |
| `skill` | 交互安装极简 skill：先选全局或当前项目，再选 Cursor / Claude / Codex / WorkBuddy（`skill remove` 移除） |
| `help` | 完整命令速查（短说明；`--json`） |
| `test` | 自检运行态（内核、配置、端口、控制器） |
| `version` | 显示工具与运行环境信息 |
| `uninstall` | 卸载：恢复系统代理原值、删内核、移除 PATH 并删除程序目录（`--purge` 连订阅与配置一起删） |

全局选项：`--json`（机器可读输出；`connect` / `web` / `proxy` 是交互式命令，不提供 `--json`，脚本请以退出码判断结果）、`--quiet`、`-v, --verbose`、`--home <目录>`（改运行态位置）、`-h, --help`。

```bat
metactl skill              :: 先选全局/当前项目，再选安装到哪些智能体
metactl skill remove       :: 同样交互选择范围与智能体后移除
metactl help
```

## 切换线路

```bat
metactl select                          # TTY：编号选组再选节点；非 TTY：列出所有组
metactl select 节点选择                  # TTY：编号选节点；非 TTY：列出候选（含类型与历史延迟）
metactl select 节点选择 --test           # 先对该组测速，再按延迟展示/选择
metactl select 节点 "香港 2"             # 组名/节点名支持模糊匹配（唯一命中即可）
metactl select 节点选择 "香港 2" --flush  # 切换后关闭旧连接，让新节点尽快生效
```

只有 `Selector` 类型的组能手动挑节点；「自动选择」这类 `URLTest` 组由内核按延迟自动选，对它执行切换会被拒绝。

默认只影响**新建立的连接**，已有连接仍走原节点；加 `--flush` 会关掉旧连接。网页端切换默认就会关闭旧连接。脚本/非 TTY 环境请直接传齐组名与节点名（可用 `--json`）。

## 网页操作端

```bat
metactl web
```

启动常驻会话：拉起（或接管）内核，并在本机回环地址开一个小服务，自动打开浏览器。页面里可以：

- 看内核 / 系统代理 / 分流模式 / 端口状态，开/关系统代理
- 展开策略组，点节点即切换（切换时会关闭旧连接）；支持搜索、按延迟/名称排序
- 全量或按组测速，延迟色标显示在节点旁
- 查看活跃连接，并关闭单条或全部
- 切换运行时分流模式：规则 / 全局 / 直连

其它说明：

- 内核随网页进程运行；页面不提供启停内核入口
- 地址里带一次性令牌，所有接口都要带令牌才能调用，浏览器里的恶意页面调不动
- 端口默认取配置文件里的 `webPort`，用 `--port <端口>` 临时换；`--no-open` 不自动开浏览器
- 按 `Ctrl+C` 停止服务：关闭网页、收系统代理并停止内核

## 系统代理

改的是当前用户的 `HKCU\...\Internet Settings` 三个键，无需管理员。代理是会话级资源：`proxy on` / `connect` / `web` 退出时会尽量收干净。内核未运行时 `proxy on` 会拒绝执行，避免把流量指向不存在的端口。

Node、curl、git 等默认**不读** Windows 系统代理。验证可用浏览器，或：

```bat
curl.exe -x http://127.0.0.1:17890 https://example.com
metactl env --shell powershell   :: 输出可直接粘贴的 $env:HTTP_PROXY=...
metactl env --shell cmd          :: 输出 set HTTP_PROXY=...
```

## 数据位置

| 安装方式 | 运行态目录 |
| --- | --- |
| 一行安装 / npm 全局 | `%LOCALAPPDATA%\metactl\.runtime` |
| 项目目录内运行 | 项目目录下的 `.runtime\` |

里面是订阅快照、生成的配置、内核、日志与状态，可用 `--home <目录>` 覆盖。升级再执行同一条安装命令即可：只替换程序目录，数据保留；运行态里已有的内核不会被安装包里的旧内核覆盖（升级内核请用 `metactl kernel update`）。

> `.runtime\` 含订阅 token 和控制器密钥，**不要提交、打包外发或公开分享**。

## 卸载

```bat
metactl uninstall                  # 保留订阅快照与配置
metactl uninstall --purge          # 连订阅快照与配置一起删除
```

卸载会恢复系统代理原值、删除内核、移除 PATH 并删除程序目录。内核正在运行时会拒绝执行，先 `metactl stop`。

也可以用安装脚本卸载：`.\install.ps1 -Uninstall`（加 `-Purge` 连数据一起删）。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 敲 `metactl` 提示找不到 | **重新打开一个新终端**；PATH 变更不会作用于已开着的窗口 |
| 开机后连不上网 | 忘了 `proxy off` 就关机，执行 `metactl fix` |
| `E_KERNEL_NOT_INSTALLED` | 重新安装，或执行 `metactl kernel install` |
| `E_PORT_IN_USE` | 改 `.runtime/config.json` 的 `ports` 段后重新 `start` / `connect` |
| `E_SUB_INVALID_YAML` | 只支持原生 Clash YAML 明文订阅，请换对应格式的订阅链接 |
| 没有配置 / 缺少 `profile.yaml` | 执行 `metactl sub --sub <地址>`，或把 YAML 放到 `.runtime\profile.yaml` 后 `connect` |
| 无参 `metactl sub` 被拒绝 | 当前是本地 profile（非 URL 来源）；更新请带 `--sub <地址>`，或继续手改 `profile.yaml` |
| `metactl` 命令被拦 / PATH 写入失败 | 在普通 cmd / PowerShell 终端运行；组策略拦截时手动把命令目录加入用户 PATH |

## 开发

```bat
npm test              :: 单元测试（不联网、不启内核）
npm run scan          :: 禁止本机硬编码路径与敏感字面量
npm run stage:kernel  :: 把本地 mihomo 内核暂存到 assets/（打包分发用）
npm run build:bundle  :: 打自带 Node 运行时与内核的安装包
npm run build:install :: 由 install-core.ps1 重新生成 install.ps1
```

## 致谢与许可证

本项目以 **GPL-3.0** 发布，源码见 [LICENSE](./LICENSE)。

- 内核 [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)：A rule-based tunnel in Go。
  随安装包分发的 `mihomo-metactl.exe` 就是该项目的官方 release 产物（改名以区分来源），版权归其作者所有，同样以 GPL-3.0 发布。
  具体版本见 `metactl kernel status`，对应源码见该项目的 [Releases](https://github.com/MetaCubeX/mihomo/releases) 页面上的同名标签。
- 本工具的代码与安装脚本版权归 metactl 项目作者所有，以 GPL-3.0 发布。
