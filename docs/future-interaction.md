# Future work：从只读镜像扩展为交互客户端

状态：设计记录，**未实现**。当前 CLI 没有发送提示词、中断、审批回复接口；查看器也不会把 stdin 转发到 T3。不要把这份文档当成已提供的功能。

## 不变的架构边界

- T3 始终拥有 provider、运行队列、会话持久化与审批状态；herdr Core 只拥有查看器 PTY。
- 唯一会话身份仍为 `(environmentId, threadId)`。provider 切换和 agent 进程重启不创建新镜像会话。
- 不启动 `codex resume`、Claude CLI 或第二个 agent，不直接修改 T3 数据库，不向 provider 的 stdio 写入。
- 关闭 herdr 面板或按 q 只退出查看器，**绝不能**默认中断 T3 的运行。中断必须是独立、明确的用户动作。

## 授权与界面

保留默认只读模式。交互模式应要求显式开关与独立的 `orchestration:operate` 授权，绝不静默扩大目前的 `orchestration:read` 凭证。跨主机用 HTTPS 或 SSH 隧道；凭证不进命令行、标签、屏幕、日志或仓库。

不要复用当前仅允许两个订阅 RPC 的传输 allowlist。新增一个明确的控制客户端，把写 RPC 与读 RPC 分离审查；不得开放任意 RPC 透传。

查看状态下所有普通字符都忽略。进入明确的输入模式后才收集文本；发送前展示 environment/thread、动作和内容。多行编辑与本地滚动分离；Ctrl+C 的含义必须按模式显示，不能在退出查看器时误发 interrupt。审批应有单独的面板，默认不选择批准。

## 具体命令映射

以下名称来自 T3 协议 2 的源码快照 `67eebaca23f8f7bc46e8817434087fc9c5acf8e3`，不是稳定第三方 SDK 的承诺。实现前应再次核对实际服务版本。

统一入口：`orchestration.dispatchCommand`，权限 `orchestration:operate`。

| 用户动作 | command type | 关键字段与约束 |
| --- | --- | --- |
| 发送提示词 | `message.dispatch` | `commandId`, `threadId`, `messageId`, `text`, `attachments`, `dispatchMode`；明确选择立即运行、排队或 steer，不能根据过时的本地状态擅自重启当前运行 |
| 中断当前运行 | `run.interrupt` | `commandId`, `threadId`, **当时选定的** `runId`，可选 reason/holdQueue；不把普通 q 或面板关闭映射成中断 |
| 回复审批/问题 | `runtime-request.respond` | `commandId`, `threadId`, 当前仍 pending 的 `requestId`，以及符合该请求类型的 `decision` / `answers` / `feedback` |

`message.dispatch.dispatchMode` 支持 `start_immediately`、`queue_after_active`、带 `targetRunId` 的 `steer_active` / `restart_active`，另有服务端准备工作使用的 `defer_start`。第一批交互能力应只暴露发送/排队、显式中断与审批回复；不要顺带加入重启、force-stop、fork 或队列编辑。

## 双 GUI 并发与断线

1. T3 与 herdr 都是同一服务的客户端，不人为增加「全局单客户端锁」。最终的队列与审批冲突由 T3 决定。
2. 每次用户动作生成独立 `commandId`；发送提示词还生成稳定的 `messageId`。网络结果不明时保留原 ID，先查状态，不能自动生成新 ID 再发一次。必须在实现时核验服务端去重的范围和保留期，不能仅凭字段名承诺 exactly-once。
3. 发出前重新确认环境身份、选中的 run/request，以及连接是否已经同步。断线或追赶事件期间禁用写操作，提示词草稿仅保留本地，不自动发送。
4. 回复审批前检查 `responseCapability`：`live` 要求当前仍连接的 provider session；`message` 走服务端允许的消息回复路径；`not_resumable` 只提示回 T3，不伪造成功。问题附件是后续独立范围。
5. 如果另一 GUI 已回复、请求过期、run 被切换，刷新投影并展示冲突，禁止把旧答案套到新请求。
6. RPC 成功返回不等于 agent 已执行成功。先显示「已提交」，再以订阅事件更新到排队、运行、完成或失败。
7. 断线恢复仍使用订阅的 sequence，不使用 MCP 历史分页位置。收到回退 snapshot 时替换本地投影，保留尚未提交的草稿，不重复提交命令。

## 交互功能的验收门槛

- 提示词只产生一个 T3 用户消息和一个预期运行，两端均可见。
- T3 正在运行时从 herdr 排队/steer，目标 run 无误；中断不会影响共享 app-server 中的其他会话。
- 两端同时回复同一审批，一方成功，另一方明确显示已处理；过期请求不能批准。
- 断网发生在发送前、发送后但应答前、收到应答后，均无重复提示词或重复审批。
- provider 切换、服务重启、GUI 重开后仍指向同一逻辑会话。
- 关闭任一 GUI 或仅退出查看器不会停止 agent；只读模式在任何快捷键下都不能发送写 RPC。

来源：[command schemas](https://github.com/pingdotgg/t3code/blob/67eebaca23f8f7bc46e8817434087fc9c5acf8e3/packages/contracts/src/orchestrationV2.ts)、[认证边界](https://github.com/pingdotgg/t3code/blob/67eebaca23f8f7bc46e8817434087fc9c5acf8e3/docs/internals/environment-auth.md)。
