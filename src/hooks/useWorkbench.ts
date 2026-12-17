import { useTeamApprovals } from './useTeamApprovals';
import { parseGoalCommand, type GoalStartInput } from '../../shared/goal-input';
import { validateGoalObjective } from '../../shared/goal';
import { answerAskWithText } from '../../shared/ask';
import { useRuntime } from './useRuntime';
import { useHistory } from './useHistory';
import { useStableCallbacks } from './useStableCallbacks';
import { useDraft } from './useDraft';
import { useSideChat } from './useSideChat';
import { useShortcuts } from './useShortcuts';
import { useWorkspace } from './useWorkspace';
import { useEffect, useMemo, useRef, useState } from 'react';
import { TranscriptIndex } from '../lib/transcript-index';
import { builtinCommands } from '../lib/commands';
import {
  busy,
  messageText,
  type Session,
  type Message,
  type ToolActivity,
  type Settings,
  type ContentBlock,
  type MessageAction,
  type SidebarView,
} from '../../shared/types';
import { userMessageInput } from '../../shared/message-content';
import { DEFAULT_SIDEBAR_VIEW } from '../../shared/sidebar-view';
import { watchGlassLayers } from '../lib/glass';

import { readableError } from '../lib/format';
import { PI_SOURCE_URL } from '../../shared/pi-version';
import { notice as setNotice, dismissNotice } from '../lib/notice-store';

