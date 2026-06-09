/**
 * PAI Universal — Telos Management
 *
 * Manages the user's life goals, missions, strategies, and challenges.
 * Pure data layer — reads/writes markdown via the adapter.
 */

import type { PAIAdapter, TelosState } from './types.ts';

export class TelosManager {
  private adapter: PAIAdapter;
  private baseDir: string;

  constructor(adapter: PAIAdapter, baseDir: string) {
    this.adapter = adapter;
    this.baseDir = baseDir;
  }

  async load(): Promise<TelosState> {
    const dir = `${this.baseDir}/telos`;
    const fields: (keyof TelosState)[] = [
      'missions', 'goals', 'problems', 'strategies',
      'narratives', 'challenges', 'coreModels',
    ];
    const fileMap: Record<string, keyof TelosState> = {
      'MISSION': 'missions',
      'GOALS': 'goals',
      'PROBLEMS': 'problems',
      'STRATEGIES': 'strategies',
      'NARRATIVES': 'narratives',
      'CHALLENGES': 'challenges',
    };

    const state: TelosState = {
      missions: [],
      goals: [],
      problems: [],
      strategies: [],
      narratives: [],
      challenges: [],
      coreModels: [],
      contextFilter: '',
    };

    await Promise.all(fields.map(async (field) => {
      const filename = field === 'coreModels' ? 'MODELS' :
        Object.entries(fileMap).find(([, v]) => v === field)?.[0] ?? field.toUpperCase();
      try {
        const content = await this.adapter.tools.readFile(`${dir}/${filename}.md`);
        if (field === 'contextFilter') {
          (state as unknown as Record<string, unknown>)[field] = content.trim();
        } else {
          state[field] = this.parseItems(content);
        }
      } catch {
        // file doesn't exist yet — keep empty array
      }
    }));

    try {
      const content = await this.adapter.tools.readFile(`${dir}/CONTEXT_FILTER.md`);
      state.contextFilter = content.trim();
    } catch {
      // optional
    }

    return state;
  }

  async save(state: TelosState): Promise<void> {
    const dir = `${this.baseDir}/telos`;
    const fileMap: Record<keyof TelosState, string> = {
      missions: 'MISSION',
      goals: 'GOALS',
      problems: 'PROBLEMS',
      strategies: 'STRATEGIES',
      narratives: 'NARRATIVES',
      challenges: 'CHALLENGES',
      coreModels: 'MODELS',
      contextFilter: 'CONTEXT_FILTER',
    };

    await Promise.all(
      (Object.entries(fileMap) as [keyof TelosState, string][]).map(async ([field, filename]) => {
        const value = state[field];
        const content = Array.isArray(value)
          ? value.map(v => `- ${v}`).join('\n')
          : (value as string);
        await this.adapter.tools.writeFile(`${dir}/${filename}.md`, content);
      }),
    );
  }

  async addEntry(field: keyof TelosState, entry: string): Promise<void> {
    const state = await this.load();
    if (Array.isArray(state[field])) {
      (state[field] as string[]).push(entry);
    }
    await this.save(state);
  }

  async removeEntry(field: keyof TelosState, index: number): Promise<void> {
    const state = await this.load();
    if (Array.isArray(state[field])) {
      (state[field] as string[]).splice(index, 1);
    }
    await this.save(state);
  }

  async generateSummary(): Promise<string> {
    const state = await this.load();
    const lines: string[] = ['# Principal Telos', ''];

    const sections: [string, string[]][] = [
      ['Missions', state.missions],
      ['Active Goals', state.goals],
      ['Problems Being Solved', state.problems],
      ['Strategies', state.strategies],
      ['Active Narratives', state.narratives],
      ['Personal Challenges', state.challenges],
      ['Core Models', state.coreModels],
    ];

    for (const [title, items] of sections) {
      if (items.length === 0) continue;
      lines.push(`## ${title}`, '');
      items.forEach((item, i) => lines.push(`- ${item.includes(':') ? '' : `${i}: `}${item}`));
      lines.push('');
    }

    if (state.contextFilter) {
      lines.push('## Context Filter', '', state.contextFilter);
    }

    return lines.join('\n');
  }

  private parseItems(content: string): string[] {
    return content.split('\n')
      .map(l => l.replace(/^[-*]\s*/, '').trim())
      .filter(l => l && !l.startsWith('#'));
  }
}
