import { parseReference, scanMarkdown } from '../../electron/lacuna/node';
import type { NodeInfo } from '../../electron/lacuna/read';

/** 一段文字里认出的一个词（ADR-0007）。位置是原文里的 UTF-16 下标，[start, end)。 */
export interface TermMatch {
  start: number;
  end: number;
  /** 原文里的这段文字。 */
  text: string;
  /** 对应的节点 id。一个叫法可能对应多个节点。 */
  ids: string[];
  /** term：按叫法认出来的；link：原文里写成了 [[id|原文]]。 */
  kind: 'term' | 'link';
  /** 所在行号，从 1 开始。 */
  line: number;
}

/** 一个节点的叫法：title 和 aliases，不含 id。 */
export interface TermSource {
  id: string;
  names: string[];
}

// 以这些字符开头或结尾的叫法，前后不能紧挨着同类字符，免得在 “kiln” 里认出 “ln”。中文没有这个限制。
const WORD_CHAR = /[\p{Script=Latin}\p{Nd}]/u;

/**
 * 逐个字符规范化：NFKC 统一全角半角，转小写，连续空白合成一个空格。
 * 同时记下规范化后每个 UTF-16 单元来自原文的哪一段，好把匹配位置换算回原文。
 */
function fold(text: string): { folded: string; from: number[]; to: number[] } {
  let folded = '';
  const from: number[] = [];
  const to: number[] = [];
  let offset = 0;
  let inSpace = false;
  for (const char of text) {
    const start = offset;
    offset += char.length;
    if (/\s/u.test(char)) {
      if (inSpace) {
        to[to.length - 1] = offset;
        continue;
      }
      inSpace = true;
      folded += ' ';
      from.push(start);
      to.push(offset);
      continue;
    }
    inSpace = false;
    const out = char.normalize('NFKC').toLowerCase();
    for (let i = 0; i < out.length; i++) {
      from.push(start);
      to.push(offset);
    }
    folded += out;
  }
  return { folded, from, to };
}

/** 认词用的索引。节点变化后重新建一个即可，几千个节点建一次只要几毫秒。 */
export class TermIndex {
  readonly #ids = new Map<string, string[]>();
  /** 叫法的第一个字符 → 以它开头的叫法有哪些长度，从长到短。 */
  readonly #lengths = new Map<string, number[]>();

  constructor(sources: Iterable<TermSource>) {
    for (const { id, names } of sources) {
      for (const name of names) {
        const key = fold(name).folded.trim();
        if (!key) continue;
        const ids = this.#ids.get(key) ?? [];
        if (!ids.includes(id)) ids.push(id);
        this.#ids.set(key, ids);
        const first = key[0] as string;
        const lengths = this.#lengths.get(first) ?? [];
        if (!lengths.includes(key.length)) lengths.push(key.length);
        this.#lengths.set(
          first,
          lengths.sort((a, b) => b - a),
        );
      }
    }
  }

  /** 在一段纯文字里认词：从左往右，每个位置取能匹配上的最长叫法，匹配过的部分不再参与。 */
  match(text: string, line = 1): TermMatch[] {
    const { folded, from, to } = fold(text);
    const matches: TermMatch[] = [];
    let i = 0;
    while (i < folded.length) {
      const found = this.#longestAt(folded, i);
      if (!found) {
        i++;
        continue;
      }
      const start = from[i] as number;
      const end = to[i + found.length - 1] as number;
      matches.push({ start, end, text: text.slice(start, end), ids: found.ids, kind: 'term', line });
      i += found.length;
    }
    return matches;
  }

  #longestAt(folded: string, i: number): { length: number; ids: string[] } | undefined {
    for (const length of this.#lengths.get(folded[i] as string) ?? []) {
      const ids = this.#ids.get(folded.slice(i, i + length));
      if (ids && atBoundary(folded, i, i + length)) return { length, ids };
    }
    return undefined;
  }
}

function atBoundary(folded: string, start: number, end: number): boolean {
  const isWord = (char: string | undefined) => char !== undefined && WORD_CHAR.test(char);
  if (isWord(folded[start]) && isWord(folded[start - 1])) return false;
  if (isWord(folded[end - 1]) && isWord(folded[end])) return false;
  return true;
}

/** 在 Markdown 里认词：跳过代码；[[id|原文]] 直接用它指定的节点，里面不再认词。 */
export function annotateMarkdown(markdown: string, index: TermIndex): TermMatch[] {
  const matches: TermMatch[] = [];
  for (const piece of scanMarkdown(markdown)) {
    if (piece.kind === 'text') {
      for (const match of index.match(markdown.slice(piece.start, piece.end), piece.line)) {
        matches.push({ ...match, start: match.start + piece.start, end: match.end + piece.start });
      }
    }
    if (piece.kind === 'reference') {
      const { id, text } = parseReference(piece.target ?? '');
      matches.push({
        start: piece.start,
        end: piece.end,
        text: text ?? id,
        ids: [id],
        kind: 'link',
        line: piece.line,
      });
    }
  }
  return matches;
}

/** 用节点的标题和别名建认词索引：不用 id（ADR-0007），也不认选题，选题不是术语（ADR-0008）。 */
export function termIndexOf(nodes: NodeInfo[]): TermIndex {
  return new TermIndex(
    nodes
      .filter((node) => node.type !== 'topic')
      .map((node) => ({
        id: node.id,
        names: [node.title, ...node.aliases].filter((name) => name !== undefined),
      })),
  );
}
