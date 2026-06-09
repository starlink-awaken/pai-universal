/**
 * PAI Universal — Tool Runtime
 *
 * Provides a sandboxed execution environment for skill .ts tools.
 * Decouples hardcoded Claude Code paths and APIs into portable abstractions.
 */

import { join, resolve } from 'path';
import type { PAIAdapter } from './types.ts';

// ─── Inference Adapter ─────────────────────────────────────────────────

export interface InferenceAdapter {
  /**
   * Run inference against any LLM provider.
   * Abstracts Claude Code's Inference.ts into a portable interface.
   */
  chat(messages: Array<{ role: string; content: string }>, options?: InferenceOptions): Promise<InferenceResult>;

  /**
   * Quick single-turn inference (convenience).
   */
  prompt(system: string, user: string, options?: InferenceOptions): Promise<string>;
}

export interface InferenceOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
}

export interface InferenceResult {
  content: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
  success: boolean;
  error?: string;
}

// ─── Default Inference (OpenAI-compatible API) ──────────────────────────

export class OpenAIInferenceAdapter implements InferenceAdapter {
  private baseUrl: string;
  private apiKey: string;
  private defaultModel: string;

  constructor(baseUrl: string, apiKey: string, defaultModel = 'gpt-4o') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.apiKey = apiKey;
    this.defaultModel = defaultModel;
  }

  async chat(messages: Array<{ role: string; content: string }>, options?: InferenceOptions): Promise<InferenceResult> {
    try {
      const resp = await fetch(`${this.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: options?.model ?? this.defaultModel,
          messages,
          temperature: options?.temperature ?? 0.7,
          max_tokens: options?.maxTokens ?? 4096,
          ...(options?.json ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      const data = await resp.json() as any;
      if (!resp.ok) {
        return { content: '', model: this.defaultModel, success: false, error: data.error?.message ?? `HTTP ${resp.status}` };
      }

      return {
        content: data.choices?.[0]?.message?.content ?? '',
        model: data.model ?? this.defaultModel,
        usage: data.usage ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens } : undefined,
        success: true,
      };
    } catch (err) {
      return { content: '', model: this.defaultModel, success: false, error: String(err) };
    }
  }

  async prompt(system: string, user: string, options?: InferenceOptions): Promise<string> {
    const result = await this.chat([
      { role: 'system', content: system },
      { role: 'user', content: user },
    ], options);
    if (!result.success) throw new Error(`Inference failed: ${result.error}`);
    return result.content;
  }
}

// ─── Tool Registration ─────────────────────────────────────────────────

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutput>;
}

export interface ToolContext {
  adapter: PAIAdapter;
  inference: InferenceAdapter;
  resolvePath: (path: string) => string;
  workDir: string;
  env: Record<string, string>;
}

export interface ToolOutput {
  content: string;
  isError?: boolean;
  metadata?: Record<string, unknown>;
}

// ─── Tool Runtime ──────────────────────────────────────────────────────

export class ToolRuntime {
  private tools = new Map<string, ToolDefinition>();
  private adapter: PAIAdapter;
  private inference: InferenceAdapter;
  private workDir: string;
  private paiDir: string;

  constructor(opts: {
    adapter: PAIAdapter;
    inference: InferenceAdapter;
    workDir: string;
    paiDir: string;
  }) {
    this.adapter = opts.adapter;
    this.inference = opts.inference;
    this.workDir = resolve(opts.workDir);
    this.paiDir = resolve(opts.paiDir);
  }

  /**
   * Resolve a path that may contain Claude Code-specific references
   * to the universal PAI workspace layout.
   *
   * ~/.claude/skills/X → {paiDir}/skills/X
   * ~/.claude/PAI/X    → {paiDir}/X
   * ~/.claude/agents/X → {paiDir}/agents/X
   * relative paths     → resolved against workDir
   */
  resolvePath(inputPath: string): string {
    const home = process.env.HOME ?? '~';

    // ~/.claude/skills/... → {paiDir}/skills/...
    if (inputPath.includes(`${home}/.claude/skills`) || inputPath.includes('~/.claude/skills')) {
      return inputPath
        .replace(`${home}/.claude/skills`, join(this.paiDir, 'skills'))
        .replace('~/.claude/skills', join(this.paiDir, 'skills'));
    }

    // ~/.claude/PAI/... → {paiDir}/...
    if (inputPath.includes(`${home}/.claude/PAI`) || inputPath.includes('~/.claude/PAI')) {
      return inputPath
        .replace(`${home}/.claude/PAI`, this.paiDir)
        .replace('~/.claude/PAI', this.paiDir);
    }

    // ~/.claude/agents/... → {paiDir}/agents/...
    if (inputPath.includes(`${home}/.claude/agents`) || inputPath.includes('~/.claude/agents')) {
      return inputPath
        .replace(`${home}/.claude/agents`, join(this.paiDir, 'agents'))
        .replace('~/.claude/agents', join(this.paiDir, 'agents'));
    }

    // ~/.claude/... → {paiDir}/...
    if (inputPath.includes(`${home}/.claude/`) || inputPath.includes('~/.claude/')) {
      return inputPath
        .replace(`${home}/.claude`, this.paiDir)
        .replace('~/.claude', this.paiDir);
    }

    // PAI_DIR env var references
    if (inputPath.startsWith('$PAI_DIR/') || inputPath.startsWith('${PAI_DIR}/')) {
      return inputPath.replace(/^\$\{?PAI_DIR\}?\/?/, `${this.paiDir}/`);
    }

    // Absolute paths stay as-is
    if (inputPath.startsWith('/')) return inputPath;

    // Relative paths resolve against workDir
    return resolve(this.workDir, inputPath);
  }

  /**
   * Register a tool definition.
   */
  register(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  /**
   * Execute a registered tool by name.
   */
  async execute(name: string, input: Record<string, unknown>): Promise<ToolOutput> {
    const tool = this.tools.get(name);
    if (!tool) {
      return { content: `Tool not found: ${name}`, isError: true };
    }

    const ctx: ToolContext = {
      adapter: this.adapter,
      inference: this.inference,
      resolvePath: (p: string) => this.resolvePath(p),
      workDir: this.workDir,
      env: { ...process.env as Record<string, string>, PAI_DIR: this.paiDir },
    };

    try {
      return await tool.handler(input, ctx);
    } catch (err) {
      return { content: `Tool execution error: ${err}`, isError: true };
    }
  }

  /**
   * List all registered tools with their schemas.
   */
  list(): Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> {
    return Array.from(this.tools.values()).map(t => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
    }));
  }

  /**
   * Build a ToolContext for external use (e.g., MCP server).
   */
  getToolContext(): ToolContext {
    return {
      adapter: this.adapter,
      inference: this.inference,
      resolvePath: (p: string) => this.resolvePath(p),
      workDir: this.workDir,
      env: { ...process.env as Record<string, string>, PAI_DIR: this.paiDir },
    };
  }
}