import { type MessageContext } from '../components/conversation/ChatMessage';
const api = window.desktop;
const noTools: ToolActivity[] = [];
const MIN_CONVERSATION_WIDTH = 520;
export interface OutgoingMessage {
  id: number;
  sessionId: string;
  text: string;
  images: number;
  /** Sent while a task was running: it joins the queue rather than the transcript. */
  queued: boolean;
  /** User messages already shown when this one was sent. */
  baseline: number;
  /** Pi has accepted it; waiting for the transcript entry to replace the placeholder. */
  accepted: boolean;
}
export function useWorkbench() {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false),
    [settingsTab, setSettingsTab] = useState('environment'),
    [prefs, setPrefs] = useState<Settings>();
  const {
    runtimes,
    state,
    stateRevision = 0,
    receivedState,
    receiveState,
    runtime,
    activities,
    sidebarActivities,
    anyRunning,
    environment,
    materialEnvironment,
    setEnvironment,
    piUpdate,
    storage,
    updates,
  } = useRuntime(setError, setPrefs);
  const [pendingSessions, setPendingSessions] = useState<Record<string, number>>({});
  /** The message just sent, shown until its real transcript entry or queue item arrives. */
  const [outgoing, setOutgoing] = useState<OutgoingMessage>();
  const outgoingSequence = useRef(0);
  const [selectionTransition, setSelectionTransition] = useState<{
    request: number;
    revision?: number;
    error?: string;
  }>();
  const [featureTab, setFeatureTab] = useState('');
  const [modelPickerRequest, setModelPickerRequest] = useState(0);
  const openModelPicker = () => setModelPickerRequest((value) => value + 1);
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('pi.sidebar') !== 'hidden'),
    [compact, setCompact] = useState(false),
    [sideChatOverlay, setSideChatOverlay] = useState(false),
    [inspector, setInspector] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]),
    [messageLimit, setMessageLimit] = useState(80),
    [newContent, setNewContent] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false),
    [searchQuery, setSearchQuery] = useState(''),
    [rename, setRename] = useState<
      (
        | { kind: 'project' | 'session' | 'section'; id: string; name: string }
        | { kind: 'new-section'; sessionId?: string; name: string }
      ) & { error?: string; saving?: boolean }
    >(),
    [menuId, setMenuId] = useState('');
  const [sidebarChanges, setSidebarChanges] = useState<Partial<SidebarView>[]>([]);
  const sidebarSave = useRef(Promise.resolve());
  const savedSidebarView = state?.settings.sidebarView ?? DEFAULT_SIDEBAR_VIEW;
  const sidebarView = useMemo(
    () => sidebarChanges.reduce<SidebarView>((view, change) => ({ ...view, ...change }), savedSidebarView),
    [savedSidebarView, sidebarChanges],
  );

  /**
   * 1. 先显示本次选择，排在已有保存请求后面。
   * 2. 用最近一次成功保存的设置提交本次改动。
   * 3. 取回新快照，或提示失败，再移除这次临时改动。
   */
  function changeSidebarView(change: Partial<SidebarView>) {
    // 1. 连续点选时，后一次选择立即可见。
    setSidebarChanges((current) => [...current, change]);
    sidebarSave.current = sidebarSave.current.then(async () => {
      // 2. 失败的改动不应被后续请求重新写入。
      const saved = receivedState.current.state?.settings.sidebarView ?? DEFAULT_SIDEBAR_VIEW;
      try {
        const snapshot = await api.invoke('setSidebarView', { ...saved, ...change });
        receiveState(snapshot.state, snapshot.revision);
      } catch (error) {
        setNotice('没能保存侧栏显示方式：' + readableError(error), { level: 'error' });
      } finally {
        // 3. 去掉已处理的第一项，后面等待保存的选择仍然显示。
        setSidebarChanges((current) => current.slice(1));
      }
    });
  }
  const notificationCursor = useRef<{ sessionId?: string; id: number }>({ id: 0 });
  /** Toasts raised by the shown session's runtime; they belong to that session and close on switch. */
  const runtimeNotices = useRef<number[]>([]);
  const [testResult, setTestResult] = useState(''),
    [diagnostic, setDiagnostic] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false),
    [dragging, setDragging] = useState(false);

  const thread = useRef<HTMLDivElement>(null),
    columns = useRef<HTMLDivElement>(null),
    inspectorPanel = useRef<HTMLElement>(null),
    autoScroll = useRef(true),
    stateRef = useRef(state),
    runtimeRef = useRef(runtime);
  const selectionRequest = useRef(0);
  const renderedSelectionRequest = selectionRequest.current;
  stateRef.current = state;
  runtimeRef.current = runtime;
  const selected = state?.sessions.find((s) => s.id === state.selectedSessionId),
    project = state?.projects.find((p) => p.id === state.selectedProjectId);
  const pending = Boolean(pendingSessions[selected?.id ?? '']);
  // Confirm current main state, then wait for that snapshot or a newer revision
  // to commit. Operation result IDs do not determine the selected session.
  const selectionChanging = Boolean(
    selectionTransition &&
    (selectionTransition.revision === undefined ||
      stateRevision < selectionTransition.revision ||
      stateRevision < (receivedState?.current.revision ?? stateRevision)),
  );
  useEffect(() => {
    if (selectionTransition && !selectionChanging)
      setSelectionTransition((current) =>
        current?.request === selectionTransition.request ? undefined : current,
      );
  }, [selectionTransition, selectionChanging]);
  function beginSelection() {
    const request = ++selectionRequest.current;
    setSelectionTransition({ request });
    return request;
  }
  async function settleSelection(request: number) {
    if (request !== selectionRequest.current) return false;
    try {
      const confirmed = await api.invoke('navigationState');
      if (request !== selectionRequest.current) return false;
      receiveState(confirmed.state, confirmed.revision);
      setSelectionTransition({ request, revision: confirmed.revision });
      return true;
    } catch (error) {
      if (request === selectionRequest.current)
        setSelectionTransition({
          request,
          error: `无法确认当前会话，请重新选择会话。${readableError(error)}`,
        });
      return false;
    }
  }
  const error = selectionTransition?.error ?? errors[selected?.id ?? ''] ?? errors[''] ?? '';
  function setError(value: string, id = selected?.id ?? '') {
    setErrors((previous) => ({ ...previous, '': '', [id]: value }));
  }
  function setPending(value: boolean, id = selected?.id ?? '') {
    setPendingSessions((previous) => ({
      ...previous,
      [id]: Math.max(0, (previous[id] ?? 0) + (value ? 1 : -1)),
    }));
  }
  const sessionEnabled =
    !selectionChanging &&
    piUpdate?.status !== 'updating' &&
    storage.writable &&
    (!runtime.crash || runtime.crash.cleanup === 'confirmed') &&
    Boolean(selected && (!selected.projectId || project?.trusted));
  const ownRuntime = runtime.sessionId === selected?.id,
    running = busy(runtime.status),
    ownRunning = ownRuntime && running;
  const modelLocked = !sessionEnabled || !runtime.models.length || (pending && !running);
  const draftState = useDraft({
    stateRef,
    selected,
    project,
    runtime,
    compact,
    inspector,
    setInspector,
    attempt,
    setError,
  });
  const {
    draft,
    attachments,
    images,
    sendMode,
    setFileQuery,
    setFileResults,
    setHideCommands,
    recall,
    input,
    persistDraft,
    focusComposer,
    composeDraft,
    flushDraft,
    isReadingAttachments,
    getDraftRevision,
    holdSentDraft,
    releaseSentDraft,
    restoreUnsentDraft,
    draftGoal,
    openGoalComposer,
    editGoal,
  } = draftState;
  const sideChat = useSideChat(selected, runtime, storage, draftState.addQuote);
  const workspace = useWorkspace({
    state,
    selected,
    project,
    runtime,
    ownRunning,
    setInspector,
    attempt,
    action,
    setNotice,
  });
  const { selectTab, inspectFile, checkpoints, openCheckpoint } = workspace;
  const [checkpointRevision, setCheckpointRevision] = useState(0);
  useEffect(() => {
    setCheckpointRevision((value) => value + 1);
  }, [checkpoints]);
  const { history, messages } = useHistory(selected, runtime, thread, autoScroll, setNewContent, setError);
  const approvals = useTeamApprovals(runtimes, runtime);
  const asks = useMemo(() => runtime.dialogs.filter((d) => d.ask), [runtime.dialogs]);
  const prompts = useMemo(() => runtime.dialogs.filter((d) => !d.approval && !d.ask), [runtime.dialogs]);
  const lastAssistant = messages.findLast((m) => m.role === 'assistant');
  const userMessages = useMemo(() => messages.filter((m) => m.role === 'user').length, [messages]);
  useEffect(() => {
    if (!outgoing?.accepted || outgoing.sessionId !== selected?.id) return;
    if (userMessages > outgoing.baseline) {
      setOutgoing(undefined);
      return;
    }
    // Some accepted prompts never add a user message (extensions may handle them).
    const timer = setTimeout(
      () => setOutgoing((current) => (current?.id === outgoing.id ? undefined : current)),
      15000,
    );
    return () => clearTimeout(timer);
  }, [outgoing, userMessages, selected?.id]);
  const actionsLocked = pending || running || !sessionEnabled;
  const visibleMessages = useMemo(() => messages.slice(-messageLimit), [messages, messageLimit]);
  const transcriptIndex = useMemo(() => new TranscriptIndex(), [selected?.id]);
  const transcript = useMemo(() => transcriptIndex.derive(messages), [transcriptIndex, messages]);
  const sentPrompts = transcript.prompts;

  async function attempt<T>(fn: () => Promise<T>, sessionId = selected?.id ?? ''): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      setError(readableError(e), sessionId);
      return undefined;
    }
  }
  async function action(fn: () => Promise<unknown>, sessionId = selected?.id ?? '') {
    setPending(true, sessionId);
    try {
      await attempt(fn, sessionId);
    } finally {
      setPending(false, sessionId);
    }
  }

  useEffect(() => {
    localStorage.setItem('pi.sidebar', sidebar ? 'visible' : 'hidden');
    if (!sidebar && document.activeElement?.closest('.sidebar')) {
      document.querySelector<HTMLButtonElement>('[aria-controls="project-sidebar"]')?.focus();
    }
  }, [sidebar]);
  // A side panel that would leave the conversation narrower than this overlays it instead.
  // Only the two outcomes are state, so resizing the window re-renders only when one changes.
  const inspectorSetting = state?.settings.inspectorWidth ?? 380,
    sideChatSetting = state?.settings.sideChatWidth ?? 360;
  useEffect(() => {
    if (!columns.current) return;
    const layout = (width: number) => {
      const inspectorWidth = Math.min(inspectorSetting, width * 0.48);
      const overlayInspector = width - inspectorWidth < MIN_CONVERSATION_WIDTH;
      setCompact(overlayInspector);
      setSideChatOverlay(
        width - sideChatSetting - (inspector && !overlayInspector ? inspectorWidth : 0) <
          MIN_CONVERSATION_WIDTH,
      );
    };
    const observer = new ResizeObserver(([entry]) => layout(entry.contentRect.width));
    observer.observe(columns.current);
    return () => observer.disconnect();
  }, [Boolean(state), inspector, inspectorSetting, sideChatSetting]);

  const appearance = settingsOpen && prefs ? prefs : state?.settings;
  const [reducedTransparency, setReducedTransparency] = useState(
    () => window.matchMedia('(prefers-reduced-transparency: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const onChange = () => setReducedTransparency(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  const glassRequested = appearance?.material === 'glass';
  const materialStatus = !glassRequested
    ? undefined
    : !materialEnvironment?.gpuCompositing
      ? '当前设备未启用显卡加速，已改用实色'
      : reducedTransparency
        ? '系统已开启降低透明度'
        : materialEnvironment.onBattery && appearance.solidOnBattery !== false
          ? '使用电池时已改用实色'
          : undefined;
  const glass = glassRequested && !materialStatus;
  useEffect(() => {
    if (!appearance) return;
    document.documentElement.dataset.theme = appearance.theme;
    document.documentElement.dataset.style = appearance.uiStyle;
    document.documentElement.dataset.platform = api.platform;
    document.documentElement.style.setProperty('--font-scale', String(appearance.fontScale));
    document.documentElement.style.setProperty('--sidebar-width', appearance.sidebarWidth + 'px');
    document.documentElement.style.setProperty('--inspector-width', appearance.inspectorWidth + 'px');
    document.documentElement.style.setProperty('--side-chat-width', (appearance.sideChatWidth ?? 360) + 'px');
  }, [appearance]);
  useEffect(() => {
    if (!glass) {
      delete document.documentElement.dataset.material;
      return;
    }
    document.documentElement.dataset.material = 'glass';
    return watchGlassLayers();
  }, [glass]);

  useEffect(() => {
    document.title = runtime.title || 'Pi Desktop';
  }, [runtime.title]);
  useEffect(() => {
    if (!selected) return;
    recall.current = -1;
    setFileQuery(null);
    setFileResults([]);
    if (!selected.projectId) setInspector(false);
    setMessageLimit(80);
    setExpanded(selected.expandedTools ?? []);
  }, [selected?.id]);

  useEffect(() => {
    if (!menuId) return;
    const outside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('.context-menu') && !target.closest('[aria-expanded="true"]')) setMenuId('');
    };
    document.addEventListener('mousedown', outside);
    return () => {
      document.removeEventListener('mousedown', outside);
    };
  }, [menuId]);

  useEffect(() => {
    const current = notificationCursor.current;
    const notifications = runtime.notifications ?? [];
    if (current.sessionId === runtime.sessionId) {
      for (const item of notifications)
        if (item.id > current.id) {
          const id = setNotice(item.text, { level: item.level });
          if (id !== undefined) runtimeNotices.current.push(id);
        }
    } else {
      for (const id of runtimeNotices.current) dismissNotice(id);
      runtimeNotices.current = [];
    }
    notificationCursor.current = {
      sessionId: runtime.sessionId,
      id: Math.max(
        current.sessionId === runtime.sessionId ? current.id : 0,
        ...notifications.map((item) => item.id),
      ),
    };
  }, [runtime.sessionId, runtime.notifications]);

  async function send() {
    if (isReadingAttachments()) return;
    const draftRevision = getDraftRevision();
    const target = selected?.id;
    if (
      !target ||
      !sessionEnabled ||
      selectionChanging ||
      target !== stateRef.current?.selectedSessionId ||
      target !== receivedState.current.state?.selectedSessionId ||
      renderedSelectionRequest !== selectionRequest.current
    )
      return;
    const question = runtime.sessionId === target ? asks[0] : undefined;
    if (question && !draftGoal) {
      if (pending) return;
      if (
        attachments.length ||
        images.length ||
        draftState.snippets.length ||
        draftState.draftQuotes.length
      ) {
        setError('回答问题时只能发送文字，附件请在问题回答后再发送。');
        return;
      }
      setPending(true);
      setError('');
      await attempt(async () => {
        const reply = answerAskWithText(question.ask!, draft);
        await flushDraft();
        if (getDraftRevision() !== draftRevision) throw new Error('草稿已变化，请确认后重新提交回答。');
        if (
          target !== stateRef.current?.selectedSessionId ||
          target !== receivedState.current.state?.selectedSessionId
        )
          return;
        await api.invoke('respond', target, question.id, { ask: reply });
        await api.invoke('consumeDraft', target, draft, [], []);
        if (target === stateRef.current?.selectedSessionId) setNotice('已用输入框的内容回答');
      });
      setPending(false);
      return;
    }
    const rawCommand = draftGoal?.kind !== 'edit' && /^\s*\/goal(?:\s|$)/.test(draft);
    // Opening the composer is local, including when Pi is unavailable.
    if (rawCommand && /^\s*\/goal\s*$/.test(draft)) {
      persistDraft('');
      openGoalComposer();
      return;
    }
    if (rawCommand && /^\s*\/goal\s+edit\s*$/.test(draft)) {
      const goal = runtime.sessionId === target ? runtime.goal : undefined;
      if (!goal) {
        setError('当前没有可编辑的 Goal。');
        return;
      }
      persistDraft('');
      editGoal(goal);
      return;
    }
    if (!environment?.supported) {
      setError(environment?.errors.join('\n') || '正在检测 Pi 运行环境，请稍候');
      return;
    }
    if (!storage.writable) {
      setError(storage.problem ?? '本地数据不可写，请检查目录权限后重新启动');
      return;
    }
    const sent = draftGoal?.kind === 'edit' ? draftGoal.objective : composeDraft();
    if (!selected || (!sent.trim() && !images.length) || pending) return;
    setError('');
    setPending(true);
    // An ordinary message leaves the composer at once and appears as "发送中" until Pi
    // accepts it. Commands, Goal input and shell runs keep the original flow.
    const optimistic = !draftGoal && !rawCommand && !/^\s*[/!]/.test(sent);
    // Start the flush before clearing, so the store receives the text that is being sent.
    const flushing = optimistic ? flushDraft() : undefined;
    const held = optimistic ? holdSentDraft() : undefined;
    let delivered = false;
    if (held) autoScroll.current = true;
    if (held)
      setOutgoing({
        id: ++outgoingSequence.current,
        sessionId: target,
        text: userMessageInput(sent),
        images: images.length,
        queued: ownRunning,
        baseline: messages.filter((message) => message.role === 'user').length,
        accepted: false,
      });
    await attempt(async () => {
      await (flushing ?? flushDraft());
      // Typing into the already cleared composer starts the next draft; it does not change this one.
      if (!held && getDraftRevision() !== draftRevision) {
        setNotice('草稿在准备发送时发生变化，请确认后重新发送', { level: 'warning' });
        return;
      }
      if (isReadingAttachments()) return;
      if (
        target !== receivedState.current.state?.selectedSessionId ||
        target !== stateRef.current?.selectedSessionId ||
        renderedSelectionRequest !== selectionRequest.current
      )
        return;
      if (draftGoal?.kind === 'edit') {
        validateGoalObjective(draftGoal.objective);
        await api.invoke('goalAction', target, {
          action: 'edit',
          goalId: draftGoal.goalId,
          revision: draftGoal.revision,
          objective: draftGoal.objective,
        });
        return;
      }
      const command = rawCommand ? parseGoalCommand(draft.trim().replace(/^\/goal\s*/, '')) : undefined;
      if (command?.action === 'start' || (!command && draftGoal?.kind === 'start')) {
        const objective = command?.action === 'start' ? command.objective : draft;
        validateGoalObjective(objective);
        const start: GoalStartInput = {
          objective,
          tokenBudget:
            command?.action === 'start'
              ? (command.tokenBudget ?? (draftGoal?.kind === 'start' ? draftGoal.tokenBudget : undefined))
              : draftGoal?.kind === 'start'
                ? draftGoal.tokenBudget
                : undefined,
          draftText: sent,
          draftGoal,
        };
        await api.invoke('send', target, composeDraft(objective), attachments, sendMode, images, start);
        return;
      }
      if (command) {
        if (
          attachments.length ||
          images.length ||
          draftState.snippets.length ||
          draftState.draftQuotes.length
        )
          throw new Error('Goal 控制命令不能附带材料，请先保留或移除附件后再执行。');
        // Clear/edit go through the same desktop confirmation and revision checks as buttons.
        const goal = runtime.sessionId === target ? runtime.goal : undefined;
        if (command.action === 'clear' || command.action === 'edit') {
          if (!goal) throw new Error('当前没有 Goal。');
          if (command.action === 'edit') {
            validateGoalObjective(command.objective);
            await api.invoke('goalAction', target, {
              action: 'edit',
              goalId: goal.id,
              revision: goal.revision,
              objective: command.objective,
            });
          } else await api.invoke('goalAction', target, { action: 'clear', goalId: goal.id });
          await api.invoke('consumeDraft', target, sent, attachments, images);
        } else await api.invoke('send', target, sent, attachments, sendMode, images);
        return;
      }
      if (await handleBuiltin(sent)) {
        await api.invoke('consumeDraft', selected.id, sent, attachments, images);
        setHideCommands(true);
      } else if (/^\/\/\S/.test(sent)) {
        await api.invoke('send', selected.id, sent.slice(1), attachments, sendMode, images);
        await api.invoke('consumeDraft', selected.id, sent, attachments, images);
      } else {
        await api.invoke('send', selected.id, sent, attachments, sendMode, images);
        delivered = true;
      }
    });
    if (held) {
      setOutgoing((current) =>
        current?.sessionId !== target
          ? current
          : delivered && !current.queued
            ? { ...current, accepted: true }
            : undefined,
      );
      const unsent = releaseSentDraft(held, !delivered);
      if (unsent)
        setNotice('上一条消息没发出去，已保留在这里。', {
          level: 'warning',
          action: { label: '恢复到输入框', run: () => restoreUnsentDraft(unsent) },
        });
    }
    setPending(false);
    autoScroll.current = true;
    input.current?.focus();
  }
  async function handleBuiltin(value: string) {
    const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(value.trim());
    if (!match || !selected || !builtinCommands.some((c) => c.name === match[1])) return false;
    if (images.length || attachments.length) throw new Error('桌面命令不能附带附件，请先移除附件');
    const [_, cmd, arg = ''] = match;
    if (cmd === 'team') {
      if (selected.team) throw new Error('成员不能开启团队。');
      if (arg === 'on' || arg === 'off') await api.invoke('setTeamEnabled', selected.id, arg === 'on');
      else if (!arg) {
        const roles = await api.invoke('listTeamRoles', selected.id);
        setNotice(
          `团队${selected.teamEnabled ? '已开启' : '已关闭'} · 并行上限 ${state?.settings.team.concurrency ?? 3}\n角色：${roles.map((r) => r.name).join('、')}\n成员：${
            state?.sessions
              .filter((s) => s.team?.leadId === selected.id)
              .map((s) => s.team!.name)
              .join('、') || '暂无'
          }`,
        );
      } else throw new Error('请使用 /team on、/team off 或 /team。');
    } else if (['tree', 'fork'].includes(cmd)) setFeatureTab('tree');
    else if (cmd === 'find') runAction('find');
    else if (cmd === 'new') await createSession(selected.projectId);
    else if (cmd === 'resume') setSearchOpen(true);
    else if (cmd === 'name') {
      if (arg) await api.invoke('renameSession', selected.id, arg);
      else setRename({ kind: 'session', id: selected.id, name: selected.title });
    } else if (cmd === 'clone') await api.invoke('branchSession', selected.id, 'clone');
    else if (cmd === 'compact') {
      const r = await api.invoke('compact', selected.id, arg);
      setNotice('压缩完成：' + r.tokensBefore + ' tokens');
    } else if (cmd === 'session') setFeatureTab('session');
    else if (cmd === 'settings' || cmd === 'scoped-models') setFeatureTab('settings');
    else if (cmd === 'login' || cmd === 'logout') setFeatureTab('providers');
    else if (cmd === 'config') setFeatureTab('resources');
    else if (cmd === 'mcp') {
      if (arg) {
        await api.invoke('send', selected.id, value, [], 'steer');
      } else setFeatureTab('mcp');
    } else if (cmd === 'reload') {
      await api.invoke('reloadPi', selected.id);
      setNotice('已重新加载');
    } else if (cmd === 'model' || cmd === 'thinking') openSettings('models');
    else if (cmd === 'copy') {
      await api.invoke(
        'copy',
        messageText(messages.findLast((m) => m.role === 'assistant') ?? { content: '' }),
      );
      setNotice('最后回复已复制');
    } else if (cmd === 'import') await api.invoke('importSession', selected.projectId);
    else if (cmd === 'export')
      await api.invoke('exportSession', selected.id, arg === 'jsonl' ? 'jsonl' : 'html');
    else if (cmd === 'share') {
      const url = await api.invoke('shareSession', selected.id);
      if (url) setNotice('链接已复制：' + url);
    } else if (cmd === 'terminal') await api.invoke('openPiTerminal', selected.id);
    else if (cmd === 'quit') await api.invoke('quit');
    else if (cmd === 'trust') {
      if (project) await api.invoke('trustProject', project.id);
    } else if (cmd === 'bug') openSettings('diagnostic');
    else if (cmd === 'hotkeys') runAction('shortcuts');
    else if (cmd === 'changelog') await api.invoke('openLink', PI_SOURCE_URL + '/CHANGELOG.md');
    else setFeatureTab('help');
    return true;
  }

  async function addProject() {
    await action(async () => {
      const p = await api.invoke('addProject');
      if (p) setNotice('项目已添加');
    });
  }
  async function selectSession(s: Session) {
    const request = beginSelection();
    setSearchOpen(false);
    setError('', s.id);
    setPending(true, s.id);
    try {
      await flushDraft();
      // The selected-ID effect owns history; late IPC replies cannot replace it.
      await api.invoke('selectSession', s.id);
      await settleSelection(request);
    } catch (error) {
      if (request === selectionRequest.current) {
        setError(readableError(error), s.id);
        await settleSelection(request);
      }
    } finally {
      setPending(false, s.id);
    }
  }
  /**
   * 1. Pi 更新期间不能新建会话；平时先保存当前草稿，避免丢失输入。
   * 2. 新会话有学习问题时先存成草稿，再确认主进程选中的会话，切换仍有效才聚焦输入框。
   * 3. 保存或创建失败时显示错误并结束本次切换；旧请求不能影响新的切换。
   */
  async function createSession(projectId?: string, initialDraft?: string) {
    // 1. 草稿尚未保存时不能离开当前会话。
    if (piUpdate?.status === 'updating') return;
    const request = beginSelection();
    try {
      await flushDraft();
      const created = await api.invoke('newSession', projectId);
      // 2. 学习问题只写入刚创建的会话，保留原会话未发出的内容。
      if (initialDraft) await api.invoke('saveDraft', created.id, initialDraft, []);
      // 2. 创建返回值不决定当前会话，以主进程确认的选择为准。
      const confirmed = await settleSelection(request);
      if (confirmed && request === selectionRequest.current) focusComposer();
    } catch (error) {
      // 3. 旧请求的失败不能覆盖新请求的错误或解除它的切换状态。
      if (request !== selectionRequest.current) return;
      setError(readableError(error));
      await settleSelection(request);
    }
  }
  function openSettings(tabName = 'environment') {
    setPrefs(stateRef.current?.settings);
    setSettingsTab(tabName);
    setSettingsOpen(true);
  }
  async function detect() {
    const e = await attempt(() => api.invoke('detect'));
    if (e) setEnvironment(e);
  }
  async function saveSettings() {
    if (!prefs) return false;
    let saved = false;
    await action(async () => {
      await api.invoke('saveSettings', prefs);
      saved = true;
      await detect();
    });
    return saved;
  }
  function currentModelTarget() {
    // The ref also rejects a captured click before navigation's next React render.
    return Boolean(
      selected &&
      selected.id === stateRef.current?.selectedSessionId &&
      selected.id === (receivedState?.current.state ?? stateRef.current)?.selectedSessionId &&
      renderedSelectionRequest === selectionRequest.current &&
      !selectionChanging &&
      sessionEnabled &&
      !(pending && !ownRunning),
    );
  }
  async function connect() {
    if (!selected || !currentModelTarget() || pending || ownRunning) return;
    setError('');
    await action(() => api.invoke('connect', selected.id));
    void detect();
  }
  async function readModels() {
    if (!selected || !currentModelTarget() || pending || ownRunning) return;
    setError('');
    await action(() => api.invoke('readModels', selected.id));
  }
  async function onAuthenticated(provider: string) {
    if (!selected) return;
    const id = selected.id;
    const models = await api.invoke('readModels', id);
    if (stateRef.current?.selectedSessionId !== id) return;
    if (models.length === 1) {
      await api.invoke('setSessionModel', id, models[0].provider, models[0].id);
      if (stateRef.current?.selectedSessionId !== id) return;
      setFeatureTab('');
      focusComposer();
      setNotice(`已连接 ${provider}，可以开始提问了`);
    } else if (models.length > 1) {
      setFeatureTab('');
      openModelPicker();
    }
  }
  async function chooseSettingPath(kind: 'pi' | 'node' | 'agent' | 'editor') {
    const p = await attempt(() => api.invoke('choosePath', kind));
    if (p)
      setPrefs((prev) =>
        prev
          ? {
              ...prev,
              [({ pi: 'piPath', node: 'nodePath', agent: 'agentDir', editor: 'editorPath' } as const)[kind]]:
                p,
            }
          : prev,
      );
  }
  async function setModel(key: string) {
    if (!selected || !currentModelTarget()) return;
    const [provider, modelId] = key.split('::');
    await action(async () => {
      await api.invoke('setSessionModel', selected.id, provider, modelId);
      setPrefs((prev) => (prev ? { ...prev, provider, modelId } : prev));
    });
  }
  async function setThinking(thinking: string) {
    if (!selected || !currentModelTarget()) return;
    setPrefs((prev) => (prev ? { ...prev, thinking } : prev));
    await action(() => api.invoke('setSessionThinking', selected.id, thinking));
  }
  async function copy(value: string) {
    await api.invoke('copy', value);
    return true;
  }
  async function rerunCommand(command: string, includeContext: boolean) {
    if (!selected || pending || busy(runtimeRef.current.status) || !sessionEnabled) return;
    if ((ownRuntime ? runtime.approvalMode : selected.approvalMode) === 'readonly') {
      setError('只读模式不能执行命令，请先切换审批模式。');
      return;
    }
    await action(() =>
      api.invoke('send', selected.id, (includeContext ? '!' : '!!') + command, [], 'steer', []),
    );
  }
  function askHunk(attachment: string | undefined, prompt: string) {
    persistDraft(
      draft + (draft ? '\n' : '') + prompt,
      attachment ? [...new Set([...attachments, attachment])] : attachments,
    );
    focusComposer();
  }
  async function messageAction(m: Message, kind: MessageAction) {
    if (!selected || !m.timestamp) return;
    await action(async () => {
      await api.invoke('messageAction', selected.id, kind, m.role as 'user' | 'assistant', m.timestamp!);
      if (kind === 'edit') {
        setNotice('已回到这条消息之前，修改后发送即可；原内容保留在会话树中');
        focusComposer();
      }
      if (kind === 'fork') setNotice('已从这条消息创建分支会话');
    });
    autoScroll.current = true;
  }
  const toggleTool = (id: string, open: boolean) => {
    setExpanded((v) => {
      if (v.includes(id) === open) return v;
      const next = open ? [...new Set([...v, id])] : v.filter((x) => x !== id);
      if (storage.writable && selected)
        void attempt(() => api.invoke('saveView', selected.id, thread.current?.scrollTop ?? 0, next));
      return next;
    });
  };
  const checkpointFor = (message: Message) => {
    const checkpoint = checkpoints.find((item) => item.timestamp === message.timestamp);
    return checkpoint
      ? { turn: checkpoint.turn, disabledReason: checkpoint.available ? undefined : checkpoint.invalidReason }
      : undefined;
  };
  const latest = useRef({
    toggleTool,
    inspectFile,
    copy,
    messageAction,
    rerunCommand,
    askHunk,
    checkpointFor,
    openCheckpoint,
  });
  latest.current = {
    toggleTool,
    inspectFile,
    copy,
    messageAction,
    rerunCommand,
    askHunk,
    checkpointFor,
    openCheckpoint,
  };
  const stableHandlers = useMemo(
    () => ({
      toggleTool: (id: string, open: boolean) => latest.current.toggleTool(id, open),
      openFile: (p: string) => void latest.current.inspectFile(p, 'files'),
      copy: (text: string) => latest.current.copy(text),
      act: (m: Message, kind: MessageAction) => void latest.current.messageAction(m, kind),
      rerun: (command: string, includeContext: boolean) =>
        void latest.current.rerunCommand(command, includeContext),
      askHunk: (attachment: string | undefined, prompt: string) => latest.current.askHunk(attachment, prompt),
      checkpointFor: (message: Message) => latest.current.checkpointFor(message),
      undo: (message: Message) => {
        if (message.timestamp) void latest.current.openCheckpoint(message.timestamp);
      },
    }),
    [],
  );
  const liveTools = useMemo(
    () => (ownRuntime ? runtime.tools.filter((tool) => tool.name !== 'desktop_plan') : noTools),
    [ownRuntime, runtime.tools],
  );
  const liveToolIdKey = JSON.stringify(liveTools.map((t) => t.id));
  const liveToolIds = useMemo(() => new Set<string>(JSON.parse(liveToolIdKey)), [liveToolIdKey]);
  const historyTools = useRef(new WeakMap<Message, { call: ContentBlock | undefined; tool: ToolActivity }>());
  const toolLookup = useMemo(() => {
    const byId = new Map(liveTools.map((t) => [t.id, t]));
    const calls = transcript.calls;
    return (message: Message): ToolActivity => {
      const observed = byId.get(message.toolCallId ?? '');
      if (observed) return observed;
      const call = calls.get(message.toolCallId ?? '');
      const cached = historyTools.current.get(message);
      let t = cached?.tool;
      if (!t || cached?.call !== call) {
        const details = message.details;
        t = {
          id: message.toolCallId ?? '',
          name: message.toolName ?? call?.name ?? 'tool',
          args: call?.arguments ?? {},
          status: message.isError ? 'error' : 'done',
          output: messageText(message),
          startedAt: message.timestamp ?? 0,
          durationMs: typeof message.durationMs === 'number' ? message.durationMs : undefined,
          patch:
            details && typeof details === 'object' && 'patch' in details && typeof details.patch === 'string'
              ? details.patch
              : undefined,
        };
        historyTools.current.set(message, { call, tool: t });
      }
      return t;
    };
  }, [liveTools, transcript.calls]);
  const canRerun =
    !actionsLocked && (ownRuntime ? runtime.approvalMode : selected?.approvalMode) !== 'readonly';
  const quoteSources = useMemo(
    () => new Set([...transcript.sources, ...[...liveToolIds].map((id) => `tool:${id}`)]),
    [transcript.sources, liveToolIds],
  );
  const messageContext: MessageContext = useMemo(
    () => ({
      running: ownRunning,
      team: runtime.team,
      teamSessions: state?.sessions,
      openTeamMember: (id) => {
        const member = state?.sessions.find((s) => s.id === id);
        if (member) void selectSession(member);
      },
      stopTeam: (id) => {
        if (selected) void attempt(() => api.invoke('stopTeamMember', selected.id, id));
      },
      quoteTeam: (text, toolCallId) =>
        draftState.addQuote({
          id: crypto.randomUUID(),
          text,
          role: 'toolResult',
          turn: 0,
          messageTimestamp: Date.now(),
          section: 'tool',
          toolCallId,
        }),
      sessionId: selected?.id,
      locked: actionsLocked,
      expanded,
      liveToolIds,
      toolFor: toolLookup,
      canRerun,
      checkpointRevision,
      quoteSources,
      ...stableHandlers,
    }),
    [
      ownRunning,
      runtime.team,
      state?.sessions,
      selected?.id,
      actionsLocked,
      expanded,
      liveToolIds,
      toolLookup,
      stableHandlers,
      canRerun,
      checkpointRevision,
      quoteSources,
    ],
  );
  const { stopArmed, runAction } = useShortcuts({
    state,
    selected,
    runtime,
    compact,
    inspector,
    ownRunning,
    createSession,
    flushDraft,
    openSettings,
    action,
    attempt,
    setSearchOpen,
    setSidebar,
    setShortcutsOpen,
    setInspector,
    selectTab,
  });
  return useStableCallbacks(
    {
      ...workspace,
      ...draftState,
      sideChat,
      sideChatOverlay,
      askHunk,
      rerunCommand,
      updates,
      piUpdate,
      state,
      storage,
      runtime,
      environment,
      materialStatus,
      history,
      activities,
      pending,
      selectionChanging,
      selectionRevision: renderedSelectionRequest,
      setFeatureTab,
      compact,
      inspector,
      expanded,
      messageLimit,
      setMessageLimit,
      newContent,
      setNewContent,
      thread,
      autoScroll,
      selected,
      project,
      sessionEnabled,
      ownRuntime,
      running,
      anyRunning,
      modelLocked,
      messages,
      // Hide the placeholder in the same render that shows the real message.
      outgoing:
        outgoing &&
        outgoing.sessionId === selected?.id &&
        !(outgoing.accepted && userMessages > outgoing.baseline)
          ? outgoing
          : undefined,
      approvals,
      lastAssistant,
      visibleMessages,
      attempt,
      selectSession,
      openSettings,
      connect,
      readModels,
      onAuthenticated,
      openModelPicker,
      modelPickerRequest,
      flushDraft,
      toggleTool,
      messageContext,
      error,
      setError,
      setNotice,
      setShortcutsOpen,
      stopArmed,
      dragging,
      setDragging,
      ownRunning,
      sentPrompts,
      send,
      setModel,
      setThinking,
      sidebar,
      sidebarView,
      sidebarActivities,
      changeSidebarView,
      setSearchOpen,
      setRename,
      menuId,
      setMenuId,
      addProject,
      createSession,
      setSidebar,
      setInspector,
      inspectorPanel,
      copy,
      featureTab,
      searchOpen,
      searchQuery,
      setSearchQuery,
      rename,
      shortcutsOpen,
      prompts,
      settingsOpen,
      setSettingsOpen,
      settingsTab,
      setSettingsTab,
      prefs,
      setPrefs,
      testResult,
      setTestResult,
      diagnostic,
      setDiagnostic,
      action,
      detect,
      saveSettings,
      chooseSettingPath,
      latest,
      columns,
    },
    `${selected?.id ?? ''}:${renderedSelectionRequest}`,
  );
}
export type Workbench = ReturnType<typeof useWorkbench>;
