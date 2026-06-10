/**
 * PAI Universal — Agent Loop
 *
 * Standalone Algorithm executor. PAI drives its own loop:
 * OBSERVE → THINK → PLAN → BUILD → EXECUTE → VERIFY → LEARN
 *
 * No external AI client needed — calls LLM API directly.
 *
 * Usage:
 *   bun run src/cli.ts agent "Build a CLI tool that..."
 *   bun run src/cli.ts agent --tier E3 "Redesign the auth system"
 */

import type {
  AlgorithmPhase, EffortTier, PAIContext, ISAState, MemoryEntry,
} from './types.ts';
import { EFFORT_TIERS } from './types.ts';
import type { InferenceAdapter, InferenceResult } from './tool-runtime.ts';
import type { PAICore } from './index.ts';
import { ISAManager } from './algorithm.ts';

export interface AgentLoopOptions {
  core: PAICore;
  inference: InferenceAdapter;
  context: PAIContext;
  task: string;
  tier: EffortTier;
  isaPath?: string;
  onPhaseChange?: (phase: AlgorithmPhase, output: string) => void;
  onToolCall?: (tool: string, input: unknown) => void;
}

interface PhaseResult {
  output: string;
  toolCalls: Array<{ name: string; input: unknown; result: string }>;
  nextPhase?: AlgorithmPhase;
  shouldStop?: boolean;
}

export class AgentLoop {
  private opts: AgentLoopOptions;
  private core: PAICore;
  private inference: InferenceAdapter;
  private context: PAIContext;
  private history: Array<{ role: string; content: string }> = [];
  private isa: ISAState | null = null;
  private iteration = 0;

  constructor(opts: AgentLoopOptions) {
    this.opts = opts;
    this.core = opts.core;
    this.inference = opts.inference;
    this.context = opts.context;
  }

  async run(): Promise<string> {
    const phases: AlgorithmPhase[] = ['observe', 'think', 'plan', 'build', 'execute', 'verify', 'learn'];
    let currentPhase: AlgorithmPhase = 'observe';

    // Start algorithm
    const state = await this.core.algorithm.start('algorithm', this.opts.tier, this.opts.isaPath);
    this.history.push({ role: 'system', content: this.buildSystemPrompt() });
    this.history.push({ role: 'user', content: this.opts.task });

    for (const phase of phases) {
      currentPhase = phase;
      this.opts.onPhaseChange?.(phase, '');

      const phaseResult = await this.executePhase(phase);

      this.opts.onPhaseChange?.(phase, phaseResult.output);

      if (phaseResult.shouldStop) {
        // PLAN phase → stop and ask for approval
        if (phase === 'plan') {
          return `## Plan Created\n\n${phaseResult.output}\n\n**Approval needed.** Re-run with --approve to proceed.`;
        }
        break;
      }

      // After PLAN, check if user wants to continue
      if (phase === 'plan') {
        const approved = this.opts.tier === 'E1' || process.env.PAI_AUTO_APPROVE === 'true';
        if (!approved) {
          return `## Plan\n\n${phaseResult.output}\n\n**Waiting for approval.** Set PAI_AUTO_APPROVE=true or use --approve.`;
        }
      }
    }

    // Extract learnings
    await this.core.algorithm.complete();

    const finalOutput = this.history
      .filter(m => m.role === 'assistant')
      .map(m => m.content)
      .join('\n\n');

    return finalOutput || 'Task completed.';
  }

