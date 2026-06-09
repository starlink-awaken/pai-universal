/**
 * PAI Universal — Algorithm Engine
 *
 * The universal task engine: Current State → Ideal State via verifiable iteration (ISC).
 * Platform-agnostic — delegates tool execution to the active adapter.
 */

import type {
  PAIAdapter, AlgorithmState, AlgorithmPhase, AlgorithmMode,
  EffortTier, EffortConfig, ISAState, ISC, ISCStatus, PAIContext,
} from './types.ts';
import { EFFORT_TIERS } from './types.ts';

export class AlgorithmEngine {
  private adapter: PAIAdapter;
  private state: AlgorithmState | null = null;

  constructor(adapter: PAIAdapter) {
    this.adapter = adapter;
  }

  async start(
    mode: AlgorithmMode,
    tier: EffortTier,
    isaPath?: string,
  ): Promise<AlgorithmState> {
    const version = await this.loadVersion();

    this.state = {
      version,
      phase: 'observe',
      mode,
      tier,
      iteration: 0,
      isaPath,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await this.adapter.hooks.emit('session:start', {
      event: 'session:start',
      sessionId: crypto.randomUUID(),
      timestamp: Date.now(),
      metadata: { algorithm: this.state },
    });

    return { ...this.state };
  }

  getState(): AlgorithmState | null {
    return this.state ? { ...this.state } : null;
  }

  getEffortConfig(): EffortConfig {
    const tier = this.state?.tier ?? 'E1';
    return EFFORT_TIERS[tier];
  }

  async advancePhase(phase: AlgorithmPhase): Promise<void> {
    if (!this.state) throw new Error('Algorithm not started');
    this.state.phase = phase;
    this.state.updatedAt = new Date().toISOString();
  }

  async nextIteration(): Promise<number> {
    if (!this.state) throw new Error('Algorithm not started');
    this.state.iteration++;
    this.state.updatedAt = new Date().toISOString();
    return this.state.iteration;
  }

  async complete(): Promise<void> {
    if (!this.state) return;
    this.state.phase = 'learn';
    this.state.updatedAt = new Date().toISOString();

    await this.adapter.hooks.emit('session:end', {
      event: 'session:end',
      sessionId: crypto.randomUUID(),
      timestamp: Date.now(),
      metadata: { algorithm: this.state },
    });
  }

  private async loadVersion(): Promise<string> {
    try {
      const latest = await this.adapter.tools.readFile('ALGORITHM/LATEST');
      return latest.trim();
    } catch {
      return '6.3.0';
    }
  }
}

// ─── ISA Manager ───────────────────────────────────────────────────────

export class ISAManager {
  private adapter: PAIAdapter;

  constructor(adapter: PAIAdapter) {
    this.adapter = adapter;
  }

  async load(path: string): Promise<ISAState> {
    const content = await this.adapter.tools.readFile(path);
    return this.parse(content, path);
  }

  async save(path: string, isa: ISAState): Promise<void> {
    const content = this.serialize(isa);
    await this.adapter.tools.writeFile(path, content);
  }

