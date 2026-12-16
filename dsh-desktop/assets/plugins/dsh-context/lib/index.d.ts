/**
 * dsh-context v0.95.3
 * A DeepSeek Harness plugin for context insight and management, with context dashboard and context command, for understanding how the context is made of, and how it evolves.
 * @author bowenliang123
 * @license Apache-2.0
 * @homepage https://github.com/bowenliang123/dsh-context
 * @built 2026-12-14T17:54:25+00:00
 * @commit 3b877189fd9b
 * @commit-date 2026-12-15T01:49:51+08:00
 */

import "zod";
import "@deepseek-ai/dsh-session";
import z$1 from "@deepseek-ai/schemastery";
import { MessagePort } from "node:worker_threads";
import { Context } from "@deepseek-ai/cordis";
interface ToolStart {
  start: number;
  day: string;
  name?: string;
  transport?: true;
}
interface ActivityState {
  days: Record<string, ActivityDay>;
  model?: string;
  provider?: string;
  stepStart?: number;
  lastTurn?: number;
  toolStarts?: Record<string, ToolStart | undefined>;
  skillCalls?: string[];
}
interface StoredHeaderTool {
  name: string;
  tokens: number;
  description?: string;
  plugin?: string;
  schema?: unknown;
}
interface StoredHeaderRecord {
  seq: number;
  time: number;
  system?: string;
  systemTokens?: number;
  tools: StoredHeaderTool[];
}
interface HeadersState {
  headers: StoredHeaderRecord[];
}
interface CommandStateRecord extends CommandRecord {
  call?: string;
}
interface AgentAlias {
  catalogName?: string;
  memberName?: string;
  catalogLabel?: string;
}
type WorkflowTodoStatus = 'pending' | 'in_progress' | 'completed';
type WorkflowTeamTaskStatus = WorkflowTodoStatus | 'deleted';
interface TimelineState {
  surface: SurfaceNode[];
  sums: Record<Category, number>;
  assistantReasoning: number;
  assistantAnswerTokens: number;
  assistantCallTokens: number;
  systemTokens: number;
  systems?: SystemPromptNode[];
  systemArchive?: SystemPromptNode[];
  toolsTokens: number;
  model?: string;
  provider?: string;
  reasoningEffort?: string;
  lastModel?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  requests: SlimRequestRecord[];
  turnRuns?: number;
  totals?: CumulativeTotals;
  events: ContextEventRecord[];
  archived: SurfaceNode[];
  cost?: SessionCostUsage;
  generatedReasoning?: number;
  generatedAnswerTokens?: number;
  generatedCallTokens?: number;
  humanInputs?: number;
  answers?: number;
  lastUser?: string;
  archiveFloor?: number;
  detailRev?: number;
  timing?: TimingTotals;
  stepStart?: {
    time: number;
    firstToken?: number;
  };
  stepWaits?: {
    start: number;
    end: number;
  }[];
  stepApprovals?: Record<string, number>;
  stepRequestSeq?: number;
  stepBeats?: number[];
  stepBeatsFull?: boolean;
  spans: TimingSpan[];
  stepSpans?: TimingSpan[];
  callNames: Record<string, {
    name: string;
    start: number;
    argsRaw?: string;
    transport?: true;
  }>;
  pendingShadowedSeqs?: number[];
  pendingShadowEventSeq?: number;
  fileOps: FileOpRecord[];
  fileOpsFloor?: number;
  commands: CommandStateRecord[];
  commandsFloor?: number;
  commandStats?: CommandStats;
  toolTally?: Record<string, number>;
  programTally?: Record<string, number>;
  commandCalls?: string[];
  commandCallsOverflow?: boolean;
  agents?: Record<string, AgentAlias>;
  todoItems?: Record<string, WorkflowTodoStatus>;
  teamTasks?: Record<string, WorkflowTeamTaskStatus>;
  pendingCodeCmds?: Record<string, CommandStateRecord[]>;
  pendingCodeOps?: Record<string, FileOpRecord[]>;
  pendingCodeStarts?: Record<string, number>;
}
interface CumulativeTotals {
  turns: number;
  steps: number;
  events: number;
  injects: number;
  compactions: number;
  prunes: number;
  modelSwitches: number;
  skills: Record<string, true>;
  lastTurn?: number;
}
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    contextTimeline: ContextTimeline;
    contextHeaders: ContextHeaders;
    contextActivity: ContextActivity;
  }
  interface SessionProjectionStateMap {
    contextTimeline: TimelineState;
    contextHeaders: HeadersState;
    contextActivity: ActivityState;
  }
}
type Category = 'user' | 'inject' | 'skill' | 'assistant' | 'tool';
interface SystemPromptSection {
  name: string;
  order?: number;
  state: 'active' | 'retired';
  contentIndex?: number;
  noticeIndex?: number[];
}
interface SystemPromptNode {
  seq: number;
  time: number;
  tokens: number;
  position?: number;
  gone?: number;
  sections?: SystemPromptSection[];
  reset?: boolean;
  complete?: boolean;
  rebuilt?: boolean;
}
interface TimelineCounts {
  turns: number;
  steps: number;
  injects: number;
  compactions: number;
  prunes: number;
  skills?: number;
  events?: number;
  modelSwitches?: number;
}
interface TimelineLast {
  seq: number;
  total: number;
  prompt?: number;
}
interface ActivityTally {
  n: number;
  last: number;
}
interface ActivityDay {
  tokens: number;
  requests: number;
  cost?: SessionCostUsage;
  turns?: number;
  toolCalls?: number;
  toolsMs?: number;
  wallMs?: number;
  skills?: Record<string, ActivityTally>;
  tools?: Record<string, ActivityTally>;
  cmds?: Record<string, ActivityTally>;
}
interface ContextActivity {
  days: Record<string, ActivityDay>;
}
interface SkillInfo {
  name: string;
  description: string;
  path?: string;
  source?: string;
}
type DefaultGranularity = 'step' | 'turn';
type DefaultTimelineMode = 'total' | 'delta';
type DefaultTimelineMetric = 'duration' | 'tps' | 'cache' | 'none';
type DefaultDeltaBase = 'step' | 'turn';
type DefaultFileSort = 'count' | 'lines' | 'latest' | 'path' | 'name';
type DefaultToolSort = 'size' | 'count' | 'name';
type DefaultPlacement = 'all' | 'tab' | 'sidebar' | 'hide';
type ShowHide = 'show' | 'hide';
type InsightsEntry = ShowHide;
type OverviewAutoSteps = 'off' | '100' | '200' | '300';
type DefaultOverviewRange = 'today' | '7d' | '30d';
type FleetTab = ShowHide;
type SessionPanelCard = ShowHide;
interface PluginSettings {
  defaultPlacement: DefaultPlacement;
  defaultGranularity: DefaultGranularity;
  defaultTimelineMode: DefaultTimelineMode;
  defaultTimelineMetric: DefaultTimelineMetric;
  defaultDeltaBase: DefaultDeltaBase;
  defaultToolSort: DefaultToolSort;
  defaultFileSort: DefaultFileSort;
  insightsEntry: InsightsEntry;
  overviewAutoSteps: OverviewAutoSteps;
  defaultOverviewRange: DefaultOverviewRange;
  fleetTab: FleetTab;
  sessionPanelCard: SessionPanelCard;
  balanceSource: BalanceSource;
  promptPrefix: string;
  promptSuffix: string;
}
interface SurfaceNodeWindow {
  nodes: SurfaceNode[];
  droppedNodes: number;
  archive: SurfaceNode[];
  surfaceFloor?: number;
  archiveFloor?: number;
}
interface Snapshot extends SurfaceNodeWindow {
  ok: boolean;
  unsupported?: {
    current: string;
    minimum: string;
  };
  model?: string;
  provider?: string;
  reasoningEffort?: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  current: {
    system: number;
    tools: number;
    user: number;
    inject: number;
    skill: number;
    assistant: number;
    assistantReasoning?: number;
    assistantAnswerTokens?: number;
    assistantCallTokens?: number;
    tool: number;
    total: number;
  };
  images?: number;
  generatedReasoning?: number;
  generatedAnswerTokens?: number;
  generatedCallTokens?: number;
  toolCalls?: number;
  toolTally?: Record<string, number>;
  programTally?: Record<string, number>;
  skillNames?: string[];
  humanInputs?: number;
  answers?: number;
  lastUser?: string;
  counts?: TimelineCounts;
  last?: TimelineLast;
  detailRev?: number;
  requests: RequestRecord[];
  events: ContextEventRecord[];
  cost?: SessionCostUsage;
  timing?: TimingTotals;
  systems?: SystemPromptNode[];
  systemArchive?: SystemPromptNode[];
  fileOps?: FileOpRecord[];
  fileOpsFloor?: number;
  commands?: CommandRecord[];
  commandsFloor?: number;
  commandStats?: CommandStats;
  spans?: TimingSpan[];
  costRead?: SessionCostRead;
}
interface CostPriceRate {
  hit: number;
  miss: number;
  write: number;
  out: number;
}
type CostConfidence = 'high' | 'medium' | 'low';
interface CostPriceFace {
  provider: string;
  model: string;
  rate: CostPriceRate;
  via: string;
  confidence: CostConfidence;
  canonical?: string;
}
interface CostPriceMiss {
  provider: string;
  model: string;
  reason: string;
  candidates?: number;
}
interface SessionCostRead {
  usd: number | null;
  ready: boolean;
  faces?: CostPriceFace[];
  misses?: CostPriceMiss[];
}
interface ContextTimelineDetail extends SurfaceNodeWindow {
  rev: number;
  head?: ContextTimeline;
  requests: RequestRecord[];
  events: ContextEventRecord[];
  systemArchive?: SystemPromptNode[];
  fileOps?: FileOpRecord[];
  fileOpsFloor?: number;
  commands?: CommandRecord[];
  commandsFloor?: number;
  commandStats?: CommandStats;
  spans?: TimingSpan[];
}
type CommandStatus = 'running' | 'completed' | 'failed' | 'killed';
interface CommandRecord {
  seq: number;
  resultSeq?: number;
  time: number;
  tool: string;
  cmd?: string;
  cmdTruncated?: true;
  description?: string;
  cwd?: string;
  timeoutMs?: number;
  background?: true;
  sandbox?: string;
  codeMode?: true;
  parent?: number;
  turn?: number;
  step?: number;
  start: number;
  end?: number;
  status: CommandStatus;
  exit?: number;
  exitInferred?: true;
  signal?: string;
  timedOut?: true;
  stopped?: true;
  denied?: true;
  err: boolean;
  outChars?: number;
  outTruncated?: true;
  stderr?: true;
  derived?: true;
  gone?: number;
}
interface CommandStats {
  runs: number;
  failed: number;
  ms: number;
  bg: number;
}
interface FileOpRecord {
  seq: number;
  path: string;
  kind: 'read' | 'write' | 'search';
  tool: string;
  time?: number;
  err: boolean;
  added: number;
  removed: number;
  detail?: string;
  hits?: number;
  read?: {
    start: number;
    count: number;
  } | {
    count: number;
    est: true;
  };
  parent?: number;
  program?: string;
  pattern?: true;
  gone?: number;
}
type ContextTimeline = Snapshot;
interface TimingSpan {
  kind: 'ttft' | 'reasoning' | 'text' | 'toolarg' | 'tools' | 'other';
  start: number;
  end: number;
}
interface CostBucketTotals {
  uncached: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}
