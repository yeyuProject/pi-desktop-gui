import { stringify } from 'yaml';
import { LacunaError } from './errors';

export const NODE_TYPES = ['concept', 'adr', 'topic'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const TYPE_LABELS: Record<NodeType, string> = { concept: '知识点', adr: '决策', topic: '选题' };

export const NODE_STATUSES = ['unknown', 'learning', 'known'] as const;
export type NodeStatus = (typeof NODE_STATUSES)[number];

export const STATUS_LABELS: Record<NodeStatus, string> = { unknown: '不会', learning: '在学', known: '已懂' };

/** 节点文件的 frontmatter。字段含义见 docs/node-format.md。 */
export interface NodeMeta {
  id: string;
  title: string;
  /** 其他叫法，比如英文全称、缩写（ADR-0005）。可选。 */
  aliases?: string[];
  type: NodeType;
  /** 可选（ADR-0006）：学习流程不再设置也不读取它。 */
  status?: NodeStatus;
  created: string;
  depends_on: string[];
}

// id 会成为文件名，留足余量，避开常见文件系统 255 字节的上限。
const MAX_ID_BYTES = 200;

/**
 * 把标题转成节点 id：先统一全角和半角，再转小写，
 * 把连续的非文字、非数字字符替换成一个连字符。
 */
export function slugify(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * 检查 id 是否合法：必须已经是 slugify 之后的样子，并且不能太长。
 * 合法时返回 undefined，否则返回原因，能给出建议写法时一并给出。
 */
export function idProblem(id: string): string | undefined {
  const suggestion = slugify(id);
  if (id === '' || suggestion !== id) {
    const hint = suggestion ? `，可以改成「${suggestion}」` : '';
    return `id「${id}」不合法：只能包含文字和数字（英文字母要小写），用单个连字符分隔${hint}`;
  }
  if (Buffer.byteLength(id, 'utf8') > MAX_ID_BYTES) {
    return `id「${id}」太长：UTF-8 编码后不能超过 ${MAX_ID_BYTES} 字节`;
  }
  return undefined;
}

export function assertValidId(id: string): string {
  const problem = idProblem(id);
  if (problem) throw new LacunaError(problem);
  return id;
}

/** 写 YAML 时不自动折行：长标题、长别名折成两行虽然合法，人读起来别扭。 */
export const YAML_OPTIONS = { lineWidth: 0 } as const;

/** 生成节点文件。body 是标题下面的正文，可以为空。 */
export function renderNode(meta: NodeMeta, body = ''): string {
  // 固定字段顺序；aliases 紧跟在 title 后面，没有别名或状态时省略。
  const { id, title, aliases, type, status, created, depends_on } = meta;
  const ordered = {
    id,
    title,
    ...(aliases?.length ? { aliases } : {}),
    type,
    ...(status ? { status } : {}),
    created,
    depends_on,
  };
  const text = body.trim();
  return `---\n${stringify(ordered, YAML_OPTIONS)}---\n\n# ${title}\n${text ? `\n${text}\n` : ''}`;
}

/** 正文里标题下的第一段，用作简短解释（ADR-0006）。没有时返回空字符串。 */
export function summaryOf(body: string): string {
  const paragraphs = body
    .replace(/^\s*# .*(?:\r?\n|$)/, '')
    .split(/\r?\n[ \t]*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  return paragraphs[0] ?? '';
}

/**
 * 把术语的一种叫法规范化，用来比较两个叫法是不是同一个（ADR-0005）：
 * NFKC 统一全角半角，转小写，连续空白合成一个空格。不去掉标点，免得 C、C++、C# 混成一个。
 */
export function normalizeTerm(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** 拆开 [[...]] 里的内容：`id|原文` 或 `id`。 */
export function parseReference(raw: string): { id: string; text: string | undefined } {
  const bar = raw.indexOf('|');
  return bar === -1 ? { id: raw, text: undefined } : { id: raw.slice(0, bar), text: raw.slice(bar + 1) };
}

// 开头和结尾各是单独一行的 ---。允许 UTF-8 BOM 和 CRLF 换行，因为别的编辑器可能会写出这些。
const FRONTMATTER = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

export interface SplitNode {
  /** frontmatter 的 YAML 原文，不含两行 ---。 */
  frontmatter: string;
  body: string;
  /** 正文第一行在整个文件里的行号，从 1 开始。 */
  bodyLine: number;
}

/** 把节点文件拆成 frontmatter 和正文。文件不是以 frontmatter 开头时返回 undefined。 */
export function splitFrontmatter(text: string): SplitNode | undefined {
  const match = FRONTMATTER.exec(text);
  if (!match) return undefined;
  const head = match[0];
  return {
    frontmatter: match[1] ?? '',
    body: text.slice(head.length),
    bodyLine: (head.match(/\n/g)?.length ?? 0) + 1,
  };
}

export interface Reference {
  /** [[ 和 ]] 之间的原文，没有去掉空格。 */
  target: string;
  /** 所在行号，相对于传入的文本，从 1 开始。 */
  line: number;
}

/** Markdown 里的一段：普通文字、代码，或者一个 [[...]] 引用。位置是 UTF-16 下标，[start, end)。 */
export interface MarkdownPiece {
  kind: 'text' | 'code' | 'reference';
  start: number;
  end: number;
  /** 所在行号，从 1 开始。 */
  line: number;
  /** kind 为 reference 时，[[ 和 ]] 之间的原文。 */
  target?: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
const REFERENCE = /\[\[([^[\]\n]*)\]\]/g;

/**
 * 把 Markdown 按行切成文字、代码和 [[...]] 引用。引用提取和认词共用它，保证“跳过代码”的规则只有一份：
 * 围栏代码块和行内代码里的 [[ ]] 多半是代码（比如 shell 的 [[ -f x ]]），不是引用，里面的词也不认。
 * 换行符不属于任何一段，所以一个词不会跨行认出来。
 */
export function scanMarkdown(markdown: string): MarkdownPiece[] {
  const pieces: MarkdownPiece[] = [];
  let fence: string | undefined;
  let offset = 0;
  markdown.split('\n').forEach((rawLine, index) => {
    const lineStart = offset;
    offset += rawLine.length + 1;
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const lineNumber = index + 1;
    const push = (kind: MarkdownPiece['kind'], start: number, end: number, target?: string) => {
      if (end > start)
        pieces.push({
          kind,
          start: lineStart + start,
          end: lineStart + end,
          line: lineNumber,
          ...(target === undefined ? {} : { target }),
        });
    };

    const marker = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      // 结束围栏：同一种字符，长度不短于开始围栏，后面只能有空白。
      if (
        marker &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        /^ {0,3}[`~]+[ \t]*$/.test(line)
      ) {
        fence = undefined;
      }
      push('code', 0, line.length);
      return;
    }
    if (marker) {
      fence = marker;
      push('code', 0, line.length);
      return;
    }

    const pushText = (from: number, to: number) => {
      let cursor = from;
      for (const match of line.slice(from, to).matchAll(REFERENCE)) {
        const start = from + match.index;
        push('text', cursor, start);
        // [[]] 的长度至少是 4，push 不会丢掉它。
        push('reference', start, start + match[0].length, match[1] ?? '');
        cursor = start + match[0].length;
      }
      push('text', cursor, to);
    };
    let cursor = 0;
    for (const match of line.matchAll(INLINE_CODE)) {
      pushText(cursor, match.index);
      push('code', match.index, match.index + match[0].length);
      cursor = match.index + match[0].length;
    }
    pushText(cursor, line.length);
  });
  return pieces;
}

/** 找出 Markdown 正文里的 [[...]] 引用，跳过代码。 */
export function extractReferences(markdown: string): Reference[] {
  return scanMarkdown(markdown)
    .filter((piece) => piece.kind === 'reference')
    .map((piece) => ({ target: piece.target ?? '', line: piece.line }));
}
