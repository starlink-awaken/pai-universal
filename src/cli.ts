/**
 * PAI Universal — CLI Entry Point
 *
 * Usage:
 *   bun run src/cli.ts mcp                    # Start MCP server (stdio)
 *   bun run src/cli.ts context                 # Print assembled context
 *   bun run src/cli.ts skills                  # List available skills
 *   bun run src/cli.ts memory search <query>   # Search memory
 *   bun run src/cli.ts telos                   # Show telos summary
 *   bun run src/cli.ts init <path>             # Initialize a workspace
 */

import { resolve } from 'path';
import type { PAIContext, PAIPlugin } from './types.ts';
import { createPAI } from './index.ts';
import { ToolRuntime, OpenAIInferenceAdapter } from './tool-runtime.ts';
import { startMCPStdio } from './mcp-server.ts';
import { BasePAIAdapter } from './adapter.ts';

// ─── Built-in Standalone Adapter (no platform dependency) ──────────────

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

// ─── CLI ───────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === 'help') {
    console.log(`
PAI Universal CLI

Commands:
  mcp                  Start MCP server (stdio transport)
  init <path>          Initialize a new workspace
  context              Print assembled context
  skills               List available skills
  telos                Show telos summary
  memory search <q>    Search memory
  tools                List registered tools

Options:
  --workdir <path>     Workspace directory (default: ./workspace)
  --pai-dir <path>     PAI data directory (default: ./data)
  --api-key <key>      OpenAI-compatible API key
  --api-base <url>     API base URL (default: https://api.openai.com)
  --model <name>       Default model (default: gpt-4o)
`);
    return;
  }

  // Parse options
  const workDir = getOpt(args, '--workdir') ?? resolve('./workspace');
  const paiDir = getOpt(args, '--pai-dir') ?? resolve(workDir, 'data');
  const apiKey = getOpt(args, '--api-key') ?? process.env.OPENAI_API_KEY ?? '';
  const apiBase = getOpt(args, '--api-base') ?? process.env.OPENAI_BASE_URL ?? 'https://api.openai.com';
  const model = getOpt(args, '--model') ?? 'gpt-4o';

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
    case 'mcp': {
      console.error('Starting PAI Universal MCP server (stdio)...');
      await startMCPStdio({ core, toolRuntime, context });
      break;
    }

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
      // Copy templates
      const srcBase = resolve(import.meta.dir, '..', 'templates');
      const { cp } = await import('fs/promises');
      try { await cp(`${srcBase}/identity`, `${targetPath}/data/identity`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/telos`, `${targetPath}/data/telos`, { recursive: true }); } catch { /* */ }
      try { await cp(`${srcBase}/algorithm`, `${targetPath}/data/algorithm`, { recursive: true }); } catch { /* */ }
      console.log('Done. Edit the files in data/identity/ and data/telos/ to personalize.');
      break;
    }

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
