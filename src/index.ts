/**
 * PAI Universal — Public API
 *
 * Re-exports all core modules. This is the main entry point.
 */

// Types
export type {
  PAIAdapter, PAIPlugin, PAIContext, PluginFactory,
  ToolAdapter, HookAdapter, AgentAdapter, ConfigAdapter, SkillAdapter,
  ToolHandler,
  PrincipalIdentity, DAIdentity,
  TelosState,
  MemoryEntry, MemoryState, MemoryTier,
  AlgorithmState, AlgorithmMode, AlgorithmPhase, EffortTier, EffortConfig,
  ISC, ISCStatus, ISADecision, ISAState,
  SkillDefinition, WorkflowDefinition, SkillInput, SkillOutput,
  AgentConfig, AgentResult,
  HookEvent, HookAction, HookContext, HookHandler, HookResult,
  DirEntry, CommandOptions, CommandResult, SearchOptions, SearchResult, FetchOptions,
} from './types.ts';

export { EFFORT_TIERS } from './types.ts';

// Adapter base classes
export {
  BaseToolAdapter,
  BaseHookAdapter,
  BaseAgentAdapter,
  BaseConfigAdapter,
  BaseSkillAdapter,
  BasePAIAdapter,
} from './adapter.ts';

// Plugin registry
export { PluginRegistry, registry } from './registry.ts';

// Core engines
export { AlgorithmEngine, ISAManager } from './algorithm.ts';
export { MemorySystem } from './memory.ts';
export { IdentityManager } from './identity.ts';
export { TelosManager } from './telos.ts';
export { SkillManager } from './skill.ts';
export { ContextBuilder } from './context-builder.ts';
export type { AssembledContext } from './context-builder.ts';
export { ToolRuntime, OpenAIInferenceAdapter } from './tool-runtime.ts';
export type { InferenceAdapter, InferenceOptions, InferenceResult, ToolDefinition, ToolContext, ToolOutput } from './tool-runtime.ts';
export { createMCPServer, startMCPStdio } from './mcp-server.ts';
export { generateInstructions, getInstructionFilename } from './instruction-generator.ts';
export type { InstructionTarget, InstructionConfig } from './instruction-generator.ts';
export { AgentLoop } from './agent-loop.ts';
export type { AgentLoopOptions } from './agent-loop.ts';

// ─── Quick Start Helper ────────────────────────────────────────────────

import type { PAIAdapter, PAIContext, PAIPlugin } from './types.ts';
import { registry } from './registry.ts';
import { AlgorithmEngine } from './algorithm.ts';
import { MemorySystem } from './memory.ts';
import { IdentityManager } from './identity.ts';
import { TelosManager } from './telos.ts';
import { SkillManager } from './skill.ts';
import { ContextBuilder } from './context-builder.ts';

export interface PAICore {
  adapter: PAIAdapter;
  algorithm: AlgorithmEngine;
  memory: MemorySystem;
  identity: IdentityManager;
  telos: TelosManager;
  skills: SkillManager;
  context: ContextBuilder;
}

export async function createPAI(
  plugin: PAIPlugin,
  workDir: string,
  config?: Record<string, unknown>,
): Promise<PAICore> {
  const sessionId = crypto.randomUUID();

  const placeholderCtx: PAIContext = {
    identity: {
      principal: { name: 'User', timezone: 'UTC', role: 'operator', preferences: { units: 'metric' } },
      da: { name: 'PAI', fullName: 'PAI Assistant', role: 'primary', personality: '', writing: '', autonomy: { canInitiate: [], mustAsk: [] } },
    },
    telos: { missions: [], goals: [], problems: [], strategies: [], narratives: [], challenges: [], coreModels: [], contextFilter: '' },
    memory: { work: [], learning: [], knowledge: [] },
    workDir,
    sessionId,
    adapterName: plugin.name,
  };

  const adapter = await plugin.createAdapter(placeholderCtx);

  // Load real context
  const identity = new IdentityManager(adapter, `${workDir}/data`);
  let principal, da;
  try { principal = await identity.loadPrincipal(); } catch { /* use default */ }
  try { da = await identity.loadDA(); } catch { /* use default */ }

  const telosMgr = new TelosManager(adapter, `${workDir}/data`);
  let telos;
  try { telos = await telosMgr.load(); } catch { /* use default */ }

  const memSystem = new MemorySystem(adapter, `${workDir}/data/memory`);
  let memory;
  try { memory = await memSystem.loadAll(); } catch { /* use default */ }

  // Build full context
  const ctx: PAIContext = {
    identity: {
      principal: principal ?? placeholderCtx.identity.principal,
      da: da ?? placeholderCtx.identity.da,
    },
    telos: telos ?? placeholderCtx.telos,
    memory: memory ?? placeholderCtx.memory,
    workDir,
    sessionId,
    adapterName: plugin.name,
    ...(config ? { metadata: config } : {}),
  };

  await adapter.init(ctx);

  const skillMgr = new SkillManager(adapter, `${workDir}/data/skills`);
  await skillMgr.discover();

  return {
    adapter,
    algorithm: new AlgorithmEngine(adapter),
    memory: memSystem,
    identity,
    telos: telosMgr,
    skills: skillMgr,
    context: new ContextBuilder(),
  };
}
