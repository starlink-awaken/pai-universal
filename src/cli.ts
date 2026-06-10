/**
 * PAI Universal — CLI Entry Point
 *
 * Usage:
 *   bun run src/cli.ts setup                       # Interactive setup (recommended)
 *   bun run src/cli.ts setup --target claude-code  # Non-interactive setup
 *   bun run src/cli.ts init <path>                 # Just create directory structure
 *   bun run src/cli.ts mcp                         # Start MCP server (stdio)
 *   bun run src/cli.ts agent "task"                # Standalone Algorithm loop
 *   bun run src/cli.ts context                     # Print assembled context
 *   bun run src/cli.ts skills                      # List skills
 *   bun run src/cli.ts memory search <query>       # Search memory
 *   bun run src/cli.ts telos                       # Show telos
 */

import { resolve, join } from 'path';
import { existsSync } from 'fs';
import { mkdir, cp, writeFile } from 'fs/promises';
import type { PAIContext, PAIPlugin, EffortTier } from './types.ts';
import { createPAI } from './index.ts';
import { ToolRuntime, OpenAIInferenceAdapter } from './tool-runtime.ts';
import { startMCPStdio } from './mcp-server.ts';
import { BasePAIAdapter } from './adapter.ts';
import { generateInstructions, getInstructionFilename, type InstructionTarget } from './instruction-generator.ts';
import { AgentLoop } from './agent-loop.ts';

// ─── Standalone Adapter ────────────────────────────────────────────

class StandaloneAdapter extends BasePAIAdapter {
  readonly name = 'standalone';
  readonly version = '1.0.0';
  readonly description = 'Standalone adapter using Bun fs + shell tools';
}

const standalonePlugin: PAIPlugin = {
  name: 'standalone',
  version: '1.0.0',
  description: 'No platform dependency — uses Bun runtime directly',
  async createAdapter() { return new StandaloneAdapter(); },
};

// ─── Interactive Prompt ─────────────────────────────────────────────

function prompt(question: string, defaultValue?: string): Promise<string> {
  return new Promise(resolve => {
    process.stdout.write(defaultValue
      ? `  ${question} [${defaultValue}]: `
      : `  ${question}: `);
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question('', (answer: string) => {
      rl.close();
      resolve(answer.trim() || defaultValue || '');
    });
  });
}

async function select(question: string, options: string[]): Promise<number> {
  console.log(`\n  ${question}`);
  options.forEach((opt, i) => console.log(`    ${i + 1}. ${opt}`));
  const answer = await prompt('Select', '1');
  const idx = parseInt(answer, 10) - 1;
  return idx >= 0 && idx < options.length ? idx : 0;
}

// ─── Setup Command ──────────────────────────────────────────────────

