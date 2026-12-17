import { readFileSync } from 'node:fs';
import { extractReferences, idProblem, normalizeTerm, parseReference, slugify, type Reference } from './node';
import { nameIndex, readStore, type NodeInfo, type Problem, type Report } from './read';

export type { Problem, Severity } from './read';

export interface CheckReport {
  /** 检查了多少个文件。 */
  fileCount: number;
  /** 按文件排序，同一个文件内按发现的顺序排列。 */
  problems: Problem[];
}

/** 检查知识库里的所有节点：frontmatter 格式、依赖、正文引用，以及叫法重名。只读。 */
export function checkStore(root: string): CheckReport {
  const { nodes, problems } = readStore(root);
  const graph = graphOf(nodes);
  for (const node of nodes) {
    const report: Report = (severity, message) => problems.push({ file: node.file, severity, message });
    for (const dep of node.dependsOn) {
      if (!graph.existing.has(dep)) report('warning', `依赖的节点「${dep}」还不存在`);
    }
    checkReferences(node.references, graph, report);
    checkNameClashes(node, graph, report);
  }
  const order = new Map(nodes.map((node, index) => [node.file, index]));
  problems.sort((a, b) => (order.get(a.file) ?? 0) - (order.get(b.file) ?? 0));
  return { fileCount: nodes.length, problems };
}

/**
 * 检查任意 Markdown 文件（笔记、讲解、文档）里的 [[...]] 引用，对照 root 知识库里的节点。
 * 只检查引用，不要求这些文件有 frontmatter。
 */
export function checkFiles(root: string, files: string[]): CheckReport {
  const graph = graphOf(readStore(root).nodes);
  const problems: Problem[] = [];
  for (const file of files) {
    const report: Report = (severity, message) => problems.push({ file, severity, message });
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      console.error('[lacuna]', file, error);
      report('error', '读不了这个文件，请检查文件是否存在和读取权限。');
      continue;
    }
    checkReferences(extractReferences(text), graph, report);
  }
  return { fileCount: files.length, problems };
}

interface Graph {
  /** 文件存在就算节点存在，即使它的 frontmatter 有错，免得一个错误引出一串“不存在”的提醒。 */
  existing: Set<string>;
  find: (term: string) => NodeInfo[];
}

export function graphOf(nodes: NodeInfo[]): Graph {
  return { existing: new Set(nodes.map((node) => node.id)), find: nameIndex(nodes) };
}

export function checkReferences(references: Reference[], graph: Graph, report: Report): void {
  // 同一个不存在的节点在一个文件里被引用多次时，只提醒一次，列出所有行号。
  const missing = new Map<string, number[]>();
  for (const { target, line } of references) {
    const { id, text } = parseReference(target);
    const where = `第 ${line} 行：[[${target}]]`;
    if (id.includes('#')) {
      report('error', `${where} 目前不支持：不能用 [[id#标题]] 链到节点里的某一节`);
      continue;
    }
    if (text !== undefined && text.trim() === '') {
      report('error', `${where} 的 | 后面要写正文里显示的文字，不想写就去掉 |`);
      continue;
    }
    if (idProblem(id)) {
      const part = text === undefined ? ' 里' : ' 的 | 前面';
      report('error', `${where}${part}应该写节点 id${suggest(id, text ?? id, graph)}`);
      continue;
    }
    if (!graph.existing.has(id)) {
      const lines = missing.get(id) ?? [];
      if (!lines.includes(line)) lines.push(line);
      missing.set(id, lines);
    }
  }
  for (const [id, lines] of missing) {
    report('warning', `第 ${lines.join('、')} 行引用的节点「${id}」还不存在`);
  }
}

/** 给写错的引用找建议写法：先按叫法找节点（标题、别名），找不到再用生成 id 的规则。 */
function suggest(written: string, shown: string, graph: Graph): string {
  const term = written.trim();
  const ids = graph.find(term).map((node) => node.id);
  if (ids.length === 1) return `。「${term}」是节点 ${ids[0]} 的叫法，可以改成 [[${ids[0]}|${shown}]]`;
  if (ids.length > 1) return `。「${term}」是 ${ids.join('、')} 这几个节点的叫法，选一个写成 [[id|${shown}]]`;
  const slug = slugify(written);
  return slug && slug !== written ? `，可以改成 [[${slug}|${shown}]]` : '';
}

/** 一个叫法对应多个节点时提醒。不报错，因为不同领域的术语确实可能重名（ADR-0005）。 */
export function checkNameClashes(node: NodeInfo, graph: Graph, report: Report): void {
  const seen = new Set<string>();
  for (const name of [node.id, node.title, ...node.aliases]) {
    if (name === undefined || seen.has(normalizeTerm(name))) continue;
    seen.add(normalizeTerm(name));
    const others = graph
      .find(name)
      .filter((other) => other !== node)
      .map((other) => other.id);
    if (others.length > 0)
      report('warning', `叫法「${name}」也是 ${others.join('、')} 的叫法，确认它们是不是同一个概念`);
  }
}
