/**
 * PAI Universal — Memory System
 *
 * Three-tier compounding memory: WORK → LEARNING → KNOWLEDGE
 * Each tier has a distinct lifecycle and retention policy.
 */

import type { PAIAdapter, MemoryEntry, MemoryTier, MemoryState } from './types.ts';

const TIER_DIRS: Record<MemoryTier, string> = {
  work: 'WORK',
  learning: 'LEARNING',
  knowledge: 'KNOWLEDGE',
};

export class MemorySystem {
  private adapter: PAIAdapter;
  private baseDir: string;

  constructor(adapter: PAIAdapter, baseDir: string) {
    this.adapter = adapter;
    this.baseDir = baseDir;
  }

  // ─── Read ──────────────────────────────────────────────────────

  async loadAll(): Promise<MemoryState> {
    const [work, learning, knowledge] = await Promise.all([
      this.loadTier('work'),
      this.loadTier('learning'),
      this.loadTier('knowledge'),
    ]);
    return { work, learning, knowledge };
  }

  async loadTier(tier: MemoryTier): Promise<MemoryEntry[]> {
    const dir = `${this.baseDir}/${TIER_DIRS[tier]}`;
    const exists = await this.adapter.tools.fileExists(dir);
    if (!exists) return [];

    const entries = await this.adapter.tools.listDir(dir);
    const results: MemoryEntry[] = [];

    for (const entry of entries) {
      if (entry.isDirectory || !entry.name.endsWith('.md')) continue;
      try {
        const content = await this.adapter.tools.readFile(entry.path);
        const parsed = this.parseEntry(content, entry.name, tier);
        results.push(parsed);
      } catch {
        // skip unreadable entries
      }
    }

    return results.sort((a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  }

  async search(query: string, tier?: MemoryTier): Promise<MemoryEntry[]> {
    const tiers = tier ? [tier] : (['work', 'learning', 'knowledge'] as MemoryTier[]);
    const all = await Promise.all(tiers.map(t => this.loadTier(t)));
    const flat = all.flat();

    const q = query.toLowerCase();
    return flat.filter(e =>
      e.title.toLowerCase().includes(q) ||
      e.content.toLowerCase().includes(q) ||
      e.tags?.some(t => t.toLowerCase().includes(q)),
    );
  }

  // ─── Write ─────────────────────────────────────────────────────

  async add(entry: Omit<MemoryEntry, 'id' | 'timestamp'>): Promise<MemoryEntry> {
    const full: MemoryEntry = {
      ...entry,
      id: this.generateId(),
      timestamp: new Date().toISOString(),
    };

    const dir = `${this.baseDir}/${TIER_DIRS[entry.tier]}`;
    const filename = `${this.slugify(entry.title)}.md`;
    await this.adapter.tools.writeFile(`${dir}/${filename}`, this.serializeEntry(full));

    return full;
  }

  async promote(entryId: string, fromTier: MemoryTier, toTier: MemoryTier): Promise<void> {
    const entries = await this.loadTier(fromTier);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) throw new Error(`Entry not found: ${entryId}`);

    // Write to target tier
    const promoted: MemoryEntry = { ...entry, tier: toTier };
    const targetDir = `${this.baseDir}/${TIER_DIRS[toTier]}`;
    await this.adapter.tools.writeFile(
      `${targetDir}/${this.slugify(entry.title)}.md`,
      this.serializeEntry(promoted),
    );

    // Remove from source tier
    const sourceDir = `${this.baseDir}/${TIER_DIRS[fromTier]}`;
    const sourceFiles = await this.adapter.tools.listDir(sourceDir);
    for (const f of sourceFiles) {
      if (f.name.endsWith('.md')) {
        const content = await this.adapter.tools.readFile(f.path);
        if (content.includes(`id: ${entryId}`)) {
          await this.adapter.tools.deleteFile(f.path);
          break;
        }
      }
    }
  }

  async remove(entryId: string, tier: MemoryTier): Promise<void> {
    const dir = `${this.baseDir}/${TIER_DIRS[tier]}`;
    const files = await this.adapter.tools.listDir(dir);
    for (const f of files) {
      if (f.name.endsWith('.md')) {
        const content = await this.adapter.tools.readFile(f.path);
        if (content.includes(`id: ${entryId}`)) {
          await this.adapter.tools.deleteFile(f.path);
          return;
        }
      }
    }
  }

  // ─── Parse / Serialize ─────────────────────────────────────────

  parseEntry(content: string, filename: string, tier: MemoryTier): MemoryEntry {
    const frontmatter = content.match(/^---\n([\s\S]*?)\n---/);
    const meta: Record<string, string> = {};
    if (frontmatter) {
      for (const line of frontmatter[1].split('\n')) {
        const [k, ...v] = line.split(':');
        if (k && v.length) meta[k.trim()] = v.join(':').trim();
      }
    }

    const body = content.replace(/^---[\s\S]*?---\n*/, '').trim();

    return {
      id: meta.id ?? filename.replace('.md', ''),
      tier,
      type: meta.type ?? 'note',
      title: meta.title ?? filename.replace('.md', '').replace(/-/g, ' '),
      content: body,
      timestamp: meta.timestamp ?? new Date().toISOString(),
      tags: meta.tags?.split(',').map((t: string) => t.trim()) ?? [],
    };
  }

  serializeEntry(entry: MemoryEntry): string {
    return [
      '---',
      `id: ${entry.id}`,
      `type: ${entry.type}`,
      `title: ${entry.title}`,
      `timestamp: ${entry.timestamp}`,
      entry.tags?.length ? `tags: ${entry.tags.join(', ')}` : null,
      '---',
      '',
      entry.content,
    ].filter(Boolean).join('\n');
  }

  private generateId(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  private slugify(text: string): string {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64);
  }
}