  async create(slug: string, path: string, opts: Partial<ISAState>): Promise<ISAState> {
    const now = new Date().toISOString();
    const isa: ISAState = {
      slug,
      path,
      problem: opts.problem ?? '',
      vision: opts.vision ?? '',
      outOfScope: opts.outOfScope ?? [],
      principles: opts.principles ?? [],
      constraints: opts.constraints ?? [],
      goal: opts.goal ?? '',
      criteria: opts.criteria ?? [],
      decisions: opts.decisions ?? [],
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    await this.save(path, isa);
    return isa;
  }

  async addISC(isaPath: string, isc: ISC): Promise<void> {
    const isa = await this.load(isaPath);
    isa.criteria.push(isc);
    isa.updatedAt = new Date().toISOString();
    await this.save(isaPath, isa);
  }

  async updateISCStatus(isaPath: string, iscId: string, status: ISCStatus, result?: string): Promise<void> {
    const isa = await this.load(isaPath);
    const idx = isa.criteria.findIndex(c => c.id === iscId);
    if (idx === -1) throw new Error(`ISC not found: ${iscId}`);
    isa.criteria[idx].status = status;
    if (result) isa.criteria[idx].result = result;
    isa.updatedAt = new Date().toISOString();
    await this.save(isaPath, isa);
  }

  async addDecision(isaPath: string, decision: string, rationale: string): Promise<void> {
    const isa = await this.load(isaPath);
    isa.decisions.push({
      id: `D${isa.decisions.length + 1}`,
      decision,
      rationale,
      timestamp: new Date().toISOString(),
    });
    isa.updatedAt = new Date().toISOString();
    await this.save(isaPath, isa);
  }

  getCompletionStats(isa: ISAState): { total: number; done: number; blocked: number; pending: number } {
    const total = isa.criteria.length;
    const done = isa.criteria.filter(c => c.status === 'done').length;
    const blocked = isa.criteria.filter(c => c.status === 'blocked').length;
    const pending = total - done - blocked;
    return { total, done, blocked, pending };
  }

  parse(content: string, path: string): ISAState {
    const section = (header: string): string => {
      const re = new RegExp(`^## ${header}\\s*\\n([\\s\\S]*?)(?=^## |$)`, 'm');
      const m = content.match(re);
      return m ? m[1].trim() : '';
    };

    const listSection = (header: string): string[] =>
      section(header).split('\n').map(l => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean);

    const criteriaSection = section('Criteria');
    const criteria: ISC[] = criteriaSection.split('\n')
      .filter(l => l.match(/^\s*[-*]\s*\[[ x]\]/))
      .map((line, i) => {
        const match = line.match(/^\s*[-*]\s*\[([x ])\]\s*(?:ISC-(\d+(?:\.\d+)?))?\s*:?\s*(.*)/);
        if (!match) return null;
        return {
          id: match[2] ?? String(i + 1),
          description: match[3].trim(),
          status: match[1] === 'x' ? 'done' as const : 'pending' as const,
        };
      })
      .filter(Boolean) as ISC[];

    return {
      slug: path.split('/').pop()?.replace('.md', '') ?? 'unknown',
      path,
      problem: section('Problem'),
      vision: section('Vision'),
      outOfScope: listSection('Out of Scope'),
      principles: listSection('Principles'),
      constraints: listSection('Constraints'),
      goal: section('Goal'),
      criteria,
      decisions: [],
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  serialize(isa: ISAState): string {
    const lines: string[] = [
      `---`,
      `slug: ${isa.slug}`,
      `status: ${isa.status}`,
      `created: ${isa.createdAt}`,
      `updated: ${isa.updatedAt}`,
      `---`,
      ``,
      `## Problem`,
      ``,
      isa.problem,
      ``,
      `## Vision`,
      ``,
      isa.vision,
      ``,
    ];

    if (isa.outOfScope.length > 0) {
      lines.push(`## Out of Scope`, ``);
      isa.outOfScope.forEach(s => lines.push(`- ${s}`));
      lines.push('');
    }

    if (isa.principles.length > 0) {
      lines.push(`## Principles`, ``);
      isa.principles.forEach(p => lines.push(`- ${p}`));
      lines.push('');
    }

    if (isa.constraints.length > 0) {
      lines.push(`## Constraints`, ``);
      isa.constraints.forEach(c => lines.push(`- ${c}`));
      lines.push('');
    }

    lines.push(`## Goal`, ``, isa.goal, ``);

    if (isa.criteria.length > 0) {
      lines.push(`## Criteria`, ``);
      isa.criteria.forEach(isc => {
        const check = isc.status === 'done' ? 'x' : ' ';
        lines.push(`- [${check}] ISC-${isc.id}: ${isc.description}`);
      });
      lines.push('');
    }

    if (isa.decisions.length > 0) {
      lines.push(`## Decisions`, ``);
      isa.decisions.forEach(d => {
        lines.push(`### ${d.id}: ${d.decision}`, ``);
        lines.push(d.rationale, ``);
      });
    }

    lines.push(`## Verification`, ``);
    lines.push(isa.verification ?? '_To be completed._', '');

    return lines.join('\n');
  }
}
