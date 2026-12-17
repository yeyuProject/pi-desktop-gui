import { messageArrayChanges, messageText, type Message, type ToolActivity } from '../../shared/types';
import { parseUserMessage } from './message-content';
import { DESKTOP_ASK_TOOL } from '../../shared/ask';
const readOnly = new Set(['read', 'grep', 'find', 'ls', 'tool_search']);

/** Nested calls have live tool events but no separate transcript message. */
export function placeRuntimeTools(messages: Message[], tools: ToolActivity[]) {
  const { results, messageForTool } = toolPositions(messages);
  return placeTools(results, messageForTool, tools);
}

function toolPositions(messages: Message[]) {
  const results = new Set<string>();
  const messageForTool = new Map<string, number>();
  messages.forEach((message, index) => {
    if (message.role !== 'toolResult') return;
    if (message.toolCallId) {
      results.add(message.toolCallId);
      messageForTool.set(message.toolCallId, index);
    }
    for (const call of message.nestedCalls?.calls ?? []) messageForTool.set(call.id, index);
  });
  return { results, messageForTool };
}

function placeTools(results: Set<string>, messageForTool: Map<string, number>, tools: ToolActivity[]) {
  const byId = new Map(tools.map((tool) => [tool.id, tool]));
  const afterMessage = new Map<number, ToolActivity[]>();
  const trailing: ToolActivity[] = [];
  for (const tool of tools) {
    if (
      tool.name === 'desktop_plan' ||
      tool.name === 'lacuna_route' ||
      tool.name === DESKTOP_ASK_TOOL ||
      results.has(tool.id)
    )
      continue;
    let id: string | undefined = tool.id;
    const seen = new Set<string>();
    while (id && !messageForTool.has(id) && !seen.has(id)) {
      seen.add(id);
      id = byId.get(id)?.parentToolCallId;
    }
    const index = id ? messageForTool.get(id) : undefined;
    if (index === undefined) trailing.push(tool);
    else {
      messageForTool.set(tool.id, index);
      const siblings = afterMessage.get(index) ?? [];
      siblings.push(tool);
      afterMessage.set(index, siblings);
    }
  }
  return { afterMessage, trailing, messageForTool };
}

/** Text patches cannot change tool placement. Re-index only when tool results change. */
export class RuntimeToolPlacer {
  private messages: Message[] = [];
  private tools: ToolActivity[] = [];
  private results = new Set<string>();
  private positions = new Map<string, number>();
  private placed = placeTools(this.results, new Map(this.positions), this.tools);
  place(messages: Message[], tools: ToolActivity[]) {
    const change = messageArrayChanges.get(messages);
    let from = messages === this.messages ? messages.length : 0;
    if (change?.previous.deref() === this.messages) from = change.from;
    else if (messages !== this.messages)
      while (from < messages.length && messages[from] === this.messages[from]) from++;
    const reindex =
      this.messages.slice(from).some((message) => message.role === 'toolResult') ||
      messages.slice(from).some((message) => message.role === 'toolResult');
    if (reindex) {
      const indexed = toolPositions(messages);
      this.results = indexed.results;
      this.positions = indexed.messageForTool;
    }
    if (
      reindex ||
      tools.length !== this.tools.length ||
      tools.some((tool, index) => tool !== this.tools[index])
    )
      this.placed = placeTools(this.results, new Map(this.positions), tools);
    this.messages = messages;
    this.tools = tools;
    return this.placed;
  }
}

export function hideRecoveredErrors(messages: Message[]): Message[] {
  const result: Message[] = [];
  let recovered = false;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.role === 'user') recovered = false;
    if (message.role === 'assistant') {
      if (message.stopReason === 'stop' || message.stopReason === 'toolUse') recovered = true;
      else if (message.stopReason === 'error' && recovered) {
        if (!message.content.length) continue;
        result.push({ ...message, errorMessage: undefined });
        continue;
      }
    }
    result.push(message);
  }
  return result.reverse();
}
// Text-less tool, thinking, image and unknown blocks may carry meaningful work.
// Only genuinely empty failed replies can share a compact presentation.
function isEmptyFailure(message: Message): boolean {
  return (
    message.role === 'assistant' &&
    message.stopReason === 'error' &&
    Boolean(message.errorMessage) &&
    (typeof message.content === 'string'
      ? !message.content.trim()
      : message.content.every((block) => block.type === 'text' && !block.text?.trim()))
  );
}
export type ConversationItem =
  { kind: 'message'; index: number } | { kind: 'group' | 'errors'; id: string; indices: number[] };
