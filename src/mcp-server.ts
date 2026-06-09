/**
 * PAI Universal — MCP Server
 *
 * Exposes PAI as an MCP server so any MCP-compatible AI client
 * (Claude Code, Cursor, Windsurf, etc.) can use it.
 *
 * Resources (read-only state):
 *   pai://context       — full assembled context
 *   pai://identity      — principal + DA identity
 *   pai://telos         — life goals
 *   pai://memory        — memory state
 *   pai://algorithm     — current algorithm state
 *   pai://isa           — current ISA
 *   pai://skills        — available skills
 *
 * Tools (actions):
 *   pai_context         — build/refresh the full context
 *   pai_memory_add      — add a memory entry
 *   pai_memory_search   — search memory
 *   pai_algorithm       — start/advance/complete algorithm
 *   pai_skill           — load/execute a skill
 *   pai_isa_update      — update an ISA
 *   pai_telos_update    — update telos entries
 *   pai_tool_exec       — execute a registered .ts tool
 */

import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import type { PAIContext, MemoryTier, EffortTier } from './types.ts';
import type { ToolRuntime } from './tool-runtime.ts';
import type { PAICore } from './index.ts';

export interface MCPServerOptions {
  name?: string;
  version?: string;
  core: PAICore;
  toolRuntime: ToolRuntime;
  context: PAIContext;
}