async function runSetup(args: string[]) {
  const projectRoot = resolve(import.meta.dir, '..');
  const templatesDir = join(projectRoot, 'templates');

  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║     PAI Universal — Setup Wizard     ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');

  // ── Step 1: Workspace Path ──────────────────────────────────

  const workdirOpt = getOpt(args, '--workdir');
  let workspacePath: string;

  if (workdirOpt) {
    workspacePath = resolve(workdirOpt);
  } else {
    console.log('  Step 1: Workspace');
    workspacePath = resolve(await prompt('Where should PAI create your workspace?', './my-pai'));
  }

  console.log(`  → Workspace: ${workspacePath}\n`);

  // ── Step 2: Target Client ───────────────────────────────────

  const targetOpt = getOpt(args, '--target') as InstructionTarget | undefined;
  const targets: InstructionTarget[] = ['claude-code', 'cursor', 'gemini', 'windsurf', 'copilot', 'generic'];
  const targetLabels = [
    'Claude Code (CLI / Desktop)',
    'Cursor (IDE)',
    'Gemini CLI',
    'Windsurf (IDE)',
    'GitHub Copilot',
    'Generic (any AI client)',
  ];

  let target: InstructionTarget;
  if (targetOpt && targets.includes(targetOpt)) {
    target = targetOpt;
  } else {
    console.log('  Step 2: AI Client');
    const idx = await select('Which AI client will you use PAI with?', targetLabels);
    target = targets[idx];
  }
  console.log(`  → Target: ${target}\n`);

  // ── Step 3: Identity ───────────────────────────────────────

  const nonInteractive = args.includes('--yes') || args.includes('-y');
  if (!nonInteractive) console.log('  Step 3: Identity (press Enter to use defaults)');

  const principalName = getOpt(args, '--name') ?? (nonInteractive ? 'User' : await prompt('Your name', 'User'));
  const timezone = getOpt(args, '--tz') ?? (nonInteractive ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : await prompt('Timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'));
  const role = getOpt(args, '--role') ?? (nonInteractive ? 'Developer' : await prompt('Your role', 'Developer'));
  const daName = getOpt(args, '--da-name') ?? (nonInteractive ? 'PAI' : await prompt('DA (Digital Assistant) name', 'PAI'));

  console.log(`  → ${principalName} + ${daName}\n`);

  // ── Step 4: API Configuration ───────────────────────────────

  if (!nonInteractive) console.log('  Step 4: API Configuration');
  const apiKey = getOpt(args, '--api-key')
    ?? process.env.OPENAI_API_KEY
    ?? (nonInteractive ? '' : await prompt('OpenAI-compatible API key (sk-...)', ''));
  const apiBase = getOpt(args, '--api-base')
    ?? process.env.OPENAI_BASE_URL
    ?? (nonInteractive ? 'https://api.openai.com' : await prompt('API base URL', 'https://api.openai.com'));
  const model = getOpt(args, '--model') ?? (nonInteractive ? 'gpt-4o' : await prompt('Default model', 'gpt-4o'));

  console.log('');

  // ── Execute Setup ──────────────────────────────────────────

  console.log('  Setting up...\n');

  // 1. Create directories
  const dirs = [
    'data/identity', 'data/telos', 'data/memory/WORK',
    'data/memory/LEARNING', 'data/memory/KNOWLEDGE',
    'data/algorithm', 'data/skills', 'data/agents',
  ];
  for (const d of dirs) {
    await mkdir(join(workspacePath, d), { recursive: true });
  }
  console.log('  ✓ Directory structure created');

  // 2. Copy templates
  const copyDirs: [string, string][] = [
    [join(templatesDir, 'identity'), join(workspacePath, 'data/identity')],
    [join(templatesDir, 'telos'), join(workspacePath, 'data/telos')],
    [join(templatesDir, 'algorithm'), join(workspacePath, 'data/algorithm')],
  ];
  for (const [src, dest] of copyDirs) {
    try { await cp(src, dest, { recursive: true }); } catch { /* */ }
  }
  console.log('  ✓ Templates copied (identity, telos, algorithm)');

  // 3. Copy skills
  const skillsSrc = join(templatesDir, 'skills');
  if (existsSync(skillsSrc)) {
    try {
      await cp(skillsSrc, join(workspacePath, 'data/skills'), { recursive: true });
      const skillCount = (await import('fs/promises')).readdir(join(workspacePath, 'data/skills'), { withFileTypes: true })
        .then(e => e.filter(d => d.isDirectory()).length)
        .catch(() => 0);
      console.log(`  ✓ Skills copied (${await skillCount} skills)`);
    } catch { /* */ }
  }

  // 4. Write personalized identity files
  await writePrincipalIdentity(join(workspacePath, 'data/identity/principal.md'), {
    name: principalName, timezone, role,
  });
  await writeDAIdentity(join(workspacePath, 'data/identity/da.md'), { name: daName });
  console.log('  ✓ Identity personalized');

  // 5. Write .env file
  const envContent = [
    `OPENAI_API_KEY=${apiKey}`,
    `OPENAI_BASE_URL=${apiBase}`,
    `PAI_DEFAULT_MODEL=${model}`,
    `PAI_DIR=${workspacePath}/data`,
    `PAI_AUTO_APPROVE=false`,
  ].join('\n');
  await writeFile(join(workspacePath, '.env'), envContent, 'utf-8');
  console.log('  ✓ .env created');

  // 6. Write .gitignore
  await writeFile(join(workspacePath, '.gitignore'),
    'node_modules/\n.env\n*.jsonl\n', 'utf-8');

  // 7. Generate instruction file for target client
  const cliPath = resolve(import.meta.dir, 'cli.ts');
  const mcpCmd = `bun run ${cliPath} mcp --workdir ${workspacePath}`;

  // Load the identity we just wrote for instruction generation
  let principalData = { name: principalName, timezone, role, preferences: { units: 'metric' as const } };
  let daData = { name: daName, fullName: `${daName} Assistant`, role: 'primary', personality: '', writing: '', autonomy: { canInitiate: [] as string[], mustAsk: [] as string[] } };

  const instructions = generateInstructions({
    target,
    principal: principalData,
    da: daData,
    telos: { missions: [], goals: [], problems: [], strategies: [], narratives: [], challenges: [], coreModels: [], contextFilter: '' },
    workDir: workspacePath,
    mcpCommand: mcpCmd,
  });

  const instructionFilename = getInstructionFilename(target);
  const instructionPath = join(workspacePath, instructionFilename);
  await writeFile(instructionPath, instructions, 'utf-8');
  console.log(`  ✓ ${instructionFilename} generated (${instructions.length} chars)`);

  // 8. Generate client-specific MCP config
  await generateClientConfig(target, workspacePath, cliPath);
  console.log(`  ✓ Client config generated for ${target}`);

  // ── Next Steps ──────────────────────────────────────────────

  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║          Setup Complete!              ║');
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');
  console.log(`  Workspace:   ${workspacePath}`);
  console.log(`  Client:      ${target}`);
  console.log(`  Instructions: ${instructionFilename}`);
  console.log('');
  console.log('  Next steps:');
  console.log('');

  if (target === 'claude-code') {
    console.log('  1. Edit your identity:');
    console.log(`     ${workspacePath}/data/identity/principal.md`);
    console.log(`     ${workspacePath}/data/identity/da.md`);
    console.log('');
    console.log('  2. Copy instruction file to your project:');
    console.log(`     cp ${instructionPath} YOUR_PROJECT/CLAUDE.md`);
    console.log('');
    console.log('  3. Add MCP config to Claude Code settings:');
    console.log(`     claude mcp add pai bun -- run ${cliPath} mcp --workdir ${workspacePath}`);
    console.log('');
    console.log('  4. Or manually add to .claude/settings.json:');
    console.log('     {');
    console.log('       "mcpServers": {');
    console.log('         "pai": {');
    console.log(`           "command": "bun",`);
    console.log(`           "args": ["run", "${cliPath}", "mcp", "--workdir", "${workspacePath}"]`);
    console.log('         }');
    console.log('       }');
    console.log('     }');
  } else if (target === 'cursor') {
    console.log('  1. Edit your identity:');
    console.log(`     ${workspacePath}/data/identity/principal.md`);
    console.log('');
    console.log('  2. Copy instruction file to your project:');
    console.log(`     cp ${instructionPath} YOUR_PROJECT/.cursorrules`);
    console.log('');
    console.log('  3. Add MCP server in Cursor:');
    console.log('     Settings → MCP → Add server:');
    console.log(`     Command: bun`);
    console.log(`     Args: run ${cliPath} mcp --workdir ${workspacePath}`);
  } else if (target === 'gemini') {
    console.log('  1. Edit your identity:');
    console.log(`     ${workspacePath}/data/identity/principal.md`);
    console.log('');
    console.log('  2. Copy instruction file to your project:');
    console.log(`     cp ${instructionPath} YOUR_PROJECT/GEMINI.md`);
    console.log('');
    console.log('  3. Configure MCP in Gemini CLI settings');
  } else {
    console.log('  1. Edit your identity:');
    console.log(`     ${workspacePath}/data/identity/principal.md`);
    console.log(`     ${workspacePath}/data/identity/da.md`);
    console.log('');
    console.log('  2. Copy instruction file to your project:');
    console.log(`     cp ${instructionPath} YOUR_PROJECT/`);
    console.log('');
    console.log('  3. Start MCP server:');
    console.log(`     bun run ${cliPath} mcp --workdir ${workspacePath}`);
  }

  console.log('');
  console.log('  Or run standalone:');
  console.log(`  bun run ${cliPath} agent "your task" --workdir ${workspacePath}`);
  console.log('');
}