export function groupConversation(
  messages: Message[],
  toolFor: (message: Message) => ToolActivity,
  expanded: string[],
  startIndex = 0,
): ConversationItem[] {
  const result: ConversationItem[] = [],
    pending: number[] = [];
  const flush = () => {
    if (pending.length >= 3)
      result.push({
        kind: 'group',
        id: 'group:' + pending.map((i) => toolFor(messages[i]).id).join(':'),
        indices: [...pending],
      });
    else for (const index of pending) result.push({ kind: 'message', index });
    pending.length = 0;
  };
  for (let index = startIndex; index < messages.length; index++) {
    const message = messages[index];
    if (isEmptyFailure(message)) {
      flush();
      const indices = [index];
      while (index + 1 < messages.length && isEmptyFailure(messages[index + 1])) indices.push(++index);
      if (indices.length > 1)
        result.push({ kind: 'errors', id: `errors:${message.timestamp ?? ''}:${indices[0]}`, indices });
      else result.push({ kind: 'message', index });
      continue;
    }
    if (message.role === 'toolResult') {
      const tool = toolFor(message);
      if (
        readOnly.has(tool.name) &&
        tool.status === 'done' &&
        !message.isError &&
        !expanded.includes(tool.id)
      ) {
        pending.push(index);
        continue;
      }
    }
    // Tool-call-only assistant envelopes have no visible message; they do not break an exploration group.
    if (
      message.role === 'assistant' &&
      !messageText(message) &&
      !message.errorMessage &&
      Array.isArray(message.content) &&
      !message.content.some((b) => (b.type === 'thinking' && b.thinking) || typeof b.partialJson === 'string')
    )
      continue;
    flush();
    result.push({ kind: 'message', index });
  }
  flush();
  return result;
}
export interface TurnItem {
  turn: number;
  index: number;
  title: string;
  tooltip: string;
  skillName?: string;
  replyIndex?: number;
  modified: boolean;
  failed: boolean;
  added: number;
  removed: number;
}
type TurnTitle = Pick<TurnItem, 'title' | 'tooltip' | 'skillName'>;
const turnTitles = new WeakMap<Message, { content: Message['content']; value: TurnTitle }>();

