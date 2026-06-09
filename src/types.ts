/**
 * PAI Universal — Core Type Definitions
 *
 * All types are platform-agnostic. Platform-specific adapters implement
 * the adapter interfaces to bridge PAI concepts to their runtime.
 */

// ─── Adapter Interfaces ───────────────────────────────────────────────

export interface ToolAdapter {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  editFile(path: string, edits: Array<{ oldText: string; newText: string }>): Promise<void>;
  deleteFile(path: string): Promise<void>;
  fileExists(path: string): Promise<boolean>;
  listDir(path: string): Promise<DirEntry[]>;
  runCommand(cmd: string, options?: CommandOptions): Promise<CommandResult>;
  search(pattern: string, path?: string, options?: SearchOptions): Promise<SearchResult[]>;
  glob(pattern: string, path?: string): Promise<string[]>;
  fetch(url: string, options?: FetchOptions): Promise<string>;

  registerTool(name: string, handler: ToolHandler): void;
  callTool(name: string, input: unknown): Promise<unknown>;
}

export interface HookAdapter {
  on(event: HookEvent, handler: HookHandler): void;
  once(event: HookEvent, handler: HookHandler): void;
  off(event: HookEvent, handler: HookHandler): void;
  emit(event: HookEvent, ctx: HookContext): Promise<HookResult[]>;
  removeAllListeners(event?: HookEvent): void;
}

export interface AgentAdapter {
  dispatch(config: AgentConfig, task: string, context?: string): Promise<AgentResult>;
  list(): AgentConfig[];
  register(config: AgentConfig): void;
  unregister(name: string): void;
}

export interface ConfigAdapter {
  get<T = unknown>(key: string, defaultValue?: T): T;
  set(key: string, value: unknown): void;
  has(key: string): boolean;
  delete(key: string): void;
  getAll(): Record<string, unknown>;
  onChange(key: string, callback: (value: unknown) => void): () => void;
}

export interface SkillAdapter {
  load(name: string): Promise<SkillDefinition>;
  execute(name: string, workflow: string, input?: SkillInput): Promise<SkillOutput>;
  list(): SkillDefinition[];
  register(definition: SkillDefinition): void;
}

export interface PAIAdapter {
  readonly name: string;
  readonly version: string;
  readonly description: string;

  readonly tools: ToolAdapter;
  readonly hooks: HookAdapter;
  readonly agents: AgentAdapter;
  readonly config: ConfigAdapter;
  readonly skills: SkillAdapter;

  init(context: PAIContext): Promise<void>;
  destroy?(): Promise<void>;
}

// ─── Hook System ───────────────────────────────────────────────────────

export type HookEvent =
  | 'session:start'
  | 'session:end'
  | 'tool:pre'
  | 'tool:post'
  | 'agent:start'
  | 'agent:stop'
  | 'output:stop'
  | 'notification'
  | string; // extensible for platform-specific events

export type HookAction =
  | { type: 'allow' }
  | { type: 'deny'; reason: string }
  | { type: 'inject'; content: string }
  | { type: 'modify'; input?: unknown; output?: unknown };