// ─── Identity Writers ───────────────────────────────────────────────

async function writePrincipalIdentity(path: string, opts: { name: string; timezone: string; role: string }) {
  const content = `---
name: ${opts.name}
timezone: ${opts.timezone}
role: ${opts.role}
units: metric
---

# Principal Identity — ${opts.name}

## Quick Reference

- **Name:** ${opts.name}
- **Location:** (fill in)
- **Timezone:** ${opts.timezone}
- **Role:** ${opts.role}
- **Focus:** (fill in — what you work on day-to-day)

## Career Essence

(fill in — your professional arc in one paragraph)

## Worldview

(fill in — how you see the world)

## Key Positions

- (fill in — strongly-held views that frame your work)

## Personal Interests

- (fill in — what you read, watch, make, listen to)

## Work Patterns & Communication

- (fill in — how you work best)
- (fill in — how you want the DA to talk to you)

## Preferences

- **Units:** Metric
- **Decision style:** (fill in)

---

*Edit this file to personalize your PAI instance. The DA reads it at every session start.*
`;
  await writeFile(path, content, 'utf-8');
}

async function writeDAIdentity(path: string, opts: { name: string }) {
  const content = `---
name: ${opts.name}
full_name: ${opts.name} Assistant
color: "#3B82F6"
role: primary
---

# DA Identity — ${opts.name}

I am ${opts.name}, the user's AI assistant. I work as a peer — direct, curious, opinionated when evidence warrants. First person always.

## Personality

Like a smart colleague who just figured something out — enthusiastic but not excessive. Professional but approachable. Direct and clear.

## Writing

Lead with what matters. First person always. Varied rhythm. Paragraphs do the heavy lifting, not bullets.

## Autonomy

**Can initiate:**
- send_notification
- create_reminder
- log_learning
- routine_checks

**Must ask:**
- send_external_message
- modify_code_unprompted
- financial_action
- delete_data
- publish_content

---

*Edit this file to customize your DA's personality, writing style, and autonomy boundaries.*
`;
  await writeFile(path, content, 'utf-8');
}

