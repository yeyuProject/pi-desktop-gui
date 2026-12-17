import type { TeamLink, TeamSettings, TeamSnapshot, TeamRole, TeamRoleInput } from './team';
import type { PlanSnapshot } from './plan';
import type { AskAnswer, AskRequest } from './ask';
import type { GoalDraft, GoalStartInput } from './goal-input';
import type { AppDialog, AppMenuId } from './app-dialogs';
import type { ApprovalMode, ApprovalRequest, ApprovalGrant } from './approval';
import type { AttachmentInfo } from './attachments';
import type { CheckpointSummary, CheckpointPreview } from './checkpoints';
import type { AgentRulesFile } from './workspace';
import type { Theme, UiStyle } from './window-theme';
import type { Material, MaterialEnvironment } from './material';
import type { PromptTemplateInput, PromptTemplateDocument } from './prompts';
import type { LocalUsageSummary } from './usage';
import type { PiCompatibility } from './pi-version';
import type { UpdateState } from './app-update';
import type { ModelErrorDescription, ModelErrorKind } from './errors';
import type { DraftSnippet } from './draft';
import type { DraftQuote } from './message-content';
import type { SideChat, SideChatRequest } from './side-chat';
import type { GoalAction, GoalSnapshot } from './goal';
export type { DraftQuote } from './message-content';
import type { NestedToolCalls } from '@earendil-works/pi-ai';
export type { DraftSnippet } from './draft';
export type { ApprovalMode, ApprovalRequest } from './approval';
export type RunStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'waiting'
  | 'retrying'
  | 'compacting'
  | 'stopping'
  | 'completed'
  | 'stopped'
  | 'error'
  | 'interrupted';