export function turnTitle(message: Message): TurnTitle {
  const cached = turnTitles.get(message);
  if (cached && cached.content === message.content) return cached.value;
  const { text, skill } = parseUserMessage(messageText(message));
  const clean = (text || (skill ? `使用技能 ${skill.name}` : ''))
    .replace(/^[ \t]*(?:(?:#{1,6}(?:[ \t]+|$)|>[ \t]*|(?:[-+*]|\d+[.)])(?:[ \t]+|$)))+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  const images = Array.isArray(message.content)
    ? message.content.filter((block) => block.type === 'image').length
    : 0;
  const label = clean || (images ? `[图片 ×${images}]` : '（无文字）');
  const characters: string[] = [];
  for (const character of label) {
    if (characters.length === 200) break;
    characters.push(character);
  }
  const value: TurnTitle = {
    title: characters.slice(0, 80).join(''),
    tooltip: characters.join(''),
    ...(skill ? { skillName: skill.name } : {}),
  };
  turnTitles.set(message, { content: message.content, value });
  return value;
}
const patchCounts = new WeakMap<
  ToolActivity,
  { patch: string | undefined; added: number; removed: number }
>();
function countChanges(tool: ToolActivity) {
  const cached = patchCounts.get(tool);
  if (cached && cached.patch === tool.patch) return cached;
  const counts = { patch: tool.patch, added: 0, removed: 0 };
  for (const line of tool.patch?.split('\n') ?? []) {
    if (line.startsWith('+') && !line.startsWith('+++')) counts.added++;
    if (line.startsWith('-') && !line.startsWith('---')) counts.removed++;
  }
  patchCounts.set(tool, counts);
  return counts;
}
export type VisibleTurns = readonly [first: number, last: number];

/** 用轮次起点划分可视区，起点滚出屏幕后仍能标出这轮的回复。 */
export function turnViewport(
  starts: readonly { turn: number; top: number }[],
  top: number,
  bottom: number,
  leadingTurn?: number,
  bottomTurn?: number,
) {
  let first = leadingTurn;
  let last = leadingTurn;
  let active = leadingTurn;
  for (const start of starts) {
    if (start.top >= bottom) break;
    if (first === undefined || start.top <= top) first = start.turn;
    last = start.turn;
    if (start.top <= top + 100) active = start.turn;
  }
  const visible: VisibleTurns | undefined =
    first !== undefined && last !== undefined ? [first, last] : undefined;
  return { active: bottomTurn ?? active ?? first, visible };
}

export function conversationTurns(
  messages: Message[],
  toolFor: (message: Message) => ToolActivity,
  running = false,
  startIndex = 0,
  turnOffset = 0,
): TurnItem[] {
  const turns: TurnItem[] = [];
  for (let index = startIndex; index < messages.length; index++) {
    const message = messages[index];
    if (message.role === 'user')
      turns.push({
        turn: turns.length + 1 + turnOffset,
        index,
        ...turnTitle(message),
        modified: false,
        failed: false,
        added: 0,
        removed: 0,
      });
    const current = turns.at(-1);
    if (!current) continue;
    if (message.role === 'toolResult' && toolFor(message).name === DESKTOP_ASK_TOOL) continue;
    if (
      message.role === 'assistant' &&
      (typeof message.content === 'string'
        ? message.content.trim()
        : message.content.some((block) => block.type === 'text' && block.text?.trim()))
    )
      current.replyIndex = index;
    // 只看这一轮最后一条回复。中途的工具报错和非 0 退出码（grep 没搜到、diff 有差异）
    // 不算失败；手动停止的回复也带 errorMessage，但不是失败。
    if (message.role === 'assistant')
      current.failed = Boolean(message.errorMessage) && message.stopReason !== 'aborted';
    if (message.role === 'toolResult') {
      const tool = toolFor(message);
      current.modified ||= tool.name === 'write' || tool.name === 'edit';
      const counts = countChanges(tool);
      current.added += counts.added;
      current.removed += counts.removed;
    }
  }
  // 运行中的一轮还没有结果；自动重试前的报错也不提前标失败。
  if (running && turns.length) Object.assign(turns.at(-1)!, { replyIndex: undefined, failed: false });
  return turns;
}

/** Presentation only: preserve source messages and search coordinates. */
export function turnThinking(messages: Message[], startIndex = 0, endIndex = messages.length) {
  const groups: {
    owner: number;
    end: number;
    text: string;
    parts: { index: number; block: number; offset: number }[];
  }[] = [];
  let current: (typeof groups)[number] | undefined;
  let first = Math.max(0, Math.min(startIndex, messages.length - 1));
  while (first > 0 && messages[first].role !== 'user') first--;
  for (let index = first; index < endIndex; index++) {
    const message = messages[index];
    if (message.role === 'user') current = undefined;
    if (current) current.end = index;
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue;
    const blocks = message.content.filter((b) => b.type === 'thinking' && b.thinking);
    if (!blocks.length) continue;
    if (!current) {
      current = { owner: index, end: index, text: '', parts: [] };
      groups.push(current);
    }
    blocks.forEach((block, blockIndex) => {
      if (current!.text) current!.text += '\n\n';
      current!.parts.push({ index, block: blockIndex, offset: current!.text.length });
      current!.text += block.thinking;
    });
  }
  return groups.filter((g) => g.end >= startIndex);
}
