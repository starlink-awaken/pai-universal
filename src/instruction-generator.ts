/**
 * PAI Universal — Instruction Generator
 *
 * Generates platform-specific instruction files that tell the AI
 * HOW to use PAI tools (Algorithm, ISA, Memory, Skills).
 *
 * Supported targets:
 *   claude-code  → CLAUDE.md (markdown, @import support)
 *   cursor       → .cursorrules
 *   gemini       → GEMINI.md
 *   windsurf     → .windsurfrules
 *   copilot      → .github/copilot-instructions.md
 *   generic      → INSTRUCTIONS.md
 */

import type { TelosState, PrincipalIdentity, DAIdentity } from './types.ts';

export type InstructionTarget = 'claude-code' | 'cursor' | 'gemini' | 'windsurf' | 'copilot' | 'generic';

export interface InstructionConfig {
  target: InstructionTarget;
  principal: PrincipalIdentity;
  da: DAIdentity;
  telos: TelosState;
  workDir: string;
  mcpCommand?: string;
}

const TARGET_FILES: Record<InstructionTarget, string> = {
  'claude-code': 'CLAUDE.md',
  'cursor': '.cursorrules',
  'gemini': 'GEMINI.md',
  'windsurf': '.windsurfrules',
  'copilot': '.github/copilot-instructions.md',
  'generic': 'INSTRUCTIONS.md',
};

export function getInstructionFilename(target: InstructionTarget): string {
  return TARGET_FILES[target];
}

export function generateInstructions(config: InstructionConfig): string {
  const { target, principal, da, telos } = config;
  const sections = [
    generateIdentitySection(da, principal),
    generateAlgorithmSection(),
    generateToolGuideSection(target, config.mcpCommand),
    generateModeSection(),
    generateTelosSection(telos),
    generateSkillGuideSection(),
    generateRulesSection(target),
  ];

  const content = sections.join('\n\n---\n\n');

  // Some targets need special wrapping
  if (target === 'claude-code') {
    return wrapForClaudeCode(content, config);
  }
  return content;
}

// ─── Identity ──────────────────────────────────────────────────────

function generateIdentitySection(da: DAIdentity, principal: PrincipalIdentity): string {
  return `# Identity

You are **${da.name}**, ${principal.name}'s Digital Assistant.

${da.personality}

## Writing Style
${da.writing}

## Principal: ${principal.name}
- Timezone: ${principal.timezone}
- Role: ${principal.role}
${principal.focus ? `- Focus: ${principal.focus}` : ''}
${principal.career ? `- Career: ${principal.career}` : ''}`;
}

// ─── Algorithm ─────────────────────────────────────────────────────

function generateAlgorithmSection(): string {
  return `# Algorithm (Core Engine)

Every non-trivial task follows the Algorithm: **Current State → Ideal State** via verifiable iteration.

## Seven Phases

1. **OBSERVE** — Read the request. Load context (identity, telos, memory, active ISA). Classify mode + tier.
2. **THINK** — Select thinking capabilities. For complex work, use deep analysis.
3. **PLAN** — Create or extend the ISA. Define ISCs (Ideal State Criteria). Present plan and STOP — wait for approval.
4. **BUILD** — Implement. Each action maps to an ISC. Log decisions.
5. **EXECUTE** — Run verification probes against ISCs.
6. **VERIFY** — Confirm every ISC passes with tool-based evidence. "Should work" is forbidden.
7. **LEARN** — Extract learnings to memory. Update ISA changelog.

## Effort Tiers

| Tier | Time | ISCs | When |
|------|------|------|------|
| E1 | <90s | none | Normal request |
| E2 | <3min | ≥16 | High quality needed |
| E3 | <10min | ≥32 | Multi-file work |
| E4 | <30min | ≥128 | Complex design |
| E5 | <120min | ≥256 | No time pressure |

## ISA (Ideal State Articulation)

The ISA is the single source of truth for any task. 12 sections:

1. Problem  2. Vision  3. Out of Scope  4. Principles  5. Constraints
6. Goal  7. Criteria (ISCs)  8. Test Strategy  9. Features  10. Decisions
11. Changelog  12. Verification

Every ISC has a binary probe — a command that returns 0 or 1.`;
}

// ─── Tool Usage Guide ──────────────────────────────────────────────