interface ToolTimingTotals {
  calls: number;
  ms: number;
}
interface TimingTotals {
  wallMs: number;
  ttftMs: number;
  genMs: number;
  reasoningMs?: number;
  reasoningBlocks?: number;
  textMs?: number;
  textBlocks?: number;
  toolArgMs?: number;
  toolArgBlocks?: number;
  speedTokens?: number;
  speedMs?: number;
  calls: number;
  toolsMs: number;
  toolBusyMs?: number;
  idleMs?: number;
  toolCalls: number;
  tools: Record<string, ToolTimingTotals>;
}
interface CostModelUsage {
  peak?: CostBucketTotals;
  off?: CostBucketTotals;
}
interface SessionCostUsage {
  [provider: string]: {
    [model: string]: CostModelUsage;
  };
}
interface SurfaceNode {
  seq: number;
  time?: number;
  cat: Category;
  tokens: number;
  reasoning?: number;
  answerTokens?: number;
  callTokens?: number;
  imgs?: number;
  gone?: number;
  form?: string;
  name?: string;
  text?: string;
  tool?: string;
  err?: boolean;
  skill?: string;
  calls?: string[];
  agent?: string;
}
interface SlimRequestRecord {
  turn?: number;
  step?: number;
  time: number;
  seq: number;
  total: number;
  prompt?: number;
  activeMs?: number;
}
interface RequestRecord extends SlimRequestRecord {
  system: number;
  tools: number;
  user: number;
  inject: number;
  assistant: number;
  tool: number;
  skill?: number;
  cacheRead?: number;
  output?: number;
  tps?: number;
  stepCount?: number;
  net?: number;
}
interface ContextEventRecord {
  seq: number;
  ord?: number;
  time: number;
  kind: 'compaction' | 'prune' | 'inject' | 'model' | 'mode' | 'agent' | 'goal-create' | 'goal-complete' | 'todo-add' | 'todo-done' | 'ask' | 'team-task-create' | 'team-task-complete';
  form?: string;
  tokens?: number;
  grossTokens?: number;
  count?: number;
  sub?: string;
  name?: string;
  agent?: string;
  detail?: string;
  items?: string[];
  from?: string;
  to?: string;
  fromTurn?: number;
  fromStep?: number;
  turn?: number;
  step?: number;
}
interface HeaderTool {
  name: string;
  tokens: number;
  plugin?: string;
}
interface HeaderRecord {
  seq: number;
  time: number;
  systemTokens?: number;
  tools: HeaderTool[];
}
interface ContextHeaders {
  headers: HeaderRecord[];
}
interface PlatformBalanceEntry {
  currency: string;
  total: number;
  granted: number;
  toppedUp: number;
}
interface PlatformBalance {
  isAvailable: boolean;
  balances: PlatformBalanceEntry[];
}
type BalanceSource = 'account' | 'api';
declare const DEFAULT_BOUNDS: {
  maxRequestSteps: number;
  maxKeptTurns: number;
  maxEvents: number;
  maxNodes: number;
  maxArchiveNodes: number;
  maxFileOps: number;
  maxCommands: number;
  maxSpans: number;
  maxCommandChars: number;
};
type FoldBounds = typeof DEFAULT_BOUNDS & {
  headOnly?: boolean;
};
export type Config = Partial<FoldBounds> & Partial<PluginSettings>;
export declare const Config: z$1<Schemastery.ObjectS<NoInfer<{
  maxRequestSteps: z$1<number, number, "defined">;
  maxKeptTurns: z$1<number, number, "defined">;
  maxEvents: z$1<number, number, "defined">;
  maxNodes: z$1<number, number, "defined">;
  maxArchiveNodes: z$1<number, number, "defined">;
  maxFileOps: z$1<number, number, "defined">;
  maxCommands: z$1<number, number, "defined">;
  maxSpans: z$1<number, number, "defined">;
  maxCommandChars: z$1<number, number, "defined">;
  defaultPlacement: z$1<"all" | "hide" | "sidebar" | "tab", "all" | "hide" | "sidebar" | "tab", "defined">;
  defaultGranularity: z$1<"step" | "turn", "step" | "turn", "defined">;
  defaultTimelineMode: z$1<"delta" | "total", "delta" | "total", "defined">;
  defaultTimelineMetric: z$1<"cache" | "duration" | "none" | "tps", "cache" | "duration" | "none" | "tps", "defined">;
  defaultDeltaBase: z$1<"step" | "turn", "step" | "turn", "defined">;
  defaultToolSort: z$1<"count" | "name" | "size", "count" | "name" | "size", "defined">;
  defaultFileSort: z$1<"count" | "latest" | "lines" | "name" | "path", "count" | "latest" | "lines" | "name" | "path", "defined">;
  insightsEntry: z$1<"hide" | "show", "hide" | "show", "defined">;
  overviewAutoSteps: z$1<"100" | "200" | "300" | "off", "100" | "200" | "300" | "off", "defined">;
  defaultOverviewRange: z$1<"30d" | "7d" | "today", "30d" | "7d" | "today", "defined">;
  fleetTab: z$1<"hide" | "show", "hide" | "show", "defined">;
  sessionPanelCard: z$1<"hide" | "show", "hide" | "show", "defined">;
  balanceSource: z$1<"account" | "api", "account" | "api", "defined">;
  promptPrefix: z$1<string, string, "defined">;
  promptSuffix: z$1<string, string, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
  maxRequestSteps: z$1<number, number, "defined">;
  maxKeptTurns: z$1<number, number, "defined">;
  maxEvents: z$1<number, number, "defined">;
  maxNodes: z$1<number, number, "defined">;
  maxArchiveNodes: z$1<number, number, "defined">;
  maxFileOps: z$1<number, number, "defined">;
  maxCommands: z$1<number, number, "defined">;
  maxSpans: z$1<number, number, "defined">;
  maxCommandChars: z$1<number, number, "defined">;
  defaultPlacement: z$1<"all" | "hide" | "sidebar" | "tab", "all" | "hide" | "sidebar" | "tab", "defined">;
  defaultGranularity: z$1<"step" | "turn", "step" | "turn", "defined">;
  defaultTimelineMode: z$1<"delta" | "total", "delta" | "total", "defined">;
  defaultTimelineMetric: z$1<"cache" | "duration" | "none" | "tps", "cache" | "duration" | "none" | "tps", "defined">;
  defaultDeltaBase: z$1<"step" | "turn", "step" | "turn", "defined">;
  defaultToolSort: z$1<"count" | "name" | "size", "count" | "name" | "size", "defined">;
  defaultFileSort: z$1<"count" | "latest" | "lines" | "name" | "path", "count" | "latest" | "lines" | "name" | "path", "defined">;
  insightsEntry: z$1<"hide" | "show", "hide" | "show", "defined">;
  overviewAutoSteps: z$1<"100" | "200" | "300" | "off", "100" | "200" | "300" | "off", "defined">;
  defaultOverviewRange: z$1<"30d" | "7d" | "today", "30d" | "7d" | "today", "defined">;
  fleetTab: z$1<"hide" | "show", "hide" | "show", "defined">;
  sessionPanelCard: z$1<"hide" | "show", "hide" | "show", "defined">;
  balanceSource: z$1<"account" | "api", "account" | "api", "defined">;
  promptPrefix: z$1<string, string, "defined">;
  promptSuffix: z$1<string, string, "defined">;
}>>, "plain">;
type FoldPort = Pick<MessagePort, 'on' | 'postMessage'>;
export declare function startFoldWorkerChannel(port?: FoldPort | null): void;
export declare const name = "dsh-context";
export declare const inject: string[];
export declare function apply(ctx: Context, config: Config): void;
export type { ActivityDay, ActivityState, Category, ContextActivity, ContextEventRecord, ContextHeaders, ContextTimeline, ContextTimelineDetail, HeaderRecord, HeaderTool, HeadersState, PlatformBalance, PlatformBalanceEntry, RequestRecord, SkillInfo, Snapshot, SurfaceNode, TimelineCounts, TimelineLast, TimelineState };