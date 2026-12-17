import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import {
  NODE_STATUSES,
  NODE_TYPES,
  extractReferences,
  idProblem,
  normalizeTerm,
  splitFrontmatter,
  type NodeStatus,
  type NodeType,
  type Reference,
} from './node';

export type Severity = 'error' | 'warning';

export interface Problem {
  file: string;
  /** error：格式不对，必须修；warning：格式没问题，但有没收尾的地方，比如引用的节点还没创建。 */
  severity: Severity;
  message: string;
}

export type Report = (severity: Severity, message: string) => void;

/** 从一个节点文件里读出的信息。frontmatter 有错时，读不出来的字段为空。 */
export interface NodeInfo {
  file: string;
  /** 取自文件名。文件存在，节点就算存在。 */
  id: string;
  title: string | undefined;
  aliases: string[];
  type: NodeType | undefined;
  status: NodeStatus | undefined;
  /** 合法的 depends_on 条目。 */
  dependsOn: string[];
  /** 正文里的 [[...]]，行号是整个文件里的行号。 */
  references: Reference[];
  /** frontmatter 之后的全部正文，包括 # 标题那一行。 */
  body: string;
}

export interface StoreContents {
  /** 按文件名排序。 */
  nodes: NodeInfo[];
  /** 读文件、解析 frontmatter 时发现的问题。 */
  problems: Problem[];
}

// status 从 ADR-0006 起是可选的。
const REQUIRED_FIELDS = ['id', 'title', 'type', 'created', 'depends_on'] as const;

/** 读出知识库里的所有节点，同时校验 frontmatter，格式见 docs/node-format.md。只读，不会修改或创建任何文件。 */
export function readStore(root: string): StoreContents {
  const problems: Problem[] = [];
  const nodes = listNodeFiles(path.join(root, 'nodes')).map((file) =>
    readNode(file, (severity, message) => problems.push({ file, severity, message })),
  );
  return { nodes, problems };
}

/**
 * 按叫法找节点：id、title、aliases 都算节点的叫法，比较前先用 normalizeTerm 规范化（ADR-0005）。
 * 返回的函数可以反复调用。一个叫法可能对应多个节点。
 */
export function nameIndex(nodes: NodeInfo[]): (term: string) => NodeInfo[] {
  const index = new Map<string, NodeInfo[]>();
  for (const node of nodes) {
    const names = new Set(
      [node.id, node.title, ...node.aliases].filter((n) => n !== undefined).map(normalizeTerm),
    );
    for (const name of names) index.set(name, [...(index.get(name) ?? []), node]);
  }
  return (term) => index.get(normalizeTerm(term)) ?? [];
}

function listNodeFiles(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return (
    entries
      // 跳过隐藏文件：编辑器的临时文件、锁文件，以及把 nodes/ 当作 Obsidian 库时生成的 .obsidian/。
      .filter((entry) => !entry.name.startsWith('.') && entry.name.endsWith('.md') && !entry.isDirectory())
      .map((entry) => path.join(dir, entry.name))
      .sort()
  );
}

