/**
 * PAI Universal — CLI Entry Point
 *
 * Usage:
 *   bun run src/cli.ts mcp                        # Start MCP server (stdio)
 *   bun run src/cli.ts init <path>                # Initialize a workspace
 *   bun run src/cli.ts setup <target>             # Generate instruction file for target client
 *   bun run src/cli.ts agent "task description"   # Run Agent Loop (standalone)
 *   bun run src/cli.ts context                    # Print assembled context
 *   bun run src/cli.ts skills                     # List available skills
 *   bun run src/cli.ts memory search <query>      # Search memory
 *   bun run src/cli.ts telos                      # Show telos summary
 *   bun run src/cli.ts tools                      # List registered tools
 */

import { resolve } from 'path';
import type { PAIContext, PAIPlugin, EffortTier } from './types.ts';
import { createPAI } from './index.ts';
import { ToolRuntime, OpenAIInferenceAdapter } from './tool-runtime.ts';
import { startMCPStdio } from './mcp-server.ts';
import { BasePAIAdapter } from './adapter.ts';
import { generateInstructions, getInstructionFilename, type InstructionTarget } from './instruction-generator.ts';
import { AgentLoop } from './agent-loop.ts';

// ─── Built-in Standalone Adapter ───────────────────────────────────

class StandaloneAdapter extends BasePAIAdapter {
  readonly name = 'standalone';
  readonly version = '1.0.0';
  readonly description = 'Standalone adapter using Bun fs + shell tools';
}

const standalonePlugin: PAIPlugin = {
  name: 'standalone',
  version: '1.0.0',
  description: 'No platform dependency — uses Bun runtime directly',
  async createAdapter() {
    return new StandaloneAdapter();
  },
};