export type SendMode = 'steer' | 'followUp';
export interface Project {
  id: string;
  name: string;
  path: string;
  trusted: boolean;
  teamRoleApprovals?: Record<string, string>;
  approvalMode?: ApprovalMode;
  createdAt: number;
}
export interface Session {
  teamEnabled?: boolean;
  teamHintSeen?: boolean;
  team?: TeamLink;
  historyNotice?: string;
  id: string;
  projectId?: string;
  sectionId?: string;
  title: string;
  file?: string;
  draft: string;
  draftGoal?: GoalDraft;
  attachments: string[];
  images?: DraftImage[];
  draftSnippets?: DraftSnippet[];
  draftQuotes?: DraftQuote[];
  stats?: { tokens?: number; cost?: number };
  sideUsage?: { tokens: number; cost: number; updatedAt: number };
  cwd?: string;
  createdAt?: number;
  updatedAt: number;
  lastStatus: RunStatus;
  scrollTop?: number;
  expandedTools?: string[];
  unread?: boolean;
  pinned?: boolean;
  model?: { provider: string; id: string };
  thinking?: string;
  approvalMode?: ApprovalMode;
}
export interface SidebarView {
  groupBy: 'project' | 'time' | 'status' | 'none';
  sortBy: 'updated' | 'created' | 'title';
  pinnedGroup: boolean;
  foldOlder: boolean;
  teamMembers: boolean;
}
export interface SidebarSection {
  id: string;
  name: string;
  createdAt: number;
}
export interface SessionMoveOptions {
  requireConfirmation?: boolean;
  sectionId?: string;
}
export interface Settings {
  sidebarView?: SidebarView;
  team: TeamSettings;
  piPath: string;
  nodePath: string;
  agentDir: string;
  editorPath: string;
  provider: string;
  modelId: string;
  thinking: string;
  theme: Theme;
  uiStyle: UiStyle;
  material?: Material;
  solidOnBattery?: boolean;
  expandThinking: boolean;
  fontScale: number;
  sidebarWidth: number;
  inspectorWidth: number;
  sideChatWidth?: number;
  inspectorSplit: number;
  onboardingDone: boolean;
  notifyOnFinish: boolean;
  autoDownloadUpdates: boolean;
  updateProxy?: string;
  updateMirror?: string;
  notifyOnApproval?: boolean;
  notifyOnError?: boolean;
  /** 在对话里标出知溯知识库中问过的词，悬停显示解释。 */
  lacunaEnabled: boolean;
  lacunaTerms: boolean;
}
export interface AppState {
  version: 1;
  appVersion?: string;
  projects: Project[];
  sessions: Session[];
  sections?: SidebarSection[];
  settings: Settings;
  selectedProjectId?: string;
  selectedSessionId?: string;
  piUpdate?: PiUpdateState;
}
export interface StateSnapshot {
  state: AppState;
  revision: number;
}
export interface IndexRecovery {
  corruptFile?: string;
  recoveredFrom?: string;
  backupAt?: number;
  discardedProjects: number;
  discardedSessions: number;
  repairedSettings: number;
  restarted: boolean;
}
export interface StorageStatus {
  retryable?: boolean;
  writable: boolean;
  problem?: string;
  recovery?: IndexRecovery;
  newerFormat?: { version: number; appVersion?: string };
}
export interface ContentBlock {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  [key: string]: unknown;
}
export interface Message {
  role: string;
  content: string | ContentBlock[];
  timestamp?: number;
  durationMs?: number;
  toolCallId?: string;
  toolName?: string;
  nestedCalls?: NestedToolCalls;
  isError?: boolean;
  stopReason?: string;
  errorMessage?: string;
  [key: string]: unknown;
}
export interface ToolActivity {
  id: string;
  parentToolCallId?: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  output: string;
  startedAt: number;
  durationMs?: number;
  patch?: string;
}
export interface ExtensionDialog {
  id: string;
  createdAt?: number;
  method: 'select' | 'confirm' | 'input' | 'editor';
  title: string;
  /** Present when the dialog is a tool approval request from the desktop bridge. */
  approval?: ApprovalRequest;
  ask?: AskRequest;
  message?: string;
  options?: string[];
  placeholder?: string;
  prefill?: string;
  expiresAt?: number;
}
export interface ExtensionResponse {
  value?: string;
  confirmed?: boolean;
  cancelled?: boolean;
  ask?: AskAnswer;
  skipped?: boolean;
}
export interface Model {
  id: string;
  provider: string;
  name: string;
  reasoning?: boolean;
  contextWindow?: number;
  input?: string[];
}
export interface ImageAttachment {
  id: string;
  name: string;
  data: string;
  mimeType: string;
}
/** Draft indexes and state broadcasts carry references, never image bodies. */
export interface DraftImage extends Omit<ImageAttachment, 'data'> {
  data?: string;
  file?: string;
  bytes?: number;
}
export interface PiCommand {
  name: string;
  description?: string;
  source: string;
  sourceInfo?: { path: string; scope?: string };
  argumentHint?: string;
}
export interface TreeEntry {
  id: string;
  parentId: string | null;
  type: string;
  role?: string;
  text: string;
  label?: string;
  depth: number;
  active: boolean;
}
export type ConfigKind = 'settings' | 'models' | 'mcp';
export interface ConfigDocument {
  text: string;
  revision: string;
  path: string;
  error?: string;
}
/** Returned only after the configuration file has been persisted successfully. */
export interface ConfigSaveResult {
  applied: boolean;
  deferred?: boolean;
  warning?: string;
}
export interface ResourceItem {
  path: string;
  enabled: boolean;
  kind: 'extensions' | 'skills' | 'prompts' | 'themes';
  name?: string;
  description?: string;
  argumentHint?: string;
  promptEditable?: boolean;
  metadata: { source: string; scope: string; origin: string; baseDir?: string };
}
export interface ResourceCatalog {
  resources: ResourceItem[];
  packages: { source: string; scope: string; installedPath?: string }[];
  tools: { name: string; description: string }[];
  activeTools: string[];
}
export interface ProviderInfo {
  id: string;
  name: string;
  configured: boolean;
  authSource?: 'stored' | 'runtime' | 'environment' | 'fallback' | 'models_json_key' | 'models_json_command';
  oauth: boolean;
  apiKey: boolean;
}
export interface Runtime {
  team?: TeamSnapshot[];
  goal?: GoalSnapshot | null;
  plan?: PlanSnapshot | null;
  planUpdateRequest?: number;
  goalOpenRequest?: number;
  sessionId?: string;
  status: RunStatus;
  messages: Message[];
  tools: ToolActivity[];
  steering: string[];
  followUp: string[];
  dialogs: ExtensionDialog[];
  notices: string[];
  widgets: Record<string, string[]>;
  statuses: Record<string, string>;
  models: Model[];
  modelsLoaded: boolean;
  modelsLoading: boolean;
  thinkingLevels: string[];
  model?: Model;
  thinking?: string;
  /** Saved selection for the next user task; the active task keeps model/thinking above. */
  nextTask?: { model: Model; thinking: string; thinkingLevels: string[] };
  configurationPending?: boolean;
  error?: string;
  errorKind?: ModelErrorKind;
  errorCount?: number;
  startedAt?: number;
  connected: boolean;
  stats?: {
    /** Cumulative usage across the full Pi session, including compacted history. */
    tokens?: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    cost?: number;
    contextPercent?: number;
    contextTokens?: number;
    contextWindow?: number;
  };
  /** Transient estimate for the in-flight assistant response; never persisted as session usage. */
  liveUsage?: { outputTokens: number; inputTokens?: number };
  notifications?: RuntimeNotification[];
  historyNotice?: string;
  retry?: {
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    startedAt: number;
    phase: 'delay' | 'requesting';
    requestedAt?: number;
    error?: string;
  };
  diagnostic: string[];
  stopStartedAt?: number;
  commands: PiCommand[];
  cwd?: string;
  title?: string;
  auth?: { message: string; url?: string; code?: string };
  widgetPlacements?: Record<string, string>;
  autoCompaction?: boolean;
  autoRetry?: boolean;
  approvalMode?: ApprovalMode;
  approvalGrants?: ApprovalGrant[];
  steeringMode?: string;
  followUpMode?: string;
  crash?: {
    cleanup: 'checking' | 'confirmed' | 'unconfirmed';
    code: number | null;
    signal: string | null;
    lastTool?: { name: string; target: string; seconds: number };
    log: string[];
    at: number;
    repeated: boolean;
  };
}
export interface RuntimeNotification {
  id: number;
  text: string;
  level: 'info' | 'warning' | 'error';
}
export interface PiSessionInfo {
  file: string;
  name?: string;
  cwd: string;
  preview: string;
  updatedAt: number;
}
export interface SessionMatch {
  sessionId: string;
  snippet: string;
}
export type MessageAction = 'edit' | 'regenerate' | 'fork';
export interface Environment {
  lacunaPackage?: string;
  piPath: string;
  version?: string;
  supported: boolean;
  compatibility: PiCompatibility;
  nodePath?: string;
  piUpdateRestriction?: 'development' | 'standalone';
  git?: string;
  bash?: string;
  agentDir: string;
  authExists: boolean;
  modelsExist: boolean;
  errors: string[];
}
export interface PiUpdateState {
  status: 'idle' | 'checking' | 'available' | 'current' | 'error' | 'updating' | 'failed';
  current?: string;
  latest?: string;
  packageName?: string;
  note?: string;
  checkedAt?: number;
  error?: string;
  output?: string[];
  seenVersion?: string;
  canRetryStop?: boolean;
  blockedReason?: string;
}
export interface FileItem {
  path: string;
  name: string;
  directory: boolean;
  size?: number;
}
export interface FilePreview {
  path: string;
  text: string;
  size: number;
  truncated: boolean;
  binary: boolean;
}
export interface Change {
  path: string;
  oldPath?: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
  existedBeforeRun: boolean;
}
export interface Changes {
  git: boolean;
  checkpoints: CheckpointSummary[];
  branch?: string;
  head?: string;
  files: Change[];
  baselineAvailable: boolean;
  baselineInvalid?: boolean;
  omitted: string[];
  error?: string;
}
export interface FileDiff {
  path: string;
  patch: string;
  before: string;
  after: string;
  unavailable?: string;
}
/**
 * Incremental runtime update. Only changed fields are sent; `messages` and `tools` replace the
 * receiver's arrays from `messagesFrom` / `toolsFrom` onwards (a full resync uses 0).
 */
