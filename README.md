# t3-herdr-bridge

把 **同一个 T3 Code 会话**实时显示在 herdr Core 终端中，供 herdr GUI 查看。T3 继续运行 agent；桥接只是第二个只读客户端，不启动第二个模型会话、不重复执行工具。

```text
T3 GUI ─── T3 server ─── agent/provider
                │
                └── protocol-2 subscription ─── t3-herdr viewer ─── herdr Core PTY ─── herdr GUI
```

当前功能：线程发现、完整快照加载、消息/工具活动实时更新、sequence 断线追赶与快照回退、OSC 7501 agent 状态、只读本地滚动、镜像终端复用。交互控制只记录在 [future-work 设计](docs/future-interaction.md)，没有实现。

## 环境要求与安装

- Node.js **22 或更新**，npm。
- 已运行、启用 orchestration protocol **2** 的 T3 Code。
- 本地连接需要 `t3` CLI；`open` 还需要同一机器的 `hc` 与正在使用的 herdr Core。
- 已验证：Linux、Node 24.22.1、T3 server 0.1.7 / CLI 0.1.6、Core 0.1.15。其他组合尚未验证；不假定未来协议兼容。

```bash
cd ~/github.com/EveGoodEvening/t3-herdr-bridge
npm ci
node bin/t3-herdr.js --help
node bin/t3-herdr.js list
```

也可在仓库内执行 `npm link`，此后使用 `t3-herdr`。仓库是本地新建的 Git 仓库，未发布 npm、未创建 GitHub remote。

## 使用

```bash
# 列出当前非归档线程与状态；--json 便于脚本消费
node bin/t3-herdr.js list --json

# 在当前终端实时查看
node bin/t3-herdr.js view THREAD_ID

# 只输出一次快照并退出，不创建 herdr 终端
node bin/t3-herdr.js view THREAD_ID --once

# 在 Core 创建终端，供 herdr GUI 自动接纳
node bin/t3-herdr.js open THREAD_ID

# 放入现有 GUI space/tab（使用该 Core 上的本地 ID，而不是名称）
node bin/t3-herdr.js open THREAD_ID --space SPACE_ID --tab TAB_ID
```

`open` 返回 Core `address`。默认 space 标签为 `t3-bridge`，tab/name 由 environment/thread 的哈希确定。相同 `(environmentId, threadId)` 已有 live 镜像时复用，不创建第二个终端。Core 的终端名称唯一约束也阻止并发创建两个同名镜像；并发输家可能收到名称冲突，重试 open 即可获取已创建的终端。

更新查看器源码后，已运行的 Node 镜像不会热重载；`open` 仍会复用旧进程。需仅关闭旧**查看器**再重新 `open`，无需重启或中断 T3 agent。

herdr GUI 的终端接纳依据是 `herdr.space` / `herdr.tab` 标签。源码支持自动创建未知 ID 对应的 space/tab；GUI 必须连接到**这个 Core**，旧版 herdr TUI 不是同一集成面。查看实际标签可用 `hc get ADDRESS --json`；查看终端内容可用 `hc read ADDRESS`，或 `hc attach --observe ADDRESS`。

查看器快捷键：↑/↓ 单行、PgUp/PgDn 翻页、Home 开头、End 或 g 回到实时底部、q 或 Ctrl+C 关闭查看器。普通字符不转发；发送提示词、回复审批或中断运行请回到 T3。

### 本机 T3 数据目录

默认读取 `${T3CODE_HOME:-~/.t3}/userdata/server-runtime.json` 中的 origin。自定义位置：

```bash
node bin/t3-herdr.js open THREAD_ID --base-dir /path/to/t3-data --t3-bin /absolute/path/to/t3
```

启动器会解析并传递 `t3` 的绝对路径，因为 Core 后台进程的 PATH 不一定与当前 shell 相同。Node 路径也使用当前进程的绝对路径。移动仓库、删除 Node 安装或移动 T3 launcher 后，需要重新 open 镜像。

### 远端连接

目前不实现 T3 OAuth/DPoP 登录。使用在**目标 T3 环境**中预先签发的、仅有 `orchestration:read` 的普通 bearer session token；MCP OAuth token 不可用于 WebSocket RPC。

在目标机器安全创建凭证文件，例如：

```bash
umask 077
t3 auth session issue --scope orchestration:read --ttl 24h --label t3-herdr --token-only > /private/path/t3-read-token
```

把文件安全地放到查看器运行的机器上，然后：

```bash
node bin/t3-herdr.js view THREAD_ID \
  --url https://t3.example.com --token-file /private/path/t3-read-token \
  --environment EXPECTED_ENVIRONMENT_ID
```

`open` 同样接受这些参数，但启动的是**本机** Core 终端，不是在 T3 远端机器上运行 `hc`。不支持通过 T3 Connect 中继登录直接连接。远程明文 HTTP 被拒绝；可使用本机 loopback SSH 隧道。token 文件是原始 token 文本，不是 JSON。替换文件后下次重连会读取新 token；401/403 是明确失败，不会退回更宽权限。

## 只读与生命周期