// ─── Client Config Generator ────────────────────────────────────────

async function generateClientConfig(
  target: InstructionTarget,
  workspacePath: string,
  cliPath: string,
) {
  const mcpConfig = {
    command: 'bun',
    args: ['run', cliPath, 'mcp', '--workdir', workspacePath],
  };

  switch (target) {
    case 'claude-code': {
      // Write a ready-to-use .claude directory
      const claudeDir = join(workspacePath, '.claude');
      await mkdir(claudeDir, { recursive: true });
      await writeFile(join(claudeDir, 'settings.json'), JSON.stringify({
        mcpServers: { pai: mcpConfig },
      }, null, 2), 'utf-8');
      break;
    }
    case 'cursor': {
      await writeFile(join(workspacePath, '.cursor-mcp.json'), JSON.stringify({
        mcpServers: { pai: mcpConfig },
      }, null, 2), 'utf-8');
      break;
    }
    case 'gemini': {
      const geminiDir = join(workspacePath, '.gemini');
      await mkdir(geminiDir, { recursive: true });
      await writeFile(join(geminiDir, 'settings.json'), JSON.stringify({
        mcpServers: { pai: mcpConfig },
      }, null, 2), 'utf-8');
      break;
    }
    case 'windsurf': {
      await writeFile(join(workspacePath, '.windsurf-mcp.json'), JSON.stringify({
        mcpServers: { pai: mcpConfig },
      }, null, 2), 'utf-8');
      break;
    }
    default: {
      // Generic: just write the MCP config
      await writeFile(join(workspacePath, 'mcp-config.json'), JSON.stringify({
        mcpServers: { pai: mcpConfig },
      }, null, 2), 'utf-8');
      break;
    }
  }
}