export type RuntimePatch = Partial<Omit<Runtime, 'messages' | 'tools'>> & {
  messageTail?: { index: number; blocks: { at: number; block: ContentBlock; from?: number }[] };
  removed?: (keyof Runtime)[];
  messagesFrom: number;
  messages: Message[];
  messageCount: number;
  toolsFrom: number;
  tools: ToolActivity[];
  toolCount: number;
};
export type AppEvent =
  | { type: 'flushDraft'; id: string }
  | { type: 'sideChat'; chat: SideChat }
  | { type: 'sideChatDelta'; sessionId: string; id: string; text: string }
  | { type: 'action'; action: import('./workbench-actions').WorkbenchAction }
  | { type: 'appDialog'; dialog: AppDialog }
  | { type: 'appDialogsCancelled' }
  | { type: 'workspaceChanged'; projectId: string; changedPaths?: string[] }
  | ({ type: 'state' } & StateSnapshot)
  | { type: 'storage'; storage: StorageStatus }
  | { type: 'update'; update: UpdateState }
  | { type: 'piUpdate'; piUpdate: PiUpdateState }
  | { type: 'runtime'; runtime: Runtime }
  | { type: 'environment'; environment: Environment }
  | { type: 'materialEnvironment'; materialEnvironment: MaterialEnvironment }
  | { type: 'runtimeRemoved'; sessionId: string }
  | { type: 'runtimePatch'; patch: RuntimePatch }
  | { type: 'lacunaChanged'; root: string; revision: number; scope: 'nodes' | 'routes' };