- 只允许 `orchestration.subscribeShell` / `orchestration.subscribeThread`，没有任意 RPC、dispatch、provider stdio 或 agent resume 通道。
- 本机每次连接通过 T3 CLI 签发 `orchestration:read`、24h TTL 的临时 session，正常断开/退出撤销；强杀留下的 session 由 TTL 到期回收。
- token 不写入 Core 标签、进程 argv 或显示界面。WebSocket 错误不打印可能带 ticket 的原始 URL；HTTP 不跟随重定向。
- 所有消息/工具文本先去除 ANSI/OSC 和控制字符，不能伪造 Core 状态或写剪贴板。
- T3 environment 身份由 discovery 获取；`open` 把身份固定传给查看器，避免重启后连到另一个环境。
- 临时断网时保留已有文本，标为 `blocked/disconnected`，退避重连；`afterSequence` 基于内存中完整投影。sequence 是全局事件序号，线程事件不必连续。收到新 snapshot 时整体替换，不把消息更新当追加文本。
- 当前运行、未完成子任务或 provider 后台任务都阻止错误报告 done；pending 审批/问题显示 blocked，并提示到 T3 处理。
- 一轮结束后查看器继续运行。关闭 T3/herdr 的窗口本身不是终止 agent 的命令；实际服务的进程生命周期仍由各应用决定。
- q、SIGINT、SIGTERM、SIGHUP 只退出查看器。重开镜像重新订阅同一 T3 会话。
- Core 的 `--keep` 恢复的是 shell，不是查看器；GUI 接纳终端时可能自动开启 keep。Core/机器重启后若落到 shell，重新执行 `open` 前先关闭旧的 shell 终端（名称、标签仍保留，不能当成有效 viewer）。本项目不安装 supervisor 或后台自动恢复服务。

## 显示范围与限制

显示的是文本终端视图，不是 T3 原生工具卡片、HTML、图像或审批交互。消息正文、工具输入、服务端随订阅提供的输出、子任务进展会显示；T3 在快照/事件中省略的工具输出明确标注并提示回 T3 查看，本项目不额外拉取全部大段工具 stdout。附件不下载。未知条目展示类型/标题，不执行内容。

TTY 会为 `user_message`、`assistant_message`、`reasoning` 呈现有限 Markdown：标题、强调、行内代码、列表（含简单嵌套/非 1 起始编号）、引用、可见链接目标与 fenced code。工具/命令/diff/未知类型保持字面文本；HTML、表格等不支持的结构保留原文，不执行或下载内容。没有语法高亮、图片或可点击终端链接。

代码按 grapheme 硬换行，保留空格、空行和原始 Unicode（沿用 CR→LF、tab→4 空格的安全处理）；正文优先在空白处换行。流式内容按当前完整消息替换渲染，未闭合 fence 可显示已有代码，不影响下一条目。窄屏先移除装饰 gutter；单个 grapheme 超过整个内容宽度时用可逆 ASCII `\\u{hex}` 表示，放宽后恢复原字符。TTY 中未配对的 UTF-16 surrogate 始终在宽度计算前以同样的可逆转义显示，避免 UTF-8 替换字符造成溢出；有效 Unicode 配对/grapheme、plain transcript 与状态 OSC 的处理不变。1–4 行会压缩 chrome，内容仍可滚动，不静默截断正文。

滚动选择保存条目/逻辑行/grapheme 偏移；无关消息更新和反复 resize 不重捕获包装行起点。选中内容被任意重写时使用最近存活行/偏移，条目移除时限制到剩余历史，不承诺任意编辑的精确源码位置映射。缓存只保留当前条目版本和一个宽度；超大或病态 Markdown 的解析 CPU 上界未保证。

使用未压缩、非 bounded 的协议 2 快照，不向服务端宣告 compact IDs、body 去重或帧拆分能力。大线程启动时需要加载服务器提供的完整投影，内存与历史规模相关。只读滚动是查看器内存中的历史；不把 MCP `afterPosition` 误用为事件游标。

非 TTY 的持续 `view` 输出 OSC 状态和一行一个完整 JSON view，不是纯 JSONL；脚本一次性读取优先用 `view --once`。两者 transcript 均保留清理过的原始 Markdown，不加入样式。状态只是镜像，连接失败不能解释为 agent 已完成。

## 验证

```bash
npm test
```

行为回归覆盖消息替换/重放/快照、后台工作/审批、provider 切换、WebSocket 断连/授权，以及 Markdown/literal 分流、代码空白与 Unicode、解析后注入防护、流式 fence、反复 reflow 的持久滚动锚点、极小终端与非 TTY 原文。

开发时还实际运行了本机 T3 → Core PTY 的镜像，检查了 Core 识别的 working/done 状态、实时工具更新、重复 open 复用、q 只结束查看器；通过临时本机 WebSocket 代理断开真实 T3 连接，确认重连从 sequence 7879 追赶至 7883，并继续接收 live event。临时 smoke 代理和凭证已清理。未启动或直接操作桌面 herdr GUI，因此 GUI 自动接纳仅有标签和上游源码依据，没有声称完成 GUI 视觉验收。

本轮渲染实现还通过新建的 owned Core PTY 检查 80/40/20 列、1/2 列 × 1–4 行、实际 resize、消息替换、历史滚动、10→15→10 单正文行锚点、注入后的 working 状态，以及独立新建的真实只读 subscriber。168,803 字节长消息初次渲染观测为约 179 ms，无正文截断；这不是病态输入性能保证。详见 [实现证据](docs/goals/readable-session-rendering-implementation.md)。没有桌面 GUI 视觉验收。

相关协议：[T3 订阅](https://github.com/pingdotgg/t3code/blob/67eebaca23f8f7bc46e8817434087fc9c5acf8e3/apps/server/src/ws.ts)、[Core OSC 状态](https://github.com/herdrdev/herdr-core/blob/c6b316f87c33e6f2ab1a1ceea3e3461e2b6bb61a/crates/herdr-core/src/status.rs)、[GUI 接纳逻辑](https://github.com/herdrdev/herdr-app/blob/e77f112ac2ea136b84fe510efa42d41163bfd776/src/window.rs)。
