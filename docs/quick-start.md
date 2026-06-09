# Quick Start

## 1. Install

```bash
cd ~/ToolBox/pai-universal
bun install
```

## 2. Initialize a Workspace

```bash
mkdir -p my-workspace/data/{identity,telos,memory/{WORK,LEARNING,KNOWLEDGE},algorithm,skills}
cp -r templates/identity/* my-workspace/data/identity/
cp -r templates/telos/* my-workspace/data/telos/
cp -r templates/algorithm/* my-workspace/data/algorithm/
```

## 3. Personalize

Edit `my-workspace/data/identity/principal.md` — fill in your name, timezone, career, worldview.

Edit `my-workspace/data/identity/da.md` — name your DA, define personality and writing style.

Edit `my-workspace/data/telos/MISSION.md` — your durable north stars.

## 4. Use with an Adapter

```typescript
import { createPAI } from './src/index.ts';
import { claudeCodePlugin } from './plugins/claude-code/index.ts';

// Initialize PAI with Claude Code adapter
const pai = await createPAI(claudeCodePlugin(), './my-workspace');

// The context builder assembles your full state into a prompt
const ctx = await pai.context.build({
  identity: {
    principal: await pai.identity.loadPrincipal(),
    da: await pai.identity.loadDA(),
  },
  telos: await pai.telos.load(),
  memory: await pai.memory.loadAll(),
  workDir: './my-workspace',
  sessionId: crypto.randomUUID(),
  adapterName: 'claude-code',
});

// ctx.full contains the assembled prompt — pass it to any AI
console.log(ctx.full);
```

## 5. Write Your Own Adapter

See [plugins/README.md](../plugins/README.md) for the full guide.

Minimum viable adapter:

```typescript
import { BasePAIAdapter } from 'pai-universal';

class MyAdapter extends BasePAIAdapter {
  name = 'my-ai';
  version = '1.0.0';
  description = 'My AI platform';
}

export const myPlugin = () => ({
  name: 'my-ai',
  version: '1.0.0',
  createAdapter: async () => new MyAdapter(),
});
```