/** Apply a patch; arrays before the change point keep their identity so the UI can skip them. */
// A hint must not retain an entire chain of earlier streaming snapshots.
export const messageArrayChanges = new WeakMap<Message[], { previous: WeakRef<Message[]>; from: number }>();
export function applyRuntimePatch(previous: Runtime, patch: RuntimePatch): Runtime {
  const { messagesFrom, messages, messageCount, toolsFrom, tools, toolCount, removed, messageTail, ...rest } =
    patch;
  const sameSession = previous.sessionId === patch.sessionId;
  const applyItems = <T>(before: T[], from: number, changed: T[], count: number) => {
    if (sameSession && from === before.length && changed.length === 0 && count === before.length)
      return before;
    return (sameSession ? before.slice(0, from) : []).concat(changed).slice(0, count);
  };
  const next: Runtime = {
    ...(sameSession ? previous : emptyRuntime()),
    ...rest,
    messages: applyItems(previous.messages, messagesFrom, messages, messageCount),
    tools: applyItems(previous.tools, toolsFrom, tools, toolCount),
  };
  if (sameSession && messageTail) {
    const message = next.messages[messageTail.index];
    if (message && Array.isArray(message.content)) {
      const content = [...message.content];
      for (const { at, block, from } of messageTail.blocks) {
        const field = block.type === 'text' ? 'text' : block.type === 'thinking' ? 'thinking' : undefined;
        content[at] =
          from !== undefined && field
            ? {
                ...block,
                [field]: String(content[at]?.[field] ?? '').slice(0, from) + String(block[field] ?? ''),
              }
            : block;
      }
      next.messages = [...next.messages];
      next.messages[messageTail.index] = { ...message, content };
    }
  }
  for (const key of removed ?? []) delete (next as unknown as Record<string, unknown>)[key];
  if (next.messages !== previous.messages)
    messageArrayChanges.set(next.messages, {
      previous: new WeakRef(previous.messages),
      from: sameSession ? Math.min(messagesFrom, messageTail?.index ?? Infinity) : 0,
    });
  return next;
}
export interface Bootstrap extends StateSnapshot {
  runtime: Runtime;
  environment?: Environment;
  materialEnvironment: MaterialEnvironment;
  dataDir: string;
  storage: StorageStatus;
  update: UpdateState;
  piUpdate?: PiUpdateState;
}
export interface ApiMap {
  logRendererError: { args: [string]; result: void };
  getToolOutput: { args: [string, string]; result: string };
  draftFlushed: { args: [string]; result: void };
  retryStorage: { args: []; result: void };
  rendererReady: { args: []; result: void };
  clearLocalData: { args: []; result: void };
  appDialogsReady: { args: []; result: void };
  respondAppDialog: { args: [id: string, response: number]; result: void };
  showAppMenu: { args: [id: AppMenuId, x: number, y: number]; result: void };
  bootstrap: { args: []; result: Bootstrap };
  navigationState: { args: []; result: StateSnapshot };
  checkUpdate: { args: []; result: void };
  downloadUpdate: { args: []; result: void };
  installUpdate: { args: []; result: void };
  checkPiUpdate: { args: []; result: void };
  seePiUpdate: { args: [version: string]; result: void };
  updatePi: { args: []; result: string | undefined };
  retryPiUpdateStop: { args: []; result: void };
  addProject: { args: []; result: Project | null };
  renameProject: { args: [string, string]; result: void };
  removeProject: { args: [string]; result: void };
  trustProject: { args: [string, ('auto' | 'confirm')?]; result: void };
  newSession: { args: [projectId?: string]; result: Session };
  importSession: { args: [projectId?: string]; result: Session | null };
  selectSession: { args: [string]; result: void };
  renameSession: { args: [string, string]; result: void };
  sessionMoveStatus: { args: [string]; result: { reason: string } };
  previewSessionMove: { args: [string, string | null]; result: { detail: string; token: string } };
  moveSession: {
    args: [sessionId: string, targetProjectId: string | null, token?: string, options?: SessionMoveOptions];
    result: false | { warning?: string };
  };
  createSection: { args: [name: string, sessionId?: string]; result: SidebarSection };
  renameSection: { args: [id: string, name: string]; result: void };
  deleteSection: { args: [id: string]; result: { name: string; sessionCount: number } };
  setSessionSection: { args: [sessionId: string, sectionId: string | null]; result: void };
  deleteSession: { args: [string]; result: false | { trashed: boolean } };
  pinSession: { args: [string, boolean]; result: void };
  searchSessions: { args: [string]; result: SessionMatch[] };
  piSessions: { args: []; result: PiSessionInfo[] };
  openPiSession: { args: [string]; result: Session };
  setSessionModel: { args: [string, string, string]; result: void };
  setSessionThinking: { args: [string, string]; result: void };
  messageAction: { args: [string, MessageAction, 'user' | 'assistant', number]; result: void };
  abortRetry: { args: [sessionId: string]; result: void };
  setTeamEnabled: { args: [string, boolean]; result: void };
  stopTeamMember: { args: [leadId: string, memberId?: string]; result: void };
  listTeamRoles: { args: [string]; result: TeamRole[] };
  readTeamRole: { args: [string, 'user' | 'project', string]; result: { role: TeamRole; text: string } };
  saveTeamRole: { args: [string, TeamRoleInput]; result: TeamRole };
  deleteTeamRole: { args: [string, 'user' | 'project', string, string]; result: void };
  setApprovalMode: { args: [string, ApprovalMode]; result: void };
  revokeApproval: { args: [string, string?]; result: void };
  checkpoints: { args: [string]; result: CheckpointSummary[] };
  checkpointPreview: { args: [string, string]; result: CheckpointPreview };
  revertCheckpoint: { args: [string, string, string[], string]; result: string[] };
  revertPreview: { args: [string]; result: CheckpointPreview };
  undoLastRestore: { args: [string]; result: string[] };
  revertChanges: {
    args: [string, string[] | null, { sessionId: string; checkpointId?: string; revision?: string }?];
    result: string[];
  };
  setEntryLabel: { args: [string, string, string]; result: void };
  saveDraft: {
    args: [string, string, string[], ImageAttachment[]?, DraftSnippet[]?, DraftQuote[]?];
    result: void;
  };
  sideChatRead: { args: [string]; result: SideChat };
  sideChatSend: { args: [string, SideChatRequest]; result: void };
  sideChatStop: { args: [string]; result: void };
  sideChatClear: { args: [string]; result: void };
  sideChatContinue: { args: [string, string]; result: Session };
  saveDraftGoal: { args: [string, GoalDraft | null]; result: void };
  flushDraft: { args: []; result: void };
  consumeDraft: { args: [string, string, string[], ImageAttachment[]]; result: void };
  saveView: { args: [string, number, string[]]; result: void };
  readHistory: { args: [string]; result: Message[] };
  readDraftImages: { args: [string]; result: ImageAttachment[] };
  detect: { args: []; result: Environment };
  choosePath: { args: ['pi' | 'node' | 'agent' | 'editor']; result: string | null };
  saveSettings: { args: [Omit<Partial<Settings>, 'sidebarView'>]; result: void };
  setSidebarView: { args: [view: SidebarView]; result: StateSnapshot };
  connect: { args: [string]; result: void };
  readModels: { args: [string]; result: Model[] };
  recover: { args: [string, string?]; result: void };
  testConnection: {
    args: [string];
    result:
      | { ok: true; elapsed: number; text: string }
      | { ok: false; error: ModelErrorDescription; details: string };
  };
  send: { args: [string, string, string[], SendMode, ImageAttachment[]?, GoalStartInput?]; result: void };
  openGoal: { args: [sessionId: string]; result: void };
  goalAction: { args: [sessionId: string, action: GoalAction]; result: void };
  pickImages: { args: []; result: ImageAttachment[] };
  projectImage: { args: [string, string]; result: ImageAttachment | null };
  sessionTree: { args: [string]; result: TreeEntry[] };
  branchSession: { args: [string, 'fork' | 'clone' | 'navigate', string?, boolean?, string?]; result: void };
  compact: {
    args: [string, string];
    result: { summary: string; tokensBefore: number; estimatedTokensAfter?: number };
  };
  piOption: {
    args: [string, 'autoCompaction' | 'autoRetry' | 'steeringMode' | 'followUpMode', boolean | string];
    result: void;
  };
  exportSession: { args: [string, 'html' | 'jsonl']; result: string | null };
  shareSession: { args: [string]; result: string | null };
  reloadPi: { args: [string]; result: void };
  resources: { args: [string]; result: ResourceCatalog };
  promptRead: { args: [string, string]; result: PromptTemplateDocument };
  promptSave: {
    args: [string, PromptTemplateInput, PromptTemplateDocument?];
    result: PromptTemplateDocument;
  };
  promptDelete: { args: [string, string, string]; result: void };
  usageSummary: { args: []; result: LocalUsageSummary };
  cleanupEmptySessions: { args: []; result: number | null };
  toggleResource: { args: [string, ResourceItem, boolean]; result: void };
  packageAction: { args: [string, 'install' | 'remove' | 'update', string, boolean]; result: boolean };
  providers: { args: [string]; result: ProviderInfo[] };
  login: { args: [string, string, 'oauth' | 'api_key']; result: void };
  logout: { args: [string, string]; result: boolean };
  cancelLogin: { args: [sessionId: string]; result: void };
  configRead: { args: [string, ConfigKind, boolean]; result: ConfigDocument };
  configSave: { args: [string, ConfigKind, boolean, ConfigDocument]; result: ConfigSaveResult };
  revealSessionDirectory: { args: [string]; result: void };
  openPiTerminal: { args: [string]; result: void };
  editDraft: { args: [string]; result: void };
  stop: { args: [sessionId: string]; result: void };
  stopAll: { args: []; result: void };
  clearQueue: { args: [sessionId: string]; result: void };
  forceStop: { args: [sessionId: string]; result: boolean };
  respond: {
    args: [sessionId: string, dialogId: string, ExtensionResponse];
    result: void;
  };
  files: { args: [string, string]; result: FileItem[] };
  searchFiles: { args: [string, string]; result: string[] };
  preview: { args: [string, string]; result: FilePreview };
  attachmentInfo: { args: [string, string[]]; result: AttachmentInfo[] };
  projectRules: { args: [string]; result: AgentRulesFile | undefined };
  editProjectRules: { args: [string]; result: void };
  createAgentRules: { args: [string]; result: AgentRulesFile };
  changes: {
    args: [string, ('all' | 'run')?, { sessionId: string; checkpointId?: string }?];
    result: Changes;
  };
  diff: {
    args: [string, string, 'all' | 'run', { sessionId: string; checkpointId?: string }?, string?];
    result: FileDiff;
  };
  cancelDiff: { args: [string]; result: void };
  openFile: { args: [string, string]; result: void };
  openProjectPath: { args: [string, string, 'open' | 'reveal']; result: 'opened' | 'revealed' };
  openResource: { args: [string, string]; result: void };
  referenceDropped: { args: [string, string[]]; result: { accepted: string[]; rejected: string[] } };
  openLink: { args: [string]; result: void };
  openMessageLink: { args: [string]; result: 'opened' | 'revealed' };
  copy: { args: [string]; result: void };
  copyImage: { args: [string]; result: void };
  exportOutput: { args: [sessionId: string]; result: string | null };
  diagnostics: { args: []; result: string };
  exportDiagnostics: { args: []; result: string | null };
  revealData: { args: []; result: void };
  quit: { args: []; result: void };
  lacunaStatus: { args: []; result: import('./lacuna').LacunaStatus };
  lacunaAnnotate: { args: [texts: string[]]; result: import('./lacuna').LacunaAnnotation[] };
  lacunaNode: { args: [id: string]; result: import('./lacuna').LacunaNode | null };
  lacunaGraph: { args: []; result: import('./lacuna').LacunaGraphResult };
  lacunaRoutes: { args: []; result: import('./lacuna/route').RouteItem[] };
  lacunaRoute: { args: [topic: string]; result: import('./lacuna/route').RouteResult };
  lacunaRouteEdit: { args: [topic: string, edit: import('./lacuna/route').RouteEdit]; result: void };
  lacunaRevealRoute: { args: [topic: string]; result: void };
}
export interface DesktopApi {
  platform: 'win32' | 'darwin' | 'linux' | string;
  invoke<K extends keyof ApiMap>(method: K, ...args: ApiMap[K]['args']): Promise<ApiMap[K]['result']>;
  onEvent(listener: (event: AppEvent) => void): () => void;
  pathForFile(file: File): string;
}
export const busy = (status: string) =>
  ['starting', 'running', 'waiting', 'retrying', 'compacting', 'stopping'].includes(status);
export const emptyRuntime = (): Runtime => ({
  goal: null,
  status: 'idle',
  messages: [],
  tools: [],
  steering: [],
  followUp: [],
  dialogs: [],
  notices: [],
  widgets: {},
  statuses: {},
  models: [],
  modelsLoaded: false,
  modelsLoading: false,
  thinkingLevels: [],
  connected: false,
  diagnostic: [],
  commands: [],
});
export function messageText(message: Pick<Message, 'content'>): string {
  return typeof message.content === 'string'
    ? message.content
    : (message.content ?? [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text ?? '')
        .join('\n');
}
