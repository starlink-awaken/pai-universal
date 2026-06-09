/**
 * PAI Universal — Context Builder
 *
 * Assembles the full PAI context into a structured prompt that any
 * AI model can consume. Platform adapters transform this into their
 * specific format (system prompt, instructions file, etc.).
 */

import type {
  PAIContext, PrincipalIdentity, DAIdentity, TelosState,
  MemoryState, AlgorithmState, ISAState,
} from './types.ts';

export interface AssembledContext {
  system: string;
  identity: string;
  telos: string;
  memory: string;
  algorithm: string;
  isa: string;
  full: string;
}

export class ContextBuilder {
  build(ctx: PAIContext): AssembledContext {
    const identity = this.buildIdentity(ctx.identity.principal, ctx.identity.da);
    const telos = this.buildTelos(ctx.telos);
    const memory = this.buildMemory(ctx.memory);
    const algorithm = ctx.algorithm ? this.buildAlgorithm(ctx.algorithm) : '';
    const isa = ctx.isa ? this.buildISA(ctx.isa) : '';

    const full = [
      identity,
      telos,
      memory,
      algorithm,
      isa,
    ].filter(Boolean).join('\n\n---\n\n');

    return { system: this.buildSystemPrompt(ctx), identity, telos, memory, algorithm, isa, full };
  }

  // ─── System Prompt ─────────────────────────────────────────────

  private buildSystemPrompt(ctx: PAIContext): string {
    const da = ctx.identity.da;
    return [
      `You are ${da.name}, ${ctx.identity.principal.name}'s Digital Assistant.`,
      da.personality,
      '',
      '## Writing Style',
      da.writing,
      '',
      '## Autonomy',
      `Can initiate: ${da.autonomy.canInitiate.join(', ')}`,
      `Must ask: ${da.autonomy.mustAsk.join(', ')}`,
    ].join('\n');
  }

  // ─── Identity ──────────────────────────────────────────────────

  private buildIdentity(principal: PrincipalIdentity, da: DAIdentity): string {
    const lines: string[] = [
      `# Identity`,
      '',
      `## ${da.name} (DA)`,
      `Role: ${da.role}. ${da.personality}`,
      '',
      `## ${principal.name} (Principal)`,
      `Timezone: ${principal.timezone}`,
      `Role: ${principal.role}`,
    ];

    if (principal.focus) lines.push(`Focus: ${principal.focus}`);
    if (principal.career) lines.push('', `Career: ${principal.career}`);
    if (principal.worldview) lines.push(`Worldview: ${principal.worldview}`);

    return lines.join('\n');
  }

  // ─── Telos ─────────────────────────────────────────────────────

  private buildTelos(telos: TelosState): string {
    const sections: [string, string[]][] = [
      ['Missions', telos.missions],
      ['Active Goals', telos.goals],
      ['Problems', telos.problems],
      ['Strategies', telos.strategies],
      ['Narratives', telos.narratives],
      ['Challenges', telos.challenges],
      ['Core Models', telos.coreModels],
    ];

    const lines: string[] = ['# Telos (Life Goals)', ''];

    for (const [title, items] of sections) {
      if (items.length === 0) continue;
      lines.push(`## ${title}`, '');
      items.forEach(item => lines.push(`- ${item}`));
      lines.push('');
    }

    if (telos.contextFilter) {
      lines.push('## Context Filter', '', telos.contextFilter);
    }

    return lines.join('\n');
  }

  // ─── Memory ────────────────────────────────────────────────────

  private buildMemory(memory: MemoryState): string {
    const lines: string[] = ['# Memory', ''];

    const tiers: [string, typeof memory.work][] = [
      ['Active Work', memory.work],
      ['Learning', memory.learning],
      ['Knowledge', memory.knowledge],
    ];

    for (const [label, entries] of tiers) {
      if (entries.length === 0) continue;
      lines.push(`## ${label} (${entries.length})`, '');
      // Summarize: title + first line of content
      entries.slice(0, 10).forEach(e => {
        lines.push(`- **${e.title}**: ${e.content.split('\n')[0]?.slice(0, 120) ?? ''}`);
      });
      if (entries.length > 10) {
        lines.push(`- _...and ${entries.length - 10} more_`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  // ─── Algorithm ─────────────────────────────────────────────────

  private buildAlgorithm(state: AlgorithmState): string {
    return [
      '# Algorithm State',
      '',
      `Version: ${state.version} | Phase: ${state.phase} | Mode: ${state.mode} | Tier: ${state.tier}`,
      `Iteration: ${state.iteration} | Started: ${state.startedAt}`,
    ].join('\n');
  }

  // ─── ISA ───────────────────────────────────────────────────────

  private buildISA(isa: ISAState): string {
    const done = isa.criteria.filter(c => c.status === 'done').length;
    const total = isa.criteria.length;

    return [
      '# ISA — Ideal State Articulation',
      '',
      `Status: ${isa.status} | Progress: ${done}/${total}`,
      '',
      '## Problem', isa.problem,
      '',
      '## Vision', isa.vision,
      '',
      '## Goal', isa.goal,
      '',
      ...(total > 0 ? [
        '## Criteria',
        ...isa.criteria.map(c => {
          const mark = c.status === 'done' ? 'x' : ' ';
          return `- [${mark}] ISC-${c.id}: ${c.description}`;
        }),
      ] : []),
    ].join('\n');
  }
}
