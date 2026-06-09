/**
 * PAI Universal — Base Adapter Implementations
 *
 * Provides default implementations for all adapter interfaces.
 * Platform plugins override only what they need.
 */

import type {
  PAIAdapter, ToolAdapter, HookAdapter, AgentAdapter, ConfigAdapter, SkillAdapter,
  PAIContext, HookEvent, HookHandler, HookContext, HookResult, HookAction,
  AgentConfig, AgentResult, DirEntry, CommandResult, SearchResult,
  SkillDefinition, SkillInput, SkillOutput, ToolHandler,
} from './types.ts';

// ─── Base Tool Adapter ─────────────────────────────────────────────────

export class BaseToolAdapter implements ToolAdapter {
  protected customTools = new Map<string, ToolHandler>();

  async readFile(path: string): Promise<string> {
    return Bun.file(path).text();
  }

  async writeFile(path: string, content: string): Promise<void> {
    await Bun.write(path, content);
  }

  async editFile(path: string, edits: Array<{ oldText: string; newText: string }>): Promise<void> {
    let content = await this.readFile(path);
    for (const { oldText, newText } of edits) {
      content = content.replace(oldText, newText);
    }
    await this.writeFile(path, content);
  }

  async deleteFile(path: string): Promise<void> {
    const { unlink } = await import('fs/promises');
    await unlink(path);
  }

  async fileExists(path: string): Promise<boolean> {
    return await Bun.file(path).exists();
  }

  async listDir(path: string): Promise<DirEntry[]> {
    const { readdir, stat } = await import('fs/promises');
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map(e => ({
      name: e.name,
      path: `${path}/${e.name}`,
      isDirectory: e.isDirectory(),
    }));
  }