  private async executePhase(phase: AlgorithmPhase): Promise<PhaseResult> {
    await this.core.algorithm.advancePhase(phase);
    this.iteration++;

    const phasePrompt = this.buildPhasePrompt(phase);
    this.history.push({ role: 'user', content: phasePrompt });

    const result = await this.inference.chat(this.history, {
      model: this.context.metadata?.model as string | undefined,
      temperature: phase === 'think' || phase === 'plan' ? 0.7 : 0.3,
      maxTokens: 4096,
    });

    this.history.push({ role: 'assistant', content: result.content });

    // Parse tool calls from response
    const toolCalls = this.extractToolCalls(result.content);
    for (const tc of toolCalls) {
      const toolResult = await this.executeToolCall(tc.name, tc.input);
      tc.result = toolResult;
      this.history.push({ role: 'user', content: `[Tool ${tc.name} result]: ${toolResult}` });
    }

    // Check if this phase needs user approval
    const shouldStop = phase === 'plan' && this.iteration <= 2;

    return {
      output: result.content,
      toolCalls,
      shouldStop,
    };
  }

  private buildSystemPrompt(): string {
    const da = this.context.identity.da;
    const tier = EFFORT_TIERS[this.opts.tier];

    return `You are ${da.name}, a Digital Assistant executing the PAI Algorithm.

## Your Personality
${da.personality}

## Current Run
- Task: ${this.opts.task}
- Tier: ${this.opts.tier} (${tier.timeBudget} budget, ${tier.iscFloor} ISC floor)
- Iteration: starting

## Algorithm Phases
You execute phases in order. Each phase has a specific purpose:

1. OBSERVE: Analyze the task. Identify what's needed. Load relevant context.
2. THINK: Deep analysis. Select thinking capabilities. Consider multiple angles.
3. PLAN: Create ISA with ISCs. Present the plan clearly. STOP and wait for approval.
4. BUILD: Implement the plan step by step. Each step maps to an ISC.
5. EXECUTE: Run verification against each ISC.
6. VERIFY: Confirm all ISCs pass. Report any failures.
7. LEARN: Extract learnings. What worked? What didn't? What would you do differently?

## Tool Calls
You can request tool execution by writing:
\`\`\`
TOOL: tool_name
INPUT: {"key": "value"}
\`\`\`

Available tools:
- pai_memory_search — search memory
- pai_memory_add — save to memory
- pai_skill_load — load a skill
- pai_isa_update — update ISA (add ISC, change status, log decision)
- pai_read_file — read a file
- pai_write_file — write a file
- pai_run_command — run a shell command
- pai_search — search codebase

## ISA Format
When creating an ISA, use this structure:
## Problem / ## Vision / ## Out of Scope / ## Principles / ## Constraints /
## Goal / ## Criteria (ISCs) / ## Test Strategy / ## Decisions / ## Verification

## Output Format
Start each response with the phase name in bold, then your analysis/output.
Be concise but thorough. First person. Direct.`;
  }

  private buildPhasePrompt(phase: AlgorithmPhase): string {
    const prompts: Record<AlgorithmPhase, string> = {
      observe: [
        '## OBSERVE',
        '',
        `Analyze this task: "${this.opts.task}"`,
        '',
        '1. What is the current state?',
        '2. What would the ideal state look like?',
        '3. What context do you need?',
        '4. Classify: mode, tier, complexity',
        '5. Search memory for related past work',
        '',
        'Use TOOL: pai_memory_search to find relevant past work.',
        'Output a clear OBSERVE summary.',
      ].join('\n'),

      think: [
        '## THINK',
        '',
        'Deep analysis phase.',
        '1. Select thinking capabilities (from: FirstPrinciples, SystemsThinking, RootCauseAnalysis, RedTeam, Council, Science, BeCreative, IterativeDepth)',
        '2. Apply them to the problem',
        '3. Consider multiple approaches',
        '4. Identify risks and constraints',
        '5. Propose the best approach with rationale',
      ].join('\n'),

      plan: [
        '## PLAN',
        '',
        'Create the ISA (Ideal State Articulation).',
        '1. Write the Problem, Vision, Goal sections',
        '2. Define ISCs with binary probes',
        `3. Minimum ${EFFORT_TIERS[this.opts.tier].iscFloor} ISCs for tier ${this.opts.tier}`,
        '4. List principles and constraints',
        '5. Present the plan clearly — then STOP for approval',
        '',
        'Use TOOL: pai_isa_update to create the ISA.',
      ].join('\n'),

      build: [
        '## BUILD',
        '',
        'Implement the plan. Execute each step.',
        '1. Work through ISCs in order',
        '2. For each ISC: implement → verify → next',
        '3. Log decisions in the ISA',
        '4. If you hit a blocker, document it and find an alternative',
        '',
        'Use TOOL: pai_write_file and pai_run_command as needed.',
      ].join('\n'),

      execute: [
        '## EXECUTE',
        '',
        'Run verification probes against every ISC.',
        '1. Go through each ISC',
        '2. Run the binary probe',
        '3. Report pass/fail for each',
        '',
        'Use TOOL: pai_run_command to execute probes.',
        'Use TOOL: pai_isa_update to update ISC status.',
      ].join('\n'),

      verify: [
        '## VERIFY',
        '',
        'Final verification. Confirm everything works.',
        '1. Re-check any failed ISCs',
        '2. Integration test if applicable',
        '3. Final summary: X/Y ISCs passing',
        '4. If all pass → done. If not → document what needs iteration.',
      ].join('\n'),

      learn: [
        '## LEARN',
        '',
        'Extract learnings from this run.',
        '1. What worked well?',
        '2. What would you do differently?',
        '3. Any patterns worth saving?',
        '4. Save learnings to memory',
        '',
        'Use TOOL: pai_memory_add to save learnings.',
      ].join('\n'),
    };

    return prompts[phase];
  }