export interface HookContext {
  event: HookEvent;
  sessionId: string;
  toolName?: string;
  toolInput?: unknown;
  toolOutput?: unknown;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export type HookHandler = (ctx: HookContext) => Promise<HookAction | void>;
export type HookResult = HookAction | { type: 'passthrough' };

// ─── Identity ──────────────────────────────────────────────────────────

export interface PrincipalIdentity {
  name: string;
  timezone: string;
  role: string;
  focus?: string;
  location?: string;
  career?: string;
  worldview?: string;
  keyPositions?: string[];
  personalInterests?: string[];
  workPatterns?: string[];
  preferences: {
    units: 'metric' | 'imperial';
    decisionStyle?: string;
  };
}

export interface DAIdentity {
  name: string;
  fullName: string;
  display?: string;
  color?: string;
  role: string;
  personality: string;
  writing: string;
  voiceId?: string;
  voiceIdAlt?: string;
  autonomy: {
    canInitiate: string[];
    mustAsk: string[];
  };
}

// ─── Telos (Life Goals) ────────────────────────────────────────────────

export interface TelosState {
  missions: string[];
  goals: string[];
  problems: string[];
  strategies: string[];
  narratives: string[];
  challenges: string[];
  coreModels: string[];
  contextFilter: string;
}

// ─── Memory System ─────────────────────────────────────────────────────

export type MemoryTier = 'work' | 'learning' | 'knowledge';

export interface MemoryEntry {
  id: string;
  tier: MemoryTier;
  type: string;
  title: string;
  content: string;
  timestamp: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface MemoryState {
  work: MemoryEntry[];
  learning: MemoryEntry[];
  knowledge: MemoryEntry[];
}

// ─── Algorithm ─────────────────────────────────────────────────────────

export type AlgorithmMode = 'native' | 'algorithm' | 'minimal';
export type AlgorithmPhase =
  | 'observe'
  | 'think'
  | 'plan'
  | 'build'
  | 'execute'
  | 'verify'
  | 'learn';

export type EffortTier = 'E1' | 'E2' | 'E3' | 'E4' | 'E5';

export interface EffortConfig {
  tier: EffortTier;
  timeBudget: string;
  iscFloor: number;
  thinkingFloor: number;
  delegationFloor: number;
}

export const EFFORT_TIERS: Record<EffortTier, EffortConfig> = {
  E1: { tier: 'E1', timeBudget: '<90s',    iscFloor: 0,   thinkingFloor: 0, delegationFloor: 0 },
  E2: { tier: 'E2', timeBudget: '<3min',   iscFloor: 16,  thinkingFloor: 2, delegationFloor: 1 },
  E3: { tier: 'E3', timeBudget: '<10min',  iscFloor: 32,  thinkingFloor: 4, delegationFloor: 2 },
  E4: { tier: 'E4', timeBudget: '<30min',  iscFloor: 128, thinkingFloor: 6, delegationFloor: 2 },
  E5: { tier: 'E5', timeBudget: '<120min', iscFloor: 256, thinkingFloor: 8, delegationFloor: 4 },
};

export interface AlgorithmState {
  version: string;
  phase: AlgorithmPhase;
  mode: AlgorithmMode;
  tier: EffortTier;
  iteration: number;
  isaPath?: string;
  startedAt: string;
  updatedAt: string;
}

// ─── ISA (Ideal State Articulation) ────────────────────────────────────

export type ISCStatus = 'pending' | 'in-progress' | 'done' | 'blocked' | 'dropped';

export interface ISC {
  id: string;
  description: string;
  status: ISCStatus;
  probe?: string;
  result?: string;
}

export interface ISADecision {
  id: string;
  decision: string;
  rationale: string;
  timestamp: string;
}

export interface ISAState {
  slug: string;
  path: string;

  problem: string;
  vision: string;
  outOfScope: string[];
  principles: string[];
  constraints: string[];
  goal: string;

  criteria: ISC[];
  testStrategy?: string;
  features?: string[];
  decisions: ISADecision[];
  changelog?: string;
  verification?: string;

  status: 'active' | 'completed' | 'paused';
  createdAt: string;
  updatedAt: string;
}

// ─── Skills ────────────────────────────────────────────────────────────

export interface SkillDefinition {
  name: string;
  description: string;
  version?: string;
  trigger?: string;
  workflows: Record<string, WorkflowDefinition>;
  tools?: Record<string, string>;
  templates?: Record<string, string>;
}

export interface WorkflowDefinition {
  name: string;
  description: string;
  steps: string[];
}

export type SkillInput = Record<string, unknown>;
export interface SkillOutput {
  success: boolean;
  content: string;
  metadata?: Record<string, unknown>;
}

// ─── Agents ────────────────────────────────────────────────────────────

export interface AgentConfig {
  name: string;
  description: string;
  model?: string;
  systemPrompt?: string;
  allowedTools?: string[];
  maxTurns?: number;
  metadata?: Record<string, unknown>;
}

export interface AgentResult {
  output: string;
  success: boolean;
  duration?: number;
  metadata?: Record<string, unknown>;
}

// ─── Context (Assembled State) ─────────────────────────────────────────

export interface PAIContext {
  identity: {
    principal: PrincipalIdentity;
    da: DAIdentity;
  };
  telos: TelosState;
  memory: MemoryState;
  algorithm?: AlgorithmState;
  isa?: ISAState;
  workDir: string;
  sessionId: string;
  adapterName: string;
  metadata?: Record<string, unknown>;
}

// ─── Tool Support Types ────────────────────────────────────────────────

export interface DirEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size?: number;
  modifiedAt?: string;
}

export interface CommandOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeout?: number;
  stdin?: string;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
}

export interface SearchOptions {
  caseInsensitive?: boolean;
  filePattern?: string;
  maxResults?: number;
}

export interface SearchResult {
  file: string;
  line: number;
  column?: number;
  text: string;
}

export interface FetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
}

export type ToolHandler = (input: unknown) => Promise<unknown>;

// ─── Plugin System ─────────────────────────────────────────────────────

export interface PAIPlugin {
  name: string;
  version: string;
  description?: string;

  createAdapter(context: PAIContext): Promise<PAIAdapter>;
}

export type PluginFactory = () => PAIPlugin;
