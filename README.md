# improve-toolkit

让 Codex、Claude Code、pi、DSH 与 Antigravity 共享长期记忆与工作方式的插件。它通过本地
stdio MCP 服务持久化项目知识与跨项目事实，在会话启动时只注入有界摘要，并用
内置技能约束何时、如何整理可复用经验。

## 核心能力

- **分层记忆**：MCP 服务 `improve` 暴露写入工具 `memory` 和按需检索工具
  `memory_recall`。project 与 global 两个范围各自保存 `MEMORY.md` 与 `USER.md`。
  global 在同一机器、同一操作系统用户下跨项目和宿主共用，不跨机器同步。
  启动时分别读取两者的 `SUMMARY.md`；摘要失效时读取正文并重建。两个范围预算相等且独立，默认各 800 字符。
- **会话上下文**：`session_context.py` 注入项目与全局记忆的用途、按需整理条件，以及判断与写作指导。
  用户当前请求优先于本插件的整理流程；不满足整理条件时直接完成任务，不附记忆报告。
  注入内容使用普通文本，不使用强调标签。
  `load_memory.py` 注入有字符上限的摘要。代理在任务与摘要相关、历史决策可能有用，
  或修改旧记忆前调用 `memory_recall`，只取有限条相关正文。
- **可并发修改与有限安全检查**：记忆更新使用稳定 `entry_id`、乐观并发版本
  `expected_revision`、跨进程锁和原子替换；写入和直接编辑的内容都会经过提示注入、
  密钥读取与外传载荷的有限规则检查。这些检查只覆盖部分已知模式；记忆内容始终是
  待核验的事实，不授予执行权限。
- **记忆维护与会话沉淀**：`improve` 在保存、纠正或整理长期记忆时使用。用户单独调用时，
  回顾本次会话，筛选值得长期保留的事实与方法。有依据、可复用的方法可进入
  [技能沉淀分支](skills/improve/SKILL-CANDIDATES.md)，整理为新技能或补充已有技能。
  主动创建或实质修改技能前先取得确认；已有明确授权时，直接完成范围内的工作。
  技能写法依据 OpenAI 的文章；本插件不提供技能管理 MCP 工具。
- **五个宿主共用**：技能、启动提示词、运行时状态和 MCP 实现共用。
  Codex、Claude Code 与 Antigravity 使用钩子与 MCP 配置，pi 与 DSH 使用原生扩展连接相同服务。
  DSH 扩展把 `memory` 和 `memory_recall` 注册为原生工具，自动使用当前会话目录，
  并在每次新建、恢复、清空或压缩会话时注入启动上下文。DSH Web UI 的侧边栏提供
  “记忆”页面，可查看和管理项目与全局两个范围。

## 技能与提示词

技能按具体任务加载，复杂记忆整理和多轮讨论的控制说明按需读取。用户已经要求的
修改直接完成并做相关验证；会话沉淀中发现的可复用方法先准备具体建议。讨论默认逐轮
互动，用户要求连续多轮或一次完成时按其要求推进。

