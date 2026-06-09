# Architecture

## Design Principles

1. **Ideas first, implementation second** — core concepts (Algorithm, ISA, Memory, Telos) are platform-agnostic data models and markdown
2. **Adapter layer isolates platform specifics** — every platform dependency goes through a typed interface
3. **Plugin-based extensibility** — new platforms are plugins, not forks
4. **Base implementations for everything** — override only what differs from the default

## Module Dependency Graph

```
index.ts (public API)
  ├── registry.ts          ← plugin registration
  ├── algorithm.ts         ← Algorithm engine + ISAManager
  ├── memory.ts            ← MemorySystem
  ├── identity.ts          ← IdentityManager
  ├── telos.ts             ← TelosManager
  ├── skill.ts             ← SkillManager
  ├── context-builder.ts   ← ContextBuilder (prompt assembly)
  ├── adapter.ts           ← base adapter classes
  └── types.ts             ← all type definitions
```

## Data Flow

```
1. Plugin registers with PAI Universal
2. createPAI() creates adapter via plugin
3. Adapter initializes with PAIContext
4. Managers (memory, identity, telos, skills) load data via adapter.tools
5. ContextBuilder assembles full prompt from loaded state
6. AI agent receives assembled context and operates
7. Hooks fire at lifecycle events (tool:pre, tool:post, etc.)
8. Memory system captures work output → learning → knowledge
```

## Adapter Contract

Each adapter implements five interfaces:

### ToolAdapter
Low-level operations. Base implementation uses Bun fs + shell commands (rg, fd).
Override when the target platform has native equivalents.

### HookAdapter
Event system. Base is in-memory EventEmitter-style.
Override to map to platform-specific hook mechanisms (Claude Code settings.json hooks, webhooks, etc.).

### AgentAdapter
Agent dispatch. Base throws — **must override `dispatch()`**.
The platform determines how agents run (subprocess, API call, in-process).

### ConfigAdapter
Key-value store. Base is in-memory Map.
Override to read platform-specific config files.

### SkillAdapter
Skill registry. Base is in-memory Map.
Override to load skills from platform-specific locations.

## Template System

Templates live in `templates/` and are platform-agnostic markdown:

- **algorithm/** — the Algorithm definition (currently v6.3.0)
- **isa/** — ISA format specification
- **identity/** — Principal and DA identity templates
- **telos/** — Mission, goals, challenges, etc.
- **memory/** — Memory system structure
- **prompts/** — System prompt and mode templates
- **config/** — Default configuration

Templates are loaded at runtime by the managers and assembled into context by `ContextBuilder`.

## File Layout Convention

A PAI workspace follows this structure:

```
workspace/
├── data/
│   ├── identity/
│   │   ├── principal.md
│   │   └── da.md
│   ├── telos/
│   │   ├── MISSION.md
│   │   ├── GOALS.md
│   │   └── ...
│   ├── memory/
│   │   ├── WORK/
│   │   ├── LEARNING/
│   │   └── KNOWLEDGE/
│   ├── algorithm/
│   │   ├── LATEST
│   │   └── v6.3.0.md
│   └── skills/
│       └── (skill directories)/
└── ISA.md (if working on a persistent project)
```