  private extractToolCalls(content: string): Array<{ name: string; input: Record<string, unknown>; result: string }> {
    const calls: Array<{ name: string; input: Record<string, unknown>; result: string }> = [];
    const regex = /TOOL:\s*(\w+)\s*\nINPUT:\s*(\{[^}]*\})/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
      try {
        calls.push({
          name: match[1],
          input: JSON.parse(match[2]),
          result: '',
        });
      } catch {
        // malformed JSON, skip
      }
    }
    return calls;
  }

  private async executeToolCall(name: string, input: Record<string, unknown>): Promise<string> {
    this.opts.onToolCall?.(name, input);

    switch (name) {
      case 'pai_memory_search': {
        const results = await this.core.memory.search(input.query as string);
        return results.length > 0
          ? results.map(r => `[${r.tier}] ${r.title}: ${r.content.slice(0, 200)}`).join('\n')
          : 'No results found.';
      }

      case 'pai_memory_add': {
        const entry = await this.core.memory.add({
          tier: input.tier as any,
          type: (input.type as string) ?? 'note',
          title: input.title as string,
          content: input.content as string,
        });
        return `Saved: ${entry.id}`;
      }

      case 'pai_skill_load': {
        const skill = await this.core.skills.load(input.name as string);
        return skill ? JSON.stringify(skill, null, 2) : `Skill not found: ${input.name}`;
      }

      case 'pai_isa_update': {
        // ISA updates during agent loop are logged to history
        return `ISA update acknowledged: ${input.action}`;
      }

      case 'pai_read_file': {
        try {
          return await this.core.adapter.tools.readFile(input.path as string);
        } catch (e) {
          return `Error reading file: ${e}`;
        }
      }

      case 'pai_write_file': {
        try {
          await this.core.adapter.tools.writeFile(input.path as string, input.content as string);
          return `Written: ${input.path}`;
        } catch (e) {
          return `Error writing file: ${e}`;
        }
      }

      case 'pai_run_command': {
        const result = await this.core.adapter.tools.runCommand(input.command as string, {
          cwd: input.cwd as string | undefined,
        });
        return result.success
          ? result.stdout
          : `Exit ${result.exitCode}: ${result.stderr}`;
      }

      case 'pai_search': {
        const results = await this.core.adapter.tools.search(
          input.pattern as string,
          input.path as string | undefined,
        );
        return results.map(r => `${r.file}:${r.line}: ${r.text}`).join('\n');
      }

      default:
        return `Unknown tool: ${name}`;
    }
  }
}
