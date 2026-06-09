# Plugin Development Guide

PAI Universal uses a plugin system to bridge the framework to different AI platforms.

## Quick Start

A plugin is a factory function that returns a `PAIPlugin`:

```typescript
import type { PAIPlugin, PAIAdapter, PAIContext } from 'pai-universal';
import { BasePAIAdapter, BaseToolAdapter, BaseHookAdapter } from 'pai-universal';

class MyAdapter extends BasePAIAdapter {
  readonly name = 'my-platform';
  readonly version = '1.0.0';
  readonly description = 'My platform adapter';
}

export function myPlugin(): PAIPlugin {
  return {
    name: 'my-platform',
    version: '1.0.0',
    description: 'Adapter for My Platform',

    async createAdapter(context: PAIContext): Promise<PAIAdapter> {
      return new MyAdapter();
    },
  };
}
```

## Adapter Interfaces

### ToolAdapter

File operations and command execution. Override what you need — base implementation uses Bun fs + shell commands.

```typescript
class MyToolAdapter extends BaseToolAdapter {
  // readFile, writeFile, editFile, deleteFile, fileExists,
  // listDir, runCommand, search, glob, fetch
  // Override methods that differ on your platform
}
```

### HookAdapter

Lifecycle event system. Map PAI events to your platform's hook mechanism.

PAI events:
- `session:start` / `session:end` — session lifecycle
- `tool:pre` / `tool:post` — before/after tool execution
- `agent:start` / `agent:stop` — agent lifecycle
- `output:stop` — AI stops generating
- `notification` — system notifications

```typescript
class MyHookAdapter extends BaseHookAdapter {
  // on(), once(), off(), emit() — base implementation is in-memory
  // Override to connect to platform-specific hook system
}
```

### AgentAdapter

Agent dispatch and management. **Must override `dispatch()`** — base throws by design.

```typescript
class MyAgentAdapter extends BaseAgentAdapter {
  override async dispatch(config, task, context?): Promise<AgentResult> {
    // Call your platform's agent/subagent API
    const result = await myPlatform.runAgent({
      model: config.model,
      system: config.systemPrompt,
      prompt: task,
      tools: config.allowedTools,
    });
    return { output: result.text, success: true, duration: result.ms };
  }
}
```

### ConfigAdapter

Key-value configuration. Base implementation is in-memory.

### SkillAdapter

Skill loading and execution. Base implementation manages an in-memory registry.

## Usage

```typescript
import { createPAI } from 'pai-universal';
import { myPlugin } from './my-plugin/index.ts';

const pai = await createPAI(myPlugin(), './my-workspace');

// Access core systems
const state = pai.algorithm.getState();
const memory = await pai.memory.loadAll();
const context = pai.context.build(fullContext);
```

## Built-in Plugins

- `plugins/claude-code/` — Claude Code CLI adapter