export function readNode(file: string, report: Report): NodeInfo {
  const id = path.basename(file, '.md');
  const node: NodeInfo = {
    file,
    id,
    title: undefined,
    aliases: [],
    type: undefined,
    status: undefined,
    dependsOn: [],
    references: [],
    body: '',
  };
  const nameProblem = idProblem(id);
  if (nameProblem) report('error', `文件名就是 id，${nameProblem}`);

  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    console.error('[lacuna]', file, error);
    report('error', '读不了这个文件，请检查文件是否存在和读取权限。');
    return node;
  }
  const split = splitFrontmatter(text);
  if (!split) {
    report('error', '文件开头缺少 frontmatter：第一行应该是 ---，然后是字段，再用一行 --- 结束');
    return node;
  }
  node.body = split.body;
  node.references = extractReferences(split.body).map((ref) => ({
    ...ref,
    line: ref.line + split.bodyLine - 1,
  }));

  const doc = parseDocument(split.frontmatter, { prettyErrors: false });
  const yamlError = doc.errors[0];
  if (yamlError) {
    // +2：frontmatter 从文件第 2 行开始，行号又从 1 开始数。
    const line = (split.frontmatter.slice(0, yamlError.pos[0]).match(/\n/g)?.length ?? 0) + 2;
    console.error('[lacuna]', file, yamlError);
    report('error', `frontmatter 第 ${line} 行不是合法的 YAML，请检查这一行的缩进和引号。`);
    return node;
  }
  const data: unknown = doc.toJS();
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    report('error', 'frontmatter 应该是“字段: 值”的形式');
    return node;
  }
  const fields = data as Record<string, unknown>;
  // 不认识的字段不报错：用户和 Obsidian 可能会加 tags 之类的字段。
  for (const key of REQUIRED_FIELDS) {
    if (!(key in fields)) report('error', `缺少字段 ${key}`);
  }

  const readString = (key: string): string | undefined => {
    const value = fields[key];
    if (value === undefined) return undefined;
    if (typeof value === 'string') return value;
    const hint =
      typeof value === 'number' || typeof value === 'boolean' ? '；纯数字、true、false 这类值要加引号' : '';
    report('error', `${key} 应该是字符串${hint}`);
    return undefined;
  };

  const metaId = readString('id');
  if (metaId !== undefined && metaId !== id) {
    // 和文件名一致时不用再查：文件名不合法的问题上面已经报过了。
    report('error', idProblem(metaId) ?? `id「${metaId}」和文件名「${id}.md」不一致`);
  }

  const title = readString('title');
  if (title !== undefined) {
    node.title = title.trim() ? title : undefined;
    if (!node.title) report('error', 'title 不能为空');
  }

  const type = readString('type');
  if (type !== undefined) {
    const valid = (NODE_TYPES as readonly string[]).includes(type);
    if (valid) node.type = type as NodeType;
    if (!valid) report('error', `type 只能是 ${NODE_TYPES.join('、')}，现在是「${type}」`);
  }

  const status = readString('status');
  if (status !== undefined) {
    const valid = (NODE_STATUSES as readonly string[]).includes(status);
    if (valid) node.status = status as NodeStatus;
    if (!valid) report('error', `status 只能是 ${NODE_STATUSES.join('、')}，现在是「${status}」`);
  }

  const created = readString('created');
  if (created !== undefined && !isDate(created)) {
    report('error', `created 应该是 YYYY-MM-DD 格式的日期，现在是「${created}」`);
  }

  // aliases 是可选字段；Obsidian 清空属性时可能留下 aliases: 这样的空值，当作没有别名。
  if (fields.aliases !== undefined && fields.aliases !== null)
    node.aliases = readAliases(fields.aliases, report);
  if ('depends_on' in fields) node.dependsOn = readDependsOn(fields.depends_on, id, report);
  return node;
}

function readAliases(value: unknown, report: Report): string[] {
  if (!Array.isArray(value)) {
    report('error', 'aliases 应该是列表，例如 aliases: [Layer Normalization, LN]');
    return [];
  }
  const valid: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '') {
      report('error', `aliases 里的每一项都应该是不为空的字符串，「${String(item)}」不是；纯数字要加引号`);
      continue;
    }
    if (valid.some((alias) => normalizeTerm(alias) === normalizeTerm(item))) {
      report('warning', `aliases 里的「${item}」重复了`);
      continue;
    }
    valid.push(item);
  }
  return valid;
}

function readDependsOn(value: unknown, selfId: string, report: Report): string[] {
  if (!Array.isArray(value)) {
    report('error', 'depends_on 应该是列表，没有依赖时写 depends_on: []');
    return [];
  }
  const valid: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      report('error', `depends_on 里的每一项都应该是 id 字符串，「${String(item)}」不是`);
      continue;
    }
    const problem = idProblem(item);
    if (problem) {
      report('error', `depends_on 里的 ${problem}`);
      continue;
    }
    if (item === selfId) {
      report('error', '节点不能依赖自己');
      continue;
    }
    if (valid.includes(item)) {
      report('warning', `depends_on 里的「${item}」重复了`);
      continue;
    }
    valid.push(item);
  }
  return valid;
}

function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  // 2026-02-30 这类不存在的日期会被顺延到下个月，转回字符串就对不上了。
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}
