/**
 * Claude Code Adapter Plugin — Reference Implementation
 *
 * Bridges PAI Universal to Claude Code's CLI runtime.
 * Demonstrates how to write a platform adapter.
 *
 * Usage:
 *   import { claudeCodePlugin } from './plugins/claude-code/index.ts';
 *   const pai = await createPAI(claudeCodePlugin(), workDir);
 */

import type {
  PAIPlugin, PAIAdapter, PAIContext, ToolAdapter, HookAdapter,
  AgentAdapter, AgentConfig, AgentResult, ConfigAdapter, SkillAdapter,
  HookEvent,
} from '../../src/types.ts';
import {
  BaseToolAdapter, BaseHookAdapter, BaseAgentAdapter,
  BaseConfigAdapter, BaseSkillAdapter,
} from '../../src/adapter.ts';

// ─── Claude Code Tool Adapter ──────────────────────────────────────────

class ClaudeCodeToolAdapter extends BaseToolAdapter {
  // Claude Code provides Read, Edit, Write, Bash, Grep, Glob natively.
  // The base implementation (Bun fs + shell commands) works directly.
  // Override only when Claude Code's tool protocol differs.
}

// ─── Claude Code Hook Adapter ──────────────────────────────────────────

class ClaudeCodeHookAdapter extends BaseHookAdapter {
  /**
   * Claude Code hooks run as subprocess scripts triggered by lifecycle events.
   * Map PAI hook events to Claude Code hook protocol:
   *   session:start → SessionStart
   *   session:end   → SessionEnd
   *   tool:pre      → PreToolUse
   *   tool:post     → PostToolUse
   *   output:stop   → Stop
   */
  mapToClaudeCodeEvent(event: HookEvent): string {
    const mapping: Record<string, string> = {
      'session:start': 'SessionStart',
      'session:end': 'SessionEnd',
      'tool:pre': 'PreToolUse',
      'tool:post': 'PostToolUse',
      'output:stop': 'Stop',
      'notification': 'Notification',
    };
    return mapping[event] ?? event;
  }

  generateHookConfig(): Record<string, unknown> {
    return {
      PreToolUse: [],
      PostToolUse: [],
      SessionStart: [],
      SessionEnd: [],
      Stop: [],
    };
  }
}

// ─── Claude Code Agent Adapter ─────────────────────────────────────────

class ClaudeCodeAgentAdapter extends BaseAgentAdapter {
  private context: PAIContext | null = null;

  override async dispatch(config: AgentConfig, task: string, context?: string): Promise<AgentResult> {
    // In Claude Code, agents are dispatched via the Agent tool.
    // The system prompt and tools are specified in .claude/agents/{name}.md
    const agentPrompt = [
      config.systemPrompt ?? '',
      '',
      '## Task',
      task,
    ];
    if (context) {
      agentPrompt.push('', '## Context', context);
    }

    return {
      output: `Agent ${config.name} dispatched. Task: ${task.slice(0, 100)}`,
      success: true,
      metadata: {
        agent: config.name,
        model: config.model,
        prompt: agentPrompt.join('\n'),
      },
    };
  }

  setContext(ctx: PAIContext): void {
    this.context = ctx;
  }
}

// ─── Claude Code Config Adapter ────────────────────────────────────────

class ClaudeCodeConfigAdapter extends BaseConfigAdapter {
  private settingsPath: string;

  constructor(settingsPath: string, initial: Record<string, unknown> = {}) {
    super(initial);
    this.settingsPath = settingsPath;
  }

  async loadSettings(): Promise<void> {
    try {
      const content = await Bun.file(this.settingsPath).text();
      const settings = JSON.parse(content);
      for (const [k, v] of Object.entries(settings)) {
        this.set(k, v);
      }
    } catch {
      // no settings file yet
    }
  }
}

// ─── Full Claude Code Adapter ──────────────────────────────────────────

class ClaudeCodeAdapter implements PAIAdapter {
  readonly name = 'claude-code';
  readonly version = '1.0.0';
  readonly description = 'Claude Code CLI adapter for PAI Universal';

  readonly tools: ToolAdapter;
  readonly hooks: HookAdapter;
  readonly agents: AgentAdapter;
  readonly config: ConfigAdapter;
  readonly skills: SkillAdapter;

  constructor(workDir: string) {
    this.tools = new ClaudeCodeToolAdapter();
    this.hooks = new ClaudeCodeHookAdapter();
    this.agents = new ClaudeCodeAgentAdapter();
    this.config = new ClaudeCodeConfigAdapter(`${workDir}/.claude/settings.json`);
    this.skills = new BaseSkillAdapter();
  }

  async init(context: PAIContext): Promise<void> {
    (this.agents as ClaudeCodeAgentAdapter).setContext(context);
    await (this.config as ClaudeCodeConfigAdapter).loadSettings();
  }
}

// ─── Plugin Factory ────────────────────────────────────────────────────

export function claudeCodePlugin(): PAIPlugin {
  return {
    name: 'claude-code',
    version: '1.0.0',
    description: 'Claude Code CLI adapter',

    async createAdapter(context: PAIContext): Promise<PAIAdapter> {
      const adapter = new ClaudeCodeAdapter(context.workDir);
      return adapter;
    },
  };
}
