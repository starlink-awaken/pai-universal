/**
 * PAI Universal — Identity Management
 *
 * Manages Principal (user) and DA (Digital Assistant) identity.
 * Pure data layer — reads/writes markdown files via the adapter.
 */

import type { PAIAdapter, PrincipalIdentity, DAIdentity } from './types.ts';

export class IdentityManager {
  private adapter: PAIAdapter;
  private baseDir: string;

  constructor(adapter: PAIAdapter, baseDir: string) {
    this.adapter = adapter;
    this.baseDir = baseDir;
  }

  // ─── Principal Identity ────────────────────────────────────────

  async loadPrincipal(): Promise<PrincipalIdentity> {
    const path = `${this.baseDir}/identity/principal.md`;
    const content = await this.adapter.tools.readFile(path);
    return this.parsePrincipal(content);
  }

  async savePrincipal(identity: PrincipalIdentity): Promise<void> {
    const path = `${this.baseDir}/identity/principal.md`;
    await this.adapter.tools.writeFile(path, this.serializePrincipal(identity));
  }

  // ─── DA Identity ───────────────────────────────────────────────

  async loadDA(): Promise<DAIdentity> {
    const path = `${this.baseDir}/identity/da.md`;
    const content = await this.adapter.tools.readFile(path);
    return this.parseDA(content);
  }

  async saveDA(identity: DAIdentity): Promise<void> {
    const path = `${this.baseDir}/identity/da.md`;
    await this.adapter.tools.writeFile(path, this.serializeDA(identity));
  }

  // ─── Principal Parse/Serialize ─────────────────────────────────

  parsePrincipal(content: string): PrincipalIdentity {
    const fm = this.parseFrontmatter(content);
    const body = this.stripFrontmatter(content);

    return {
      name: fm.name ?? 'User',
      timezone: fm.timezone ?? 'UTC',
      role: fm.role ?? 'Human operator',
      focus: fm.focus,
      location: fm.location,
      career: this.extractSection(body, 'Career Essence'),
      worldview: this.extractSection(body, 'Worldview'),
      keyPositions: this.extractList(body, 'Key Positions'),
      personalInterests: this.extractList(body, 'Personal Interests'),
      workPatterns: this.extractList(body, 'Work Patterns & Communication'),
      preferences: {
        units: (fm.units as 'metric' | 'imperial') ?? 'metric',
        decisionStyle: fm.decision_style,
      },
    };
  }

  serializePrincipal(id: PrincipalIdentity): string {
    const lines = [
      '---',
      `name: ${id.name}`,
      `timezone: ${id.timezone}`,
      `role: ${id.role}`,
      id.focus ? `focus: ${id.focus}` : '',
      id.location ? `location: ${id.location}` : '',
      `units: ${id.preferences.units}`,
      id.preferences.decisionStyle ? `decision_style: ${id.preferences.decisionStyle}` : '',
      '---',
      '',
      `# Principal Identity — ${id.name}`,
      '',
    ].filter(Boolean) as string[];

    if (id.career) lines.push('## Career Essence', '', id.career, '');
    if (id.worldview) lines.push('## Worldview', '', id.worldview, '');

    if (id.keyPositions?.length) {
      lines.push('## Key Positions', '');
      id.keyPositions.forEach(p => lines.push(`- ${p}`));
      lines.push('');
    }

    if (id.personalInterests?.length) {
      lines.push('## Personal Interests', '');
      id.personalInterests.forEach(i => lines.push(`- ${i}`));
      lines.push('');
    }

    if (id.workPatterns?.length) {
      lines.push('## Work Patterns & Communication', '');
      id.workPatterns.forEach(w => lines.push(`- ${w}`));
      lines.push('');
    }

    return lines.filter(l => l !== null).join('\n');
  }

  // ─── DA Parse/Serialize ────────────────────────────────────────

  parseDA(content: string): DAIdentity {
    const fm = this.parseFrontmatter(content);
    const body = this.stripFrontmatter(content);

    const canInitiate = (this.extractList(body, 'Can initiate')
      ?? this.extractList(body, 'Autonomy')?.slice(0, 4)) ?? [];
    const mustAsk = (this.extractList(body, 'Must ask')
      ?? this.extractList(body, 'Autonomy')?.slice(4)) ?? [];

    return {
      name: fm.name ?? 'PAI',
      fullName: fm.full_name ?? fm.fullname ?? 'PAI Assistant',
      display: fm.display,
      color: fm.color,
      role: 'primary',
      personality: this.extractSection(body, 'Personality') ?? '',
      writing: this.extractSection(body, 'Writing') ?? '',
      voiceId: fm.voice_main ?? fm.voiceId,
      voiceIdAlt: fm.voice_algorithm ?? fm.voiceIdAlt,
      autonomy: { canInitiate, mustAsk },
    };
  }

  serializeDA(id: DAIdentity): string {
    return [
      '---',
      `name: ${id.name}`,
      `full_name: ${id.fullName}`,
      id.display ? `display: ${id.display}` : null,
      id.color ? `color: ${id.color}` : null,
      `role: ${id.role}`,
      id.voiceId ? `voice_main: ${id.voiceId}` : null,
      id.voiceIdAlt ? `voice_algorithm: ${id.voiceIdAlt}` : null,
      '---',
      '',
      `# DA Identity — ${id.name}`,
      '',
      `I am ${id.name}, the user's AI assistant.`,
      '',
      '## Personality',
      '',
      id.personality,
      '',
      '## Writing',
      '',
      id.writing,
      '',
      '## Autonomy',
      '',
      '**Can initiate:**',
      ...id.autonomy.canInitiate.map(a => `- ${a}`),
      '',
      '**Must ask:**',
      ...id.autonomy.mustAsk.map(a => `- ${a}`),
      '',
    ].filter(l => l !== null).join('\n');
  }

  // ─── Helpers ───────────────────────────────────────────────────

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

  private stripFrontmatter(content: string): string {
    return content.replace(/^---[\s\S]*?---\n*/, '');
  }

  private extractSection(content: string, heading: string): string | undefined {
    const re = new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |$)`, 'm');
    const m = content.match(re);
    return m ? m[1].trim() || undefined : undefined;
  }

  private extractList(content: string, heading: string): string[] | undefined {
    const section = this.extractSection(content, heading);
    if (!section) return undefined;
    return section.split('\n')
      .map(l => l.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);
  }
}