// ─── CLI ───────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === 'help') {
    console.log(`
PAI Universal CLI

Commands:
  init <path>              Initialize a new workspace
  setup <target>           Generate instruction file (claude-code|cursor|gemini|windsurf|copilot|generic)
  mcp                      Start MCP server (stdio transport)
  agent "task"             Run Agent Loop — standalone Algorithm execution
  context                  Print assembled context
  skills                   List available skills
  telos                    Show telos summary
  memory search <q>        Search memory
  tools                    List registered tools

Options:
  --workdir <path>     Workspace directory (default: ./workspace)
  --pai-dir <path>     PAI data directory (default: {workdir}/data)
  --api-key <key>      OpenAI-compatible API key (or OPENAI_API_KEY env)
  --api-base <url>     API base URL (default: https://api.openai.com)
  --model <name>       Default model (default: gpt-4o)
  --tier <E1-E5>       Effort tier for agent (default: E2)
  --approve            Auto-approve plan in agent mode
`);
    return;
  }

  // Parse options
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

  // Load real data
  try { context.identity.principal = await core.identity.loadPrincipal(); } catch { /* */ }
  try { context.identity.da = await core.identity.loadDA(); } catch { /* */ }
  try { context.telos = await core.telos.load(); } catch { /* */ }
  try { context.memory = await core.memory.loadAll(); } catch { /* */ }

  switch (command) {
    // ─── MCP Server ─────────────────────────────────────────────

    case 'mcp': {
      console.error('Starting PAI Universal MCP server (stdio)...');
      await startMCPStdio({ core, toolRuntime, context });
      break;
    }

    // ─── Init Workspace ─────────────────────────────────────────

    case 'init': {
      const targetPath = resolve(args[1] ?? './my-pai-workspace');
      console.log(`Initializing PAI workspace at ${targetPath}...`);
      const { mkdir } = await import('fs/promises');
      const dirs = [
        'data/identity', 'data/telos', 'data/memory/WORK',
        'data/memory/LEARNING', 'data/memory/KNOWLEDGE',
        'data/algorithm', 'data/skills',
      ];
      for (const d of dirs) {
        await mkdir(`${targetPath}/${d}`, { recursive: true });
      }
      const srcBase = resolve(import.meta.dir, '..', 'templates');
      const { cp } = await import('fs/promises');
      try { await cp(`${srcBase}/identity`, `${targetPath}/data/identity`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/telos`, `${targetPath}/data/telos`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/algorithm`, `${targetPath}/data/algorithm`, { recursive: true }); } catch { /* */ }
      console.log('Done. Edit files in data/identity/ and data/telos/ to personalize.');
      break;
    }

    // ─── Setup (Generate Instruction Files) ─────────────────────

    case 'setup': {
      const target = (args[1] ?? 'claude-code') as InstructionTarget;
      const validTargets: InstructionTarget[] = ['claude-code', 'cursor', 'gemini', 'windsurf', 'copilot', 'generic'];
      if (!validTargets.includes(target)) {
        console.error(`Invalid target: ${target}. Valid: ${validTargets.join(', ')}`);
        process.exit(1);
      }

      const mcpCmd = `bun run ${resolve(import.meta.dir, '..', 'src/cli.ts')} mcp --workdir ${workDir}`;
      const instructions = generateInstructions({
        target,
        principal: context.identity.principal,
        da: context.identity.da,
        telos: context.telos,
        workDir,
        mcpCommand: mcpCmd,
      });

      const filename = getInstructionFilename(target);
      const outPath = resolve(workDir, filename);
      const { writeFile } = await import('fs/promises');
      await writeFile(outPath, instructions, 'utf-8');

      console.log(`Generated ${filename} for ${target}`);
      console.log(`  Path: ${outPath}`);
      console.log(`  Size: ${instructions.length} chars`);

      if (target === 'claude-code') {
        console.log(`\nTo use with Claude Code:`);
        console.log(`  1. Copy ${filename} to your project root as CLAUDE.md`);
        console.log(`  2. Add MCP server config to .claude/settings.json:`);
        console.log(`     { "mcpServers": { "pai": { "command": "bun", "args": ["run", "${resolve(import.meta.dir, 'cli.ts')}", "mcp", "--workdir", "${workDir}"] } } }`);
      } else if (target === 'cursor') {
        console.log(`\nTo use with Cursor:`);
        console.log(`  1. Copy ${filename} to your project root as .cursorrules`);
        console.log(`  2. Add MCP server in Cursor Settings → MCP`);
      } else if (target === 'gemini') {
        console.log(`\nTo use with Gemini CLI:`);
        console.log(`  1. Copy ${filename} to your project root as GEMINI.md`);
        console.log(`  2. Configure MCP server in Gemini settings`);
      }
      break;
    }

    // ─── Agent Loop ─────────────────────────────────────────────

    case 'agent': {
      const task = args.slice(1).find(a => !a.startsWith('--'));
      if (!task) {
        console.error('Usage: bun run src/cli.ts agent "task description" [--tier E3] [--approve]');
        process.exit(1);
      }

      if (!apiKey) {
        console.error('API key required. Set OPENAI_API_KEY or use --api-key.');
        process.exit(1);
      }

      if (args.includes('--approve')) {
        process.env.PAI_AUTO_APPROVE = 'true';
      }

      console.log(`Starting Agent Loop...`);
      console.log(`  Task: ${task}`);
      console.log(`  Tier: ${tier}`);
      console.log(`  Model: ${model}`);
      console.log('');

      const agent = new AgentLoop({
        core,
        inference,
        context,
        task,
        tier,
        onPhaseChange: (phase, output) => {
          if (output) return; // only log phase transitions without output
          const phaseEmoji: Record<string, string> = {
            observe: '👀', think: '🧠', plan: '📋', build: '🔧',
            execute: '⚡', verify: '✅', learn: '📚',
          };
          console.log(`\n${phaseEmoji[phase] ?? '→'} Phase: ${phase.toUpperCase()}`);
        },
        onToolCall: (tool, input) => {
          const detail = JSON.stringify(input).slice(0, 80);
          console.log(`  🔧 ${tool}: ${detail}`);
        },
      });

      const result = await agent.run();
      console.log('\n═══════════════════════════════════');
      console.log('## Result');
      console.log('═══════════════════════════════════\n');
      console.log(result);
      break;
    }

    // ─── Context ────────────────────────────────────────────────

    case 'context': {
      const assembled = core.context.build(context);
      console.log(assembled.full);
      break;
    }

    case 'skills': {
      const skills = core.skills.list();
      if (skills.length === 0) {
        console.log('No skills discovered. Place skills in data/skills/ or templates/skills/.');
      } else {
        for (const s of skills) {
          console.log(`  ${s.name}: ${s.description}`);
        }
      }
      break;
    }

    case 'telos': {
      const summary = await core.telos.generateSummary();
      console.log(summary);
      break;
    }

    case 'memory': {
      const sub = args[1];
      if (sub === 'search' && args[2]) {
        const results = await core.memory.search(args.slice(2).join(' '));
        if (results.length === 0) {
          console.log('No results.');
        } else {
          for (const r of results) {
            console.log(`[${r.tier}] ${r.title} (${r.timestamp})`);
            console.log(`  ${r.content.slice(0, 150)}`);
            console.log();
          }
        }
      } else {
        const state = await core.memory.loadAll();
        console.log(`WORK: ${state.work.length} | LEARNING: ${state.learning.length} | KNOWLEDGE: ${state.knowledge.length}`);
      }
      break;
    }

    case 'tools': {
      const tools = toolRuntime.list();
      if (tools.length === 0) {
        console.log('No tools registered. Use toolRuntime.register() to add tools.');
      } else {
        for (const t of tools) {
          console.log(`  ${t.name}: ${t.description}`);
        }
      }
      break;
    }

    default:
      console.error(`Unknown command: ${command}. Run 'bun run src/cli.ts help' for usage.`);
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