  async runCommand(cmd: string, options?: Record<string, unknown>): Promise<CommandResult> {
    const proc = Bun.spawn(['sh', '-c', cmd], {
      cwd: options?.cwd as string | undefined,
      env: options?.env as Record<string, string> | undefined,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;
    return { stdout, stderr, exitCode, success: exitCode === 0 };
  }

  async search(pattern: string, path?: string): Promise<SearchResult[]> {
    const base = path ?? '.';
    const proc = Bun.spawn([
      'rg', '--line-number', '--no-heading', '--color', 'never',
      '--max-count', '50', pattern, base,
    ], { stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(proc.stdout).text();
    return output.trim().split('\n').filter(Boolean).map(line => {
      const [file, ln, ...rest] = line.split(':');
      return { file, line: parseInt(ln, 10), text: rest.join(':') };
    });
  }

  async glob(pattern: string, path?: string): Promise<string[]> {
    const base = path ?? '.';
    const proc = Bun.spawn(['fd', '--type', 'f', pattern, base], {
      stdout: 'pipe', stderr: 'pipe',
    });
    const output = await new Response(proc.stdout).text();
    return output.trim().split('\n').filter(Boolean);
  }

  async fetch(url: string, options?: Record<string, unknown>): Promise<string> {
    const resp = await fetch(url, {
      method: (options?.method as string) ?? 'GET',
      headers: options?.headers as Record<string, string> | undefined,
      body: options?.body as string | undefined,
    });
    return resp.text();
  }

  registerTool(name: string, handler: ToolHandler): void {
    this.customTools.set(name, handler);
  }

  async callTool(name: string, input: unknown): Promise<unknown> {
    const handler = this.customTools.get(name);
    if (!handler) throw new Error(`Tool not registered: ${name}`);
    return handler(input);
  }
}

// ─── Base Hook Adapter ─────────────────────────────────────────────────

export class BaseHookAdapter implements HookAdapter {
  protected handlers = new Map<string, Set<HookHandler>>();

  on(event: HookEvent, handler: HookHandler): void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
  }

  once(event: HookEvent, handler: HookHandler): void {
    const wrapper: HookHandler = async (ctx) => {
      this.off(event, wrapper);
      return handler(ctx);
    };
    this.on(event, wrapper);
  }

  off(event: HookEvent, handler: HookHandler): void {
    this.handlers.get(event)?.delete(handler);
  }

  async emit(event: HookEvent, ctx: HookContext): Promise<HookResult[]> {
    const handlers = this.handlers.get(event);
    if (!handlers || handlers.size === 0) return [{ type: 'passthrough' }];

    const results: HookResult[] = [];
    for (const handler of handlers) {
      const result = await handler(ctx);
      if (result) {
        results.push(result);
        if (result.type === 'deny') break; // deny short-circuits
      }
    }
    return results.length > 0 ? results : [{ type: 'passthrough' }];
  }

  removeAllListeners(event?: HookEvent): void {
    if (event) {
      this.handlers.delete(event);
    } else {
      this.handlers.clear();
    }
  }
}

// ─── Base Agent Adapter ────────────────────────────────────────────────

export class BaseAgentAdapter implements AgentAdapter {
  protected registry = new Map<string, AgentConfig>();

  async dispatch(config: AgentConfig, task: string, context?: string): Promise<AgentResult> {
    throw new Error(
      `AgentAdapter.dispatch not implemented. Platform plugin must override. ` +
      `Agent: ${config.name}, Task: ${task.slice(0, 100)}`
    );
  }

  list(): AgentConfig[] {
    return Array.from(this.registry.values());
  }

  register(config: AgentConfig): void {
    this.registry.set(config.name, config);
  }

  unregister(name: string): void {
    this.registry.delete(name);
  }
}

// ─── Base Config Adapter ───────────────────────────────────────────────

export class BaseConfigAdapter implements ConfigAdapter {
  protected store: Record<string, unknown>;
  protected watchers = new Map<string, Set<(value: unknown) => void>>();

  constructor(initial: Record<string, unknown> = {}) {
    this.store = { ...initial };
  }

  get<T = unknown>(key: string, defaultValue?: T): T {
    return (this.store[key] as T) ?? defaultValue as T;
  }

  set(key: string, value: unknown): void {
    this.store[key] = value;
    this.watchers.get(key)?.forEach(cb => cb(value));
  }

  has(key: string): boolean {
    return key in this.store;
  }

  delete(key: string): void {
    delete this.store[key];
  }

  getAll(): Record<string, unknown> {
    return { ...this.store };
  }

  onChange(key: string, callback: (value: unknown) => void): () => void {
    if (!this.watchers.has(key)) this.watchers.set(key, new Set());
    this.watchers.get(key)!.add(callback);
    return () => this.watchers.get(key)?.delete(callback);
  }
}

// ─── Base Skill Adapter ────────────────────────────────────────────────

export class BaseSkillAdapter implements SkillAdapter {
  protected registry = new Map<string, SkillDefinition>();

  async load(name: string): Promise<SkillDefinition> {
    const skill = this.registry.get(name);
    if (!skill) throw new Error(`Skill not found: ${name}`);
    return skill;
  }

  async execute(name: string, workflow: string, input?: SkillInput): Promise<SkillOutput> {
    const skill = await this.load(name);
    const wf = skill.workflows[workflow];
    if (!wf) throw new Error(`Workflow "${workflow}" not found in skill "${name}"`);
    return {
      success: true,
      content: `Executed workflow "${workflow}" from skill "${name}"`,
      metadata: { steps: wf.steps, input },
    };
  }

  list(): SkillDefinition[] {
    return Array.from(this.registry.values());
  }

  register(definition: SkillDefinition): void {
    this.registry.set(definition.name, definition);
  }
}

// ─── Compose a Full Adapter ────────────────────────────────────────────

export abstract class BasePAIAdapter implements PAIAdapter {
  abstract readonly name: string;
  abstract readonly version: string;
  abstract readonly description: string;

  readonly tools: ToolAdapter;
  readonly hooks: HookAdapter;
  readonly agents: AgentAdapter;
  readonly config: ConfigAdapter;
  readonly skills: SkillAdapter;

  constructor(overrides?: Partial<AdapterParts>) {
    this.tools = overrides?.tools ?? new BaseToolAdapter();
    this.hooks = overrides?.hooks ?? new BaseHookAdapter();
    this.agents = overrides?.agents ?? new BaseAgentAdapter();
    this.config = overrides?.config ?? new BaseConfigAdapter();
    this.skills = overrides?.skills ?? new BaseSkillAdapter();
  }

  async init(_context: PAIContext): Promise<void> {}
}

interface AdapterParts {
  tools: ToolAdapter;
  hooks: HookAdapter;
  agents: AgentAdapter;
  config: ConfigAdapter;
  skills: SkillAdapter;
}