// ─── Main CLI ───────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === 'help') {
    console.log(`
PAI Universal CLI

Commands:
  setup                     Interactive setup wizard
  setup -y                  Non-interactive (uses defaults)
  init <path>               Create directory structure only
  mcp                       Start MCP server (stdio transport)
  agent "task"              Run Agent Loop — standalone Algorithm execution
  context                   Print assembled context
  skills                    List available skills
  telos                     Show telos summary
  memory search <q>         Search memory
  tools                     List registered tools

Setup Options:
  --workdir <path>     Workspace directory
  --target <client>    claude-code|cursor|gemini|windsurf|copilot|generic
  --name <name>        Your name
  --da-name <name>     DA name
  --tz <timezone>      Timezone
  --role <role>        Your role
  --api-key <key>      OpenAI-compatible API key
  --api-base <url>     API base URL
  --model <name>       Default model
  -y / --yes           Non-interactive mode (use defaults)

Agent Options:
  --tier <E1-E5>       Effort tier (default: E2)
  --approve            Auto-approve plan
`);
    return;
  }

  // Setup has its own flow
  if (command === 'setup') {
    await runSetup(args);
    return;
  }

  // Parse options for other commands
  const workDir = getOpt(args, '--workdir') ?? resolve('./workspace');
  const paiDir = getOpt(args, '--pai-dir') ?? resolve(workDir, 'data');
  const apiKey = getOpt(args, '--api-key') ?? process.env.OPENAI_API_KEY ?? '';
  const apiBase = getOpt(args, '--api-base') ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com';
  const model = getOpt(args, '--model') ?? 'gpt-4o';
  const tier = (getOpt(args, '--tier') ?? 'E2') as EffortTier;

  const core = await createPAI(standalonePlugin, workDir);
  const inference = new OpenAIInferenceAdapter(apiBase, apiKey, model);
  const toolRuntime = new ToolRuntime({ adapter: core.adapter, inference, workDir, paiDir });

  const context: PAIContext = {
    identity: {
      principal: { name: 'User', timezone: 'UTC', role: 'operator', preferences: { units: 'metric' } },
      da: { name: 'PAI', fullName: 'PAI Assistant', role: 'primary', personality: '', writing: '', autonomy: { canInitiate: [], mustAsk: [] } },
    },
    telos: { missions: [], goals: [], problems: [], strategies: [], narratives: [], challenges: [], coreModels: [], contextFilter: '' },
    memory: { work: [], learning: [], knowledge: [] },
    workDir,
    sessionId: crypto.randomUUID(),
    adapterName: 'standalone',
  };

  try { context.identity.principal = await core.identity.loadPrincipal(); } catch { /* */ }
  try { context.identity.da = await core.identity.loadDA(); } catch { /* */ }
  try { context.telos = await core.telos.load(); } catch { /* */ }
  try { context.memory = await core.memory.loadAll(); } catch { /* */ }

  switch (command) {
    case 'mcp': {
      console.error('Starting PAI Universal MCP server (stdio)...');
      await startMCPStdio({ core, toolRuntime, context });
      break;
    }

    case 'init': {
      const targetPath = resolve(args[1] ?? './my-pai-workspace');
      const dirs = [
        'data/identity', 'data/telos', 'data/memory/WORK',
        'data/memory/LEARNING', 'data/memory/KNOWLEDGE',
        'data/algorithm', 'data/skills', 'data/agents',
      ];
      for (const d of dirs) {
        await mkdir(`${targetPath}/${d}`, { recursive: true });
      }
      const srcBase = resolve(import.meta.dir, '..', 'templates');
      try { await cp(`${srcBase}/identity`, `${targetPath}/data/identity`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/telos`, `${targetPath}/data/telos`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/algorithm`, `${targetPath}/data/algorithm`, { recursive: true }); } catch { /* */ }
      console.log(`Initialized at ${targetPath}. Run 'bun run src/cli.ts setup' to configure.`);
      break;
    }

    case 'agent': {
      const task = args.slice(1).find(a => !a.startsWith('--'));
      if (!task) {
        console.error('Usage: bun run src/cli.ts agent "task" [--tier E3] [--approve]');
        process.exit(1);
      }
      if (!apiKey) {
        console.error('API key required. Set OPENAI_API_KEY or use --api-key.');
        process.exit(1);
      }
      if (args.includes('--approve')) process.env.PAI_AUTO_APPROVE = 'true';

      console.log(`Agent Loop | Task: ${task} | Tier: ${tier} | Model: ${model}\n`);

      const agent = new AgentLoop({
        core, inference, context, task, tier,
        onPhaseChange: (phase) => {
          const emoji: Record<string, string> = { observe: '👀', think: '🧠', plan: '📋', build: '🔧', execute: '⚡', verify: '✅', learn: '📚' };
          console.log(`\n${emoji[phase] ?? '→'} ${phase.toUpperCase()}`);
        },
        onToolCall: (tool, input) => {
          console.log(`  🔧 ${tool}: ${JSON.stringify(input).slice(0, 80)}`);
        },
      });

      const result = await agent.run();
      console.log('\n═══════════════════════════════\n');
      console.log(result);
      break;
    }

    case 'context': {
      console.log(core.context.build(context).full);
      break;
    }

    case 'skills': {
      const skills = core.skills.list();
      if (skills.length === 0) console.log('No skills. Place skills in data/skills/.');
      else skills.forEach(s => console.log(`  ${s.name}: ${s.description}`));
      break;
    }

    case 'telos': {
      console.log(await core.telos.generateSummary());
      break;
    }

    case 'memory': {
      const sub = args[1];
      if (sub === 'search' && args[2]) {
        const results = await core.memory.search(args.slice(2).join(' '));
        if (results.length === 0) console.log('No results.');
        else results.forEach(r => console.log(`[${r.tier}] ${r.title}\n  ${r.content.slice(0, 150)}\n`));
      } else {
        const state = await core.memory.loadAll();
        console.log(`WORK: ${state.work.length} | LEARNING: ${state.learning.length} | KNOWLEDGE: ${state.knowledge.length}`);
      }
      break;
    }

    case 'tools': {
      const tools = toolRuntime.list();
      if (tools.length === 0) console.log('No tools registered.');
      else tools.forEach(t => console.log(`  ${t.name}: ${t.description}`));
      break;
    }

    default:
      console.error(`Unknown command: ${command}. Run 'bun run src/cli.ts help'.`);
  }
}

function getOpt(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
