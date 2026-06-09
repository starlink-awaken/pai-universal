# Integration Guide — Connecting AI Clients to PAI

PAI Universal 通过 **MCP 协议**暴露服务，任何 MCP 兼容的 AI 客户端都可以直接使用。

## 架构

```
AI Client (Claude Code / Cursor / Windsurf / Gemini CLI / ...)
    │ MCP protocol (stdio / SSE)
    ▼
PAI MCP Server
    ├── Resources (AI 读取状态)
    │     pai://context, pai://identity, pai://telos, pai://memory, ...
    ├── Tools (AI 调用操作)
    │     pai_context, pai_memory_add, pai_algorithm, pai_skill, ...
    └── Tool Runtime (执行 .ts 工具脚本)
          ├── resolvePath() — 替换 ~/.claude 硬编码
          ├── inference()   — 抽象 LLM 调用
          └── exec()        — 安全执行工具
```

## 快速启动

### 1. 初始化工作区

```bash
cd ~/ToolBox/pai-universal
bun run cli init ~/my-pai
```

这会创建以下结构并复制模板：
```
~/my-pai/
└── data/
    ├── identity/    (principal.md, da.md)
    ├── telos/       (MISSION.md, GOALS.md, ...)
    ├── memory/      (WORK/, LEARNING/, KNOWLEDGE/)
    ├── algorithm/   (LATEST, v6.3.0.md)
    └── skills/
```

### 2. 个性化

编辑 `data/identity/principal.md` 填入你的信息，编辑 `data/identity/da.md` 定义你的 DA。

### 3. 启动 MCP Server

```bash
bun run mcp --workdir ~/my-pai
```

## 客户端配置

### Claude Code

在 `~/.claude/settings.json` 或项目的 `.claude/settings.json` 中添加：

```json
{
  "mcpServers": {
    "pai": {
      "command": "bun",
      "args": ["run", "/Users/xiamingxing/ToolBox/pai-universal/src/cli.ts", "mcp"],
      "env": {
        "OPENAI_API_KEY": "your-key",
        "OPENAI_BASE_URL": "https://api.openai.com"
      }
    }
  }
}
```

启动 Claude Code 后，PAI 的 tools 和 resources 自动可用。

### Cursor

在 Cursor 设置 → MCP 中添加：

```json
{
  "mcpServers": {
    "pai": {
      "command": "bun",
      "args": ["run", "/path/to/pai-universal/src/cli.ts", "mcp"]
    }
  }
}
```

### Windsurf / 其他 MCP 客户端

配置方式类似，指定 `bun run src/cli.ts mcp` 作为 MCP server 命令即可。

### 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `OPENAI_API_KEY` | LLM API 密钥 | - |
| `OPENAI_BASE_URL` | API 基础 URL | https://api.openai.com |
| `PAI_DIR` | PAI 数据目录 | ./workspace/data |

支持任何 OpenAI 兼容 API（Anthropic via proxy、Ollama、vLLM、LiteLLM 等）。

## 可用 Resources

AI 客户端可以读取这些资源获取 PAI 状态：

| Resource | 说明 |
|----------|------|
| `pai://context` | 完整上下文（身份+目标+记忆+算法+ISA） |
| `pai://identity` | 用户和 DA 身份 |
| `pai://telos` | 人生目标和策略 |
| `pai://memory` | 记忆系统状态 |
| `pai://algorithm` | 当前算法运行状态 |
| `pai://skills` | 可用技能列表 |
| `pai://skill/{name}` | 单个技能详情 |

## 可用 Tools

AI 客户端可以调用这些工具执行操作：

| Tool | 说明 |
|------|------|
| `pai_context` | 构建/刷新完整上下文 |
| `pai_memory_add` | 添加记忆条目（指定 tier） |
| `pai_memory_search` | 跨层级搜索记忆 |
| `pai_algorithm` | 启动/推进/完成算法 |
| `pai_skill` | 列出/加载/执行技能 |
| `pai_isa_update` | 更新 ISA（添加 ISC、更新状态、记录决策） |
| `pai_tool_exec` | 执行已注册的 .ts 工具 |

## 使用 SDK（编程方式）

```typescript
import { createPAI, ToolRuntime, OpenAIInferenceAdapter } from 'pai-universal';

// 初始化
const core = await createPAI(standalonePlugin, './my-workspace');
const inference = new OpenAIInferenceAdapter('https://api.openai.com', 'key');
const runtime = new ToolRuntime({ adapter: core.adapter, inference, workDir: './my-workspace', paiDir: './my-workspace/data' });

// 读取上下文
const identity = await core.identity.loadPrincipal();
const telos = await core.telos.load();
const memory = await core.memory.loadAll();

// 构建完整 prompt
const context = core.context.build({ identity: { principal, da }, telos, memory, ... });
console.log(context.full); // 传给任何 LLM
```

## Skill .ts 工具适配

原始 PAI skill 中的 .ts 工具引用了 `~/.claude/` 路径和 `Inference.ts`。Tool Runtime 提供了解决方案：

### 路径解耦

```typescript
// 原始 (Claude Code 依赖)
const path = `${HOME}/.claude/skills/Art/Tools/data.json`;

// 通用 (通过 Tool Runtime)
const path = ctx.resolvePath('~/.claude/skills/Art/Tools/data.json');
// → 自动映射到 {paiDir}/skills/Art/Tools/data.json
```

### 推理解耦

```typescript
// 原始 (Claude Code Inference.ts)
import { inference } from "../../../PAI/TOOLS/Inference.ts";
const result = await inference("fast", prompt);

// 通用 (通过 Tool Runtime)
const result = await ctx.inference.chat([
  { role: "system", content: "You are..." },
  { role: "user", content: prompt },
], { model: "gpt-4o" });
```

### 注册自定义工具

```typescript
runtime.register({
  name: 'my_custom_tool',
  description: 'Does something useful',
  inputSchema: {
    type: 'object',
    properties: {
      input: { type: 'string', description: 'Input text' },
    },
    required: ['input'],
  },
  handler: async (input, ctx) => {
    const resolved = ctx.resolvePath(input.path);
    const content = await ctx.adapter.tools.readFile(resolved);
    return { content };
  },
});
```

注册后工具自动通过 MCP `pai_tool_exec` 暴露给所有 AI 客户端。
