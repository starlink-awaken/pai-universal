/**
 * PAI Universal — Skill System
 *
 * Discovers, loads, and registers skill definitions.
 * Skills are self-activating composable domain units.
 */

import type { PAIAdapter, SkillDefinition, WorkflowDefinition } from './types.ts';

export class SkillManager {
  private adapter: PAIAdapter;
  private skillsDir: string;
  private cache = new Map<string, SkillDefinition>();

  constructor(adapter: PAIAdapter, skillsDir: string) {
    this.adapter = adapter;
    this.skillsDir = skillsDir;
  }

  async discover(): Promise<SkillDefinition[]> {
    const exists = await this.adapter.tools.fileExists(this.skillsDir);
    if (!exists) return [];

    const entries = await this.adapter.tools.listDir(this.skillsDir);
    const skills: SkillDefinition[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory) continue;
      try {
        const skill = await this.loadFromDir(entry.path, entry.name);
        if (skill) {
          skills.push(skill);
          this.cache.set(skill.name, skill);
          this.adapter.skills.register(skill);
        }
      } catch {
        // skip malformed skills
      }
    }

    return skills;
  }

  async load(name: string): Promise<SkillDefinition | undefined> {
    if (this.cache.has(name)) return this.cache.get(name);

    const skillDir = `${this.skillsDir}/${name}`;
    const exists = await this.adapter.tools.fileExists(skillDir);
    if (!exists) return undefined;

    const skill = await this.loadFromDir(skillDir, name);
    if (skill) {
      this.cache.set(name, skill);
      this.adapter.skills.register(skill);
    }
    return skill ?? undefined;
  }

  list(): SkillDefinition[] {
    return Array.from(this.cache.values());
  }

  async create(name: string, definition: Partial<SkillDefinition>): Promise<SkillDefinition> {
    const dir = `${this.skillsDir}/${name}`;
    const skill: SkillDefinition = {
      name,
      description: definition.description ?? '',
      version: definition.version ?? '1.0.0',
      trigger: definition.trigger,
      workflows: definition.workflows ?? {},
      tools: definition.tools,
      templates: definition.templates,
    };

    await this.adapter.tools.writeFile(
      `${dir}/SKILL.md`,
      this.serializeDefinition(skill),
    );

    this.cache.set(name, skill);
    this.adapter.skills.register(skill);
    return skill;
  }

  // ─── Internal ──────────────────────────────────────────────────

  private async loadFromDir(dir: string, name: string): Promise<SkillDefinition | null> {
    const skillFile = `${dir}/SKILL.md`;
    const exists = await this.adapter.tools.fileExists(skillFile);
    if (!exists) return null;

    const content = await this.adapter.tools.readFile(skillFile);
    const fm = this.parseFrontmatter(content);
    const body = content.replace(/^---[\s\S]*?---\n*/, '');

    // Discover workflows from subdirectory
    const workflows = await this.discoverWorkflows(dir);

    return {
      name: fm.name ?? name,
      description: fm.description ?? this.extractSection(body, 'Description') ?? '',
      version: fm.version,
      trigger: fm.trigger ?? this.extractSection(body, 'Trigger'),
      workflows,
    };
  }

  private async discoverWorkflows(dir: string): Promise<Record<string, WorkflowDefinition>> {
    const wfDir = `${dir}/Workflows`;
    const exists = await this.adapter.tools.fileExists(wfDir);
    if (!exists) return {};

    const workflows: Record<string, WorkflowDefinition> = {};
    const entries = await this.adapter.tools.listDir(wfDir);

    for (const entry of entries) {
      if (!entry.name.endsWith('.md')) continue;
      const wfName = entry.name.replace('.md', '');
      try {
        const content = await this.adapter.tools.readFile(entry.path);
        workflows[wfName] = {
          name: wfName,
          description: content.split('\n')[0]?.replace(/^#+\s*/, '') ?? '',
          steps: content.split('\n').filter(l => l.trim().startsWith('- ')),
        };
      } catch {
        // skip
      }
    }

    return workflows;
  }

  private serializeDefinition(skill: SkillDefinition): string {
    const lines = [
      '---',
      `name: ${skill.name}`,
      `description: ${skill.description}`,
      skill.version ? `version: ${skill.version}` : '',
      skill.trigger ? `trigger: ${skill.trigger}` : '',
      '---',
      '',
      `# ${skill.name}`,
      '',
      skill.description,
      '',
    ];

    const wfNames = Object.keys(skill.workflows);
    if (wfNames.length > 0) {
      lines.push('## Workflows', '');
      wfNames.forEach(w => lines.push(`- [${w}](Workflows/${w}.md)`));
      lines.push('');
    }

    return lines.filter(l => l !== null).join('\n');
  }

  private parseFrontmatter(content: string): Record<string, string> {
    const m = content.match(/^---\n([\s\S]*?)\n---/);
    if (!m) return {};
    const result: Record<string, string> = {};
    for (const line of m[1].split('\n')) {
      const [k, ...v] = line.split(':');
      if (k && v.length) result[k.trim()] = v.join(':').trim();
    }
    return result;
  }

  private extractSection(content: string, heading: string): string | undefined {
    const re = new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |$)`, 'm');
    const m = content.match(re);
    return m ? m[1].trim() || undefined : undefined;
  }
}