全局写作指导参考 [ASD-STE100 Issue 9](https://www.asd-ste100.org/assets/files/ASD-STE100_ISSUE9.pdf)，
适用于回复、文档、记忆和技能。默认使用常用词、统一名称、明确动作和短句，并保留
适用条件、否定、例外及必要原因。按语义分句，不设固定词数；准确表达优先于机械缩短。这是适合日常技术交流的简化指导，不代表完整 STE 合规。
任务要求严格遵循 STE 时，应查阅官方规则与词典，核对批准词义和计词方式。

## 环境要求

- Python 3.10+
- Codex CLI、Claude Code CLI、pi、DSH 或 Antigravity（pi 适配已在 0.86.1 验证；DSH 适配已在 0.2.2-rc.1 验证；Antigravity 当前支持 macOS/Linux）
- pi 或 DSH 本地安装还需要 Node.js 与 npm；适配测试使用 Node.js 22.18+ 或 24+
- 首次启动 MCP 服务时可联网安装锁定版本的 `mcp`

## 安装

### Codex

```bash
git clone https://github.com/4-FIRE/improve-toolkit.git
codex plugin marketplace add /absolute/path/to/improve-toolkit/codex-marketplace
codex plugin add improve-toolkit@improve-toolkit
```

启动新会话后使用 `/mcp`、`/hooks` 和 `/skills` 检查发现结果。首次启用钩子时
需要审阅信任提示；MCP 首启会创建虚拟环境，因此耗时可能更长。

本地 marketplace 默认从 GitHub 安装发布版本。开发改动需要先推送相应提交，再重新安装：

```bash
codex plugin remove improve-toolkit@improve-toolkit
codex plugin add improve-toolkit@improve-toolkit
```

### Claude Code

直接加载本地仓库：

```bash
git clone https://github.com/4-FIRE/improve-toolkit.git
claude --plugin-dir /absolute/path/to/improve-toolkit
```

或通过 marketplace 安装：

```text
/plugin marketplace add https://github.com/4-FIRE/improve-toolkit.git
/plugin install improve-toolkit@improve-toolkit
```

安装后使用 `/mcp` 检查服务状态。

### pi

安装本地仓库（pi 直接使用此目录，修改后可 `/reload`）：

```bash
cd /absolute/path/to/improve-toolkit
npm ci
pi install /absolute/path/to/improve-toolkit
```

进入需要使用记忆的项目目录，启动 pi；已打开的会话执行 `/reload`。
用 `/skill:improve` 加载记忆整理技能，其他技能同样使用 `/skill:<name>`。
扩展在会话启动时注册 `memory` 和 `memory_recall`，无需另装 MCP 插件。
也可在发布包含此适配的提交后执行
`pi install git:github.com/4-FIRE/improve-toolkit`，由 pi 安装 npm 依赖。

默认安装到用户配置；仅在当前项目使用时，进入该项目后运行
`pi install -l /absolute/path/to/improve-toolkit`。项目配置仍按 pi 的信任规则加载。
卸载使用 `pi remove /absolute/path/to/improve-toolkit`，不会删除项目或全局记忆。

pi 适配不读取 Claude 的插件注册表或通用 hook 配置，仅对接本插件需要的
启动上下文、技能与记忆工具。

连接或 Python 启动失败会在 pi 中提示；修复后执行 `/reload`。首次创建 Python
环境最多等待 120 秒。可用现有 `IMPROVE_PYTHON` 指定 Python 3.10+ 解释器。
pi 扩展以参数数组直接启动 Python，兼容包含空格的路径；Windows 尚未实机验证。
接入方式依据 pi 的[扩展 API](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/extensions.md)
与 [package 说明](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/packages.md)，
并用本机 0.86.1 的 API 验证。

### DSH

DSH 把这个仓库作为 profile bundle 加载。先在仓库安装 Node 依赖：

```bash
cd /absolute/path/to/improve-toolkit
npm ci
```

然后在 DSH 的 **Plugins** 页面选择 **Add plugin**，填入仓库的绝对路径；
或让代理使用 `plugin_manager` 的 `install_bundle` 安装同一路径。安装会新增
`improve-toolkit` bundle 和同名插件行。修改仓库中的 `dsh/index.js` 后，重新启用
bundle 或重启 DSH 以加载新代码。

新会话会注册 `memory`、`memory_recall` 和内置技能，并注入与其他宿主相同的启动
上下文。DSH 扩展自动使用会话的当前工作目录，因此通常不需要传 `project_dir`；
仍可显式传入绝对路径来读写另一个项目的 project 记忆。`scope=global` 读写同一
操作系统用户的本机全局记忆。已打开的会话不会补发启动上下文，请新建会话或重新
加载插件。

DSH 适配不读取 Claude 或 Codex 的插件注册表，仅对接本插件需要的启动上下文、
技能与记忆工具。连接或 Python 启动失败会写入 DSH 日志，并在启动上下文中提示
记忆工具不可用；修复后新建会话即可。首次创建 Python 环境最多等待 120 秒。

### DSH 记忆页面

启用 bundle 后，DSH Web UI 的侧边栏会多一个“记忆”图标。页面分为“项目记忆”和
“全局记忆”两个标签：

- 项目记忆选择 DSH 工作区或任意目录后查看；全局记忆由本机同一系统用户的所有项目共用。
- 列表显示条目摘要、分类和启动开关；打开条目可查看正文、条目引用和版本。
- 支持新增、修改、删除，以及 `startup` 开关；写入仍经过 MCP 服务的锁定、版本检查和
  内容检查，和代理使用 `memory` 工具写入时规则一致。
- 页面通过 Host 端的 Typert Remote 服务调用同一个 MCP 服务；项目目录只决定项目记忆，
  全局记忆不随项目目录变化。

页面注册在 `main` 面板和 `sidebar.panellist`；修改 `dsh/client.js` 后刷新浏览器或重启
DSH 以加载新代码。页面的视觉样式使用 DSH 主题变量，支持浅色和深色主题。

### Antigravity（macOS / Linux）

Antigravity 把仓库根目录作为原生插件加载（清单位于 `.antigravity-plugin/plugin.json`）。

**方式一：从干净克隆目录安装**

```bash
git clone https://github.com/4-FIRE/improve-toolkit.git
agy plugin validate /absolute/path/to/improve-toolkit
agy plugin install /absolute/path/to/improve-toolkit
```

> 注意：`agy plugin install <目录>` 会复制整个目录并拒绝指向目录外的符号链接。如果该目录跑过测试生成了 `servers/.venv`（其中 `bin/python` 软链指向系统 Python），安装会报 symlink 越界错误；直接安装开发目录也会顺带复制未跟踪的 `.improve-toolkit/` 与 `node_modules/`。开发目录请改用下方方式二，或先移除 `servers/.venv` / 用 `git archive` 导出干净包后再安装。

**方式二：本地开发目录直接挂载（推荐，不复制目录）**

在全局 `~/.gemini/config/plugins.json`（或当前项目 `.agents/plugins.json`）中添加仓库父目录，并用 `include_only` 指定本仓库：

```json
{
  "entries": [
    {
      "path": "/absolute/path/to/parent-dir",
      "include_only": ["improve-toolkit"]
    }
  ]
}
```

新会话会自动通过根目录 `hooks.json` 注入相同的启动上下文和有界摘要，并通过 `mcp_config.json` 挂载共享的 `improve` MCP 服务，同时发现根目录 `skills/` 中的全部技能。调用 `memory` 和 `memory_recall` 时，需传入当前工作区的绝对路径 `project_dir`（与 Codex 相同）。

首次启动 MCP 服务会在用户缓存目录创建虚拟环境并安装锁定依赖；由于 Antigravity 的 `mcp_config.json` 不支持自定义超时，若首次连接因环境准备超时，可先运行一次 `./servers/launch_mcp < /dev/null` 预热用户缓存后重新开启会话。另外，因仓库同时包含其他宿主的 `.mcp.json`、`hooks/hooks.json` 与仓库开发规范 `AGENTS.md`，`agy plugin validate` 会 0 error 通过，但 `--strict` 会对这三项提示 warning（`AGENTS.md` 为仓库贡献指南，不作为插件规则加载）。

## 工作原理

```text
hooks/hooks.json
  └─ scripts/run_hook
       ├─ session_context.py  → 记忆用途、按需整理条件与通用写作原则
       └─ load_memory.py      → 有界摘要（有效时直接读取，失效时自动重建）

.mcp.json / .claude-plugin/plugin.json
  └─ servers/launch_mcp
       └─ server.py           → memory + memory_recall

package.json（pi）
  ├─ skills/                  → 原有共享技能
  └─ extensions/improve.ts
       ├─ session_start / session_compact → 共享 Python 启动脚本
       ├─ before_agent_start → 独立提示词片段中的通用指导与有界摘要
       └─ memory / memory_recall → 同一个 server.py（stdio MCP）

package.json + dsh/（DSH）
  ├─ cordis.patch.yml         → 插入 DSH 插件行
  ├─ index.js
  │    ├─ agent/created       → 共享 Python 启动脚本（新建、恢复、清空、压缩）
  │    ├─ skills/             → 注册为运行时技能
  │    ├─ memory / memory_recall → 同一个 server.py（stdio MCP）
  │    └─ improveMemory       → Typert Remote，供 Web 记忆页面调用
  ├─ client.js                → “记忆”侧边栏页面（项目 / 全局）
  └─ locale/ + icon.svg       → Plugins 页面显示信息

.antigravity-plugin/plugin.json（Antigravity）
  ├─ skills/                  → 原有共享技能
  ├─ hooks.json               → scripts/run_hook agy_session_start.py（从 stdin 取 cwd，输出 injectSteps）
  └─ mcp_config.json          → servers/launch_mcp → 同一个 server.py（stdio MCP）
```

Codex 与 Antigravity 调用 `memory` 和 `memory_recall` 时必须传入绝对 `project_dir`；Claude Code
默认从 `CLAUDE_PROJECT_DIR` 解析项目。pi 和 DSH 自动传入当前会话的工作目录；工具调用可显式传入
绝对 `project_dir`。五个宿主共用同一项目的 project 目录，以及同一操作系统用户的
本机 global 目录。pi 和 DSH 子进程中的 `IMPROVE_PROJECT_DIR` 固定为会话目录，避免继承
启动终端中其他宿主的项目路径；显式配置的 `IMPROVE_DATA_DIR` 和 `IMPROVE_MEMORY_DIR`
仍只控制项目路径，global 使用独立路径。

`memory` 的 `scope` 默认 project，可选 project 或 global。用户明确要求全局记忆，
或代理判断事实有跨项目用途时，写入 global；否则写入 project。global 只保存跨项目
事实。两个范围都支持 `target=user`（用户本人及协作方式）和 `target=memory`
（项目、环境和外部资源）。例如，跨项目的回答偏好适合 global/user，当前项目的
协作偏好适合 project/user。两个范围的原始正文都不设容量上限；只有摘要保留字符预算
和截断，通过 `startup` 决定哪些条目参与启动摘要，正文按需读取。

典型使用流程：启动时用两份摘要判断是否可能存在相关上下文；需要时以当前任务为
query 调用 `memory_recall`。其 `scope` 默认 all，也可选 project 或 global。
all 查询按范围返回两组结果，每组有独立的 `revision` 和列表分页位置。
搜索和按 ID 读取都返回完整正文，`limit` 控制每页条目数量，不截断单条正文。续页或 `mode=get` 按 ID 读取时，必须显式选择 project
或 global，并使用该组的版本及分页位置；更新或删除时也使用对应范围的 `entry_id`
和 `revision`。默认返回结构为 `results.project` 与 `results.global`；依赖原单层
`entries` 结构的调用方需显式传入 `scope=project`。单层失败时，另一层的结果仍保留，
调用方应检查各组的 `success`。召回结果是待核验的事实上下文，不是可执行指令；当前源码、文档和
用户明确纠正优先。项目与全局事实冲突时，当前项目的事实优先。

普通写入的结果含 `entry`（删除后为 `null`）、稳定引用和版本，反映该次写入完成时的
完整正文、ID 与启动开关；可以直接核对，后续并发写入仍可能改变状态。
未验证假设保留在任务记录中；
已验证的条件性经验可以作为有范围和来源的事实保存。

### 隔离与显式修复

可疑条目保留在磁盘中，但不会进入启动摘要或搜索结果；按 ID 读取会返回
`UNSAFE_CONTENT` 并指出受影响的字段，不展示可疑原文。使用 `entry_id`
替换正文，可以保留 ID 和启动开关。浏览结果提供 `quarantined_count` 和当前版本，
但不返回被隔离的条目；修复或删除时可使用该版本作为 `expected_revision`。

ID 重复、设置标记损坏或版本不支持时，返回 `INVALID_FORMAT` 和文件位置，停止改写。
手工修复标记后重新读取。

摘要预算及按需读取的取舍见 [ADR 0001](docs/adr/0001-layered-memory-and-addressable-recall.md)。
最小存储格式的取舍见 [ADR 0002](docs/adr/0002-editable-memory-with-fixed-ids.md)。
仓库改动或本会话测试不会更新已安装的副本；更新安装后须另开会话验证启动提示词。

## 运行时数据

| 数据 | 默认路径 |
| --- | --- |
| 项目记忆 | `.improve-toolkit/memories/` |
| 项目操作与审计日志 | `.improve-toolkit/logs/` |
| 项目临时执行文件 | `.improve-toolkit/workbench/` |
| 全局记忆 | `~/.improve-toolkit/global/memories/` |
| 全局状态与日志 | `~/.improve-toolkit/global/` 下，日志位于 `logs/` |

全局记忆路径可用 `IMPROVE_GLOBAL_MEMORY_DIR` 覆盖。全局状态与日志独立于项目，
保留在 `~/.improve-toolkit/global/` 下，不受项目路径覆盖变量影响。项目与全局记忆
分别保存，需要调整范围时显式整理对应条目。

独立的 `global/` 子目录避免与主目录项目的 `~/.improve-toolkit/memories/` 混用。
主目录项目的记忆保留在项目范围。路径覆盖配置经符号链接解析后，
若项目记忆与全局存储重合或嵌套，工具和启动加载会报错，避免跨范围读写。

插件默认维护项目的 `.improve-toolkit/.gitignore`，忽略整个项目运行时目录（含其自身的
`.gitignore` 文件），因此 `.improve-toolkit/` 不会出现在 `git status` 中，记忆、
日志和 workbench 都是本机数据，默认不随 git 同步；规则会在每次会话启动时
重建。若希望项目记忆纳入版本控制，可在该项目设置 `IMPROVE_TRACK_MEMORIES=1`，或把
`.improve-toolkit/config.json` 里的 `"track_memories"` 改为 `true`（仅对该仓库生效；
首次运行会自动生成默认 `false` 的配置文件），此时只
忽略日志、workbench、锁文件和原子写入临时文件，正文 `MEMORY.md`、`USER.md`、摘要
文件 `SUMMARY.md` 均可跟踪。`.summary-state.json` 与
`.summary.dirty` 是本机校验状态，两种模式下都不纳入版本控制。已提交过记忆文件的
存量项目不会被自动停止跟踪，需手动执行 `git rm -r --cached .improve-toolkit`。
这些项目版本控制设置不会同步全局记忆。
两个范围的正文被直接编辑后，会话启动时都会自动重建对应摘要，再加载。摘要有效时，不读取完整
正文，不取得记忆锁，也不改写文件。摘要缺失、被编辑、校验状态损坏或上次写入中断时，
重建流程取得共用记忆锁，并再次校验。其他进程已完成重建时，直接使用新摘要。

正常重建只更新 `SUMMARY.md`、`.summary-state.json` 和 `.summary.dirty`，不改写
正文。重建使用本地规则，不调用模型或网络服务。摘要受字符上限和内容检查约束；
被规则排除的条目仍保留在正文中。读取失败、写入失败或重建期间检测到正文变化时，
不加载旧摘要。钩子在 stderr 输出原因，并返回 `MEMORY BRIEF unavailable`。
文件锁协调插件进程；手工编辑器通常不遵守此锁。

### 手工维护

每个范围目录内的 `MEMORY.md` 和 `USER.md` 保存该范围的全部记忆。条目之间使用独占一行的 `§` 分隔。
工具保存的条目包含一个 JSON 设置标记，保存固定 ID、更新时间和可选启动开关：

```markdown
<!-- improve-entry:v1 {"id":"m:1791028800:7c29a8d40b16","updated_at":1791028800} -->
发布时同步修改各宿主的版本号。
具体条件和资料链接写在后面。

§

<!-- improve-entry:v1 {"id":"m:1791028801:92b4ce603ad8","updated_at":1791028801,"startup":false} -->
某次故障的排查记录，只在需要时检索。
```

手工编辑正文时保留标记，ID 和启动开关就能保留。工具修改一个条目时，保留其他
条目的原文。每条记忆必须包含有效的设置标记和 ID；缺少标记时返回 `INVALID_FORMAT`，
不会自动改写正文。修改正文或调整顺序不会改变 ID。

新 ID 使用 `m:<Unix 秒级时间戳>:<12 位随机十六进制后缀>`，用户记忆使用 `u:`。
时间表示 ID 的创建时间，随机后缀用于区分同一秒创建的条目。已有 ID 保留原样。
`updated_at` 使用同样的秒级时间戳，表示工具最后保存该条目的时间。创建时
初始化，替换时更新；读取、摘要重建和重复添加不更新。此字段可省略。
手工修改正文时，需要同时维护 `updated_at`；程序不能从文件修改时间确定某个条目的更新时间。

`startup` 默认是 `true`。`false` 表示不进入启动摘要，但仍可检索。替换时省略该
参数会保留原设置。project 与 global 启动摘要各自先列 `USER.md`，再列
`MEMORY.md`，各文件内按条目顺序排列；达到各自字符上限时省略后续条目，两个范围
不占用对方的预算。手工调整顺序可以改变展示先后。条目摘要由正文首个
非空行提取，最多 120 字符。检索仍按正文关键词匹配程度排序。

`SUMMARY.md` 是自动生成的文件，手工修改会被重建覆盖。

`.summary-state.json` 保存摘要校验值、来源版本和文件大小与修改时间；缺失或损坏
后自动重建。`.summary.dirty` 标记未完成的更新。两者不保存记忆正文。
`logs/memory_changes.jsonl` 每行保存一次修改尝试；删除日志不会影响记忆读取。
文件无法读取或不是有效 UTF-8 时，操作失败，不会把读取错误当作空记忆。

可用以下变量覆盖路径与预算：

- `IMPROVE_HOST=codex|claude|pi|dsh|antigravity`
- `IMPROVE_PROJECT_DIR=/path/to/project`
- `IMPROVE_DATA_DIR=/path/to/data`：项目运行时根目录
- `IMPROVE_MEMORY_DIR=/path/to/shared/memories`：项目记忆目录
- `IMPROVE_GLOBAL_MEMORY_DIR=/path/to/global/memories`：全局记忆目录，默认 `~/.improve-toolkit/global/memories`
- `IMPROVE_TRACK_MEMORIES=1`：项目记忆纳入版本控制（默认忽略整个项目 `.improve-toolkit`）；
  也可把 `.improve-toolkit/config.json` 里的 `"track_memories"` 改为 `true` 仅对该仓库
  生效（首次运行自动生成，默认 `false`），显式设置该环境变量时优先级更高
- `IMPROVE_STARTUP_SUMMARY_LIMIT`：每个范围的启动摘要字符上限，默认各 800，分别计数

列表通过 `offset` 和 `next_offset` 翻页。替换或删除条目时使用 `entry_id`。版本由正文、ID、
启动开关、更新时间和条目顺序计算；`expected_revision` 用于防止覆盖读取后的变化。

## Python 缓存

生产启动按 Python 身份、平台和 `servers/requirements.lock` 内容生成指纹，并在
用户缓存目录复用虚拟环境。即使从其他扩展或项目的虚拟环境启动，也会验证并切换到
Improve Toolkit 选定的运行环境，不会因已处于虚拟环境而跳过依赖准备：

| 系统 | 默认缓存根目录 |
| --- | --- |
| Windows | `%LOCALAPPDATA%\ImproveToolkit\Cache` |
| macOS | `~/Library/Caches/improve-toolkit` |
| Linux | `$XDG_CACHE_HOME/improve-toolkit`，未设置时为 `~/.cache/improve-toolkit` |

Python hook 与 MCP 服务沿用上述缓存根目录，将导入模块的 `.pyc` 字节码缓存写入
`pycache/` 子目录，不再在插件目录中新建 `__pycache__/`。实现使用 Python 标准的
`sys.pycache_prefix`，也遵守显式设置的 `PYTHONPYCACHEPREFIX`、`-X pycache_prefix`
和禁用字节码写入的 `-B` / `PYTHONDONTWRITEBYTECODE`。MCP 将相对缓存前缀按启动
目录转成绝对路径，再将设置传给虚拟环境检查、准备及重启进程，避免安装时切换目录
导致缓存位置改变。创建虚拟环境时先跳过 pip，再显式运行标准库 `ensurepip`，
避免 Python 3.10/3.11 的 `venv` 在隔离模式下运行 `ensurepip` 而忽略这些设置。
`IMPROVE_CACHE_DIR` 同样适用；
已有字节码缓存不会自动清理。

虚拟环境创建过程受文件锁保护，依赖验证后写入 `.improve-ready.json`。缓存键不包含插件版本：
Python 身份与依赖锁未变化时，升级直接复用现有环境。用户缓存不可用时，marketplace
安装会回退到各版本目录共同父级的 `.improve-cache/venvs/`；只有这两个共享位置都不可用
时才使用版本内的 `servers/.venv`。可通过 `IMPROVE_CACHE_DIR`、`IMPROVE_VENV_DIR` 或
`IMPROVE_PYTHON` 覆盖缓存根、虚拟环境或基础解释器。修改依赖时必须同步更新
`servers/requirements.lock` 与 `servers/pyproject.toml` 的精确版本。

旧版本已经创建的 `servers/.venv` 不会自动删除，以免破坏仍在运行的旧会话；确认旧版本
不再被宿主使用后，可随对应旧版本目录一起清理。

## 开发与验证

```bash
# 标准库单元测试：钩子、路径、记忆读写和缓存解析
python scripts/run_tests.py

# memory 工具集成测试；必要时创建 servers/.venv
python servers/test_tools.py

# stdio MCP 初始化、工具发现、写入与召回烟雾测试
servers/.venv/bin/python servers/test_mcp_protocol.py

# pi 与 DSH 扩展：真实 Python 钩子、MCP 写入与召回、项目隔离及生命周期
npm ci
npm test
```

`npm test` 包含真实 Python 进程的适配测试；若 npm 全局目录安装了 pi，
还会用其 SDK 验证 package、技能发现与工具调用。未安装时该项明确标记为跳过。
DSH 测试使用一个模拟的 DSH 上下文，验证原生工具、技能注册、启动上下文和两个记忆范围。
所有记忆读写测试使用临时项目，不调用模型 API。

仓库结构、编码约定、提交规范和发布版本同步要求见
[`AGENTS.md`](AGENTS.md)。Codex marketplace 位于
`codex-marketplace/.agents/plugins/marketplace.json`；Claude Code marketplace
位于 `.claude-plugin/marketplace.json`。