export async function createMCPServer(opts: MCPServerOptions): Promise<McpServer> {
  const { core, toolRuntime, context } = opts;
  const server = new McpServer({
    name: opts.name ?? 'pai-universal',
    version: opts.version ?? '0.1.0',
  });

  // ─── Resources ─────────────────────────────────────────────────

  // Full context
  server.resource(
    'context',
    'pai://context',
    async () => ({
      contents: [{
        uri: 'pai://context',
        mimeType: 'text/markdown',
        text: core.context.build(context).full,
      }],
    }),
  );

  // Identity
  server.resource(
    'identity',
    'pai://identity',
    async () => {
      const assembled = core.context.build(context);
      return {
        contents: [{
          uri: 'pai://identity',
          mimeType: 'text/markdown',
          text: assembled.identity,
        }],
      };
    },
  );

  // Telos
  server.resource(
    'telos',
    'pai://telos',
    async () => {
      const summary = await core.telos.generateSummary();
      return {
        contents: [{
          uri: 'pai://telos',
          mimeType: 'text/markdown',
          text: summary,
        }],
      };
    },
  );

  // Memory
  server.resource(
    'memory',
    'pai://memory',
    async () => {
      const state = await core.memory.loadAll();
      const assembled = core.context.build({ ...context, memory: state });
      return {
        contents: [{
          uri: 'pai://memory',
          mimeType: 'text/markdown',
          text: assembled.memory,
        }],
      };
    },
  );

  // Skills list
  server.resource(
    'skills',
    'pai://skills',
    async () => {
      const skills = core.skills.list();
      const text = skills.length === 0
        ? 'No skills registered.'
        : skills.map(s => `- **${s.name}**: ${s.description}`).join('\n');
      return {
        contents: [{
          uri: 'pai://skills',
          mimeType: 'text/markdown',
          text,
        }],
      };
    },
  );

  // Algorithm state
  server.resource(
    'algorithm',
    'pai://algorithm',
    async () => {
      const state = core.algorithm.getState();
      return {
        contents: [{
          uri: 'pai://algorithm',
          mimeType: 'text/markdown',
          text: state
            ? `Phase: ${state.phase} | Mode: ${state.mode} | Tier: ${state.tier} | Iteration: ${state.iteration}`
            : 'No active algorithm run.',
        }],
      };
    },
  );

  // Individual skill as resource template
  server.resource(
    'skill',
    new ResourceTemplate('pai://skill/{name}', { list: undefined }),
    async (uri, { name }) => {
      const skill = await core.skills.load(name as string);
      if (!skill) {
        return { contents: [{ uri: uri.href, text: `Skill not found: ${name}` }] };
      }
      const wfList = Object.keys(skill.workflows);
      const text = [
        `# ${skill.name}`,
        '',
        skill.description,
        '',
        '## Workflows',
        ...wfList.map(w => `- ${w}`),
      ].join('\n');
      return {
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text }],
      };
    },
  );

  // ─── Tools ─────────────────────────────────────────────────────

  // Build context
  server.tool(
    'pai_context',
    'Build and return the full PAI context (identity + telos + memory + algorithm + ISA)',
    {},
    async () => {
      // Refresh memory
      const memory = await core.memory.loadAll();
      const ctx = { ...context, memory };
      const assembled = core.context.build(ctx);
      return { content: [{ type: 'text' as const, text: assembled.full }] };
    },
  );

  // Memory operations
  server.tool(
    'pai_memory_add',
    'Add a memory entry',
    {
      tier: z.enum(['work', 'learning', 'knowledge']),
      type: z.string().default('note'),
      title: z.string(),
      content: z.string(),
      tags: z.string().optional(),
    },
    async ({ tier, type, title, content, tags }) => {
      const entry = await core.memory.add({
        tier: tier as MemoryTier,
        type,
        title,
        content,
        tags: tags ? tags.split(',').map(t => t.trim()) : undefined,
      });
      return { content: [{ type: 'text' as const, text: `Added: ${entry.id} → ${tier}` }] };
    },
  );

  server.tool(
    'pai_memory_search',
    'Search memory across all tiers',
    {
      query: z.string(),
      tier: z.enum(['work', 'learning', 'knowledge']).optional(),
    },
    async ({ query, tier }) => {
      const results = await core.memory.search(query, tier as MemoryTier | undefined);
      if (results.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No results found.' }] };
      }
      const text = results.map(r =>
        `**[${r.tier}] ${r.title}** (${r.timestamp})\n${r.content.slice(0, 200)}`
      ).join('\n\n---\n\n');
      return { content: [{ type: 'text' as const, text }] };
    },
  );

  // Algorithm control
  server.tool(
    'pai_algorithm',
    'Start, advance, or complete the Algorithm',
    {
      action: z.enum(['start', 'advance', 'complete', 'status']),
      mode: z.enum(['native', 'algorithm', 'minimal']).optional(),
      tier: z.enum(['E1', 'E2', 'E3', 'E4', 'E5']).optional(),
      phase: z.enum(['observe', 'think', 'plan', 'build', 'execute', 'verify', 'learn']).optional(),
    },
    async ({ action, mode, tier, phase }) => {
      switch (action) {
        case 'start': {
          const state = await core.algorithm.start(
            mode ?? 'algorithm',
            tier ?? 'E2' as EffortTier,
          );
          return { content: [{ type: 'text' as const, text: `Algorithm started: ${state.phase} @ ${state.tier}` }] };
        }
        case 'advance': {
          if (!phase) return { content: [{ type: 'text' as const, text: 'phase required for advance' }] };
          await core.algorithm.advancePhase(phase as any);
          const s = core.algorithm.getState();
          return { content: [{ type: 'text' as const, text: `Advanced to: ${s?.phase}` }] };
        }
        case 'complete': {
          await core.algorithm.complete();
          return { content: [{ type: 'text' as const, text: 'Algorithm run completed. Learnings extracted.' }] };
        }
        case 'status': {
          const s = core.algorithm.getState();
          return { content: [{ type: 'text' as const, text: s ? `Phase: ${s.phase} | Mode: ${s.mode} | Tier: ${s.tier} | Iter: ${s.iteration}` : 'No active run.' }] };
        }
      }
    },
  );

  // Skill execution
  server.tool(
    'pai_skill',
    'Load a skill or execute a skill workflow',
    {
      action: z.enum(['list', 'load', 'execute']),
      name: z.string(),
      workflow: z.string().optional(),
      input: z.string().optional(),
    },
    async ({ action, name, workflow, input }) => {
      switch (action) {
        case 'list': {
          const skills = core.skills.list();
          return { content: [{ type: 'text' as const, text: skills.map(s => `${s.name}: ${s.description}`).join('\n') }] };
        }
        case 'load': {
          const skill = await core.skills.load(name);
          if (!skill) return { content: [{ type: 'text' as const, text: `Skill not found: ${name}` }] };
          return { content: [{ type: 'text' as const, text: JSON.stringify(skill, null, 2) }] };
        }
        case 'execute': {
          if (!workflow) return { content: [{ type: 'text' as const, text: 'workflow required for execute' }] };
          const result = await core.adapter.skills.execute(name, workflow, input ? JSON.parse(input) : {});
          return { content: [{ type: 'text' as const, text: result.content }] };
        }
      }
    },
  );

  // ISA update
  server.tool(
    'pai_isa_update',
    'Update the current ISA (add ISC, update status, add decision)',
    {
      action: z.enum(['add_isc', 'update_isc', 'add_decision']),
      isc_id: z.string().optional(),
      isc_description: z.string().optional(),
      status: z.enum(['pending', 'in-progress', 'done', 'blocked', 'dropped']).optional(),
      result: z.string().optional(),
      decision: z.string().optional(),
      rationale: z.string().optional(),
      isa_path: z.string(),
    },
    async ({ action, isc_id, isc_description, status, result, decision, rationale, isa_path }) => {
      const isa = new (await import('./algorithm.ts')).ISAManager(core.adapter);
      switch (action) {
        case 'add_isc': {
          if (!isc_description) return { content: [{ type: 'text' as const, text: 'isc_description required' }] };
          await isa.addISC(isa_path, {
            id: `ISC-${Date.now().toString(36)}`,
            description: isc_description,
            status: 'pending',
          });
          return { content: [{ type: 'text' as const, text: 'ISC added.' }] };
        }
        case 'update_isc': {
          if (!isc_id || !status) return { content: [{ type: 'text' as const, text: 'isc_id and status required' }] };
          await isa.updateISCStatus(isa_path, isc_id, status as any, result);
          return { content: [{ type: 'text' as const, text: `ISC ${isc_id} → ${status}` }] };
        }
        case 'add_decision': {
          if (!decision || !rationale) return { content: [{ type: 'text' as const, text: 'decision and rationale required' }] };
          await isa.addDecision(isa_path, decision, rationale);
          return { content: [{ type: 'text' as const, text: 'Decision logged.' }] };
        }
      }
    },
  );

  // Tool execution (via Tool Runtime)
  server.tool(
    'pai_tool_exec',
    'Execute a registered tool from the Tool Runtime',
    {
      name: z.string().describe('Tool name'),
      input: z.string().optional().describe('JSON input for the tool'),
    },
    async ({ name, input }) => {
      const parsed = input ? JSON.parse(input) : {};
      const result = await toolRuntime.execute(name, parsed);
      return {
        content: [{
          type: 'text' as const,
          text: result.isError ? `Error: ${result.content}` : result.content,
        }],
      };
    },
  );

  return server;
}

/**
 * Start the MCP server using stdio transport.
 */
export async function startMCPStdio(opts: MCPServerOptions): Promise<void> {
  const server = await createMCPServer(opts);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