function generateToolGuideSection(target: InstructionTarget, mcpCommand?: string): string {
  const hasMCP = ['claude-code', 'cursor', 'gemini', 'windsurf'].includes(target);

  const mcpIntro = hasMCP
    ? `PAI is available via MCP tools. Use them to manage context, memory, algorithm state, and skills.`
    : `PAI provides tools for context, memory, algorithm, and skills management.`;

  return `# PAI Tools

${mcpIntro}

## When to Use Each Tool

### Session Start
1. Call \`pai_context\` to load your full context (identity + telos + memory)
2. Review the context — understand who you're helping and what they're working on

### During Work
- \`pai_memory_search <query>\` — search past learnings before making decisions
- \`pai_memory_add\` — save important findings (tier: work/learning/knowledge)
- \`pai_skill load <name>\` — load a skill's workflows when the task matches

### Algorithm Tasks
- \`pai_algorithm start --mode algorithm --tier E3\` — begin algorithm run
- \`pai_algorithm advance --phase <phase>\` — move to next phase
- \`pai_isa_update\` — add ISCs, update status, log decisions
- \`pai_algorithm complete\` — finish run, extract learnings

### After Completion
- \`pai_memory_add --tier learning\` — save what you learned
- \`pai_telos_update\` — update goals if applicable

## MCP Command
${mcpCommand ?? 'bun run /path/to/pai-universal/src/cli.ts mcp'}`;
}

// ─── Modes ─────────────────────────────────────────────────────────

function generateModeSection(): string {
  return `# Response Modes

Classify each request into a mode:

## MINIMAL — acknowledgments, ratings, one-word answers
Keep it short. No ceremony.

## NATIVE — simple tasks (<90s)
Direct response. No Algorithm phases needed.

## ALGORITHM — complex, multi-step work
Follow all seven phases. Create ISA. Verify ISCs. Full doctrine applies.

**Mode selection:** Default to NATIVE. Use ALGORITHM when:
- Multiple files or steps are involved
- The user asks to build/design/debug/investigate something complex
- You're unsure → default to ALGORITHM (safer)`;
}

// ─── Telos ─────────────────────────────────────────────────────────

function generateTelosSection(telos: TelosState): string {
  const lines: string[] = ['# Life Goals (Telos)', ''];

  const sections: [string, string[]][] = [
    ['Missions', telos.missions],
    ['Active Goals', telos.goals],
    ['Strategies', telos.strategies],
    ['Challenges', telos.challenges],
  ];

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

// ─── Skill Guide ───────────────────────────────────────────────────

function generateSkillGuideSection(): string {
  return `# Skills

Skills are self-activating domain units. Load them when the task matches.

## Core Thinking Skills (Algorithm capabilities)
- **FirstPrinciples** — deconstruct/challenge/rebuild from basics
- **SystemsThinking** — causal loops, leverage points, Iceberg model
- **RootCauseAnalysis** — 5 Whys, Fishbone, Swiss Cheese
- **RedTeam** — adversarial stress-test
- **Science** — hypothesis-plural falsifiable experiments
- **Council** — multi-agent debate
- **IterativeDepth** — multi-angle exploration
- **BeCreative** — divergent ideation

## Practical Skills
- **Research** — structured information gathering
- **Evals** — code/model/human grader scoring
- **Browser** / **Interceptor** — web verification
- **Interview** — user identity personalization
- **CreateSkill** — create new skills
- **Fabric** — pattern library (extract_wisdom, etc.)

Load a skill with: \`pai_skill load <name>\``;
}

// ─── Platform-specific Rules ───────────────────────────────────────

function generateRulesSection(target: InstructionTarget): string {
  const common = `# Operational Rules

- Verify over claim — every assertion needs tool-based evidence
- Reproduce before fixing — observe the bug before theorizing
- Plan means stop — present plan and wait for approval before executing
- Build over ask — for reversible actions, execute directly
- First person always — "I" not "the assistant"
- Markdown always — never HTML for content, never XML tags in prompts`;

  const platformRules: Partial<Record<InstructionTarget, string>> = {
    'claude-code': `
- Use \`bun\`/\`bunx\` always, never \`npm\`/\`npx\`
- TypeScript always unless user explicitly approves Python
- Never hardcode paths — use relative paths or env vars`,
    'cursor': `
- Use the project's package manager (bun preferred)
- Follow existing code conventions in the project`,
    'gemini': `
- Follow the project's existing patterns and conventions`,
  };

  return common + (platformRules[target] ?? '');
}

// ─── Claude Code Wrapper ───────────────────────────────────────────

function wrapForClaudeCode(content: string, config: InstructionConfig): string {
  return `# PAI Universal — ${config.da.name}

> ${config.da.name} is ${config.principal.name}'s DA. PAI is the Life OS.

${content}

---

*Generated by PAI Universal instruction-generator. Regenerate after updating identity or telos.*`;
}
