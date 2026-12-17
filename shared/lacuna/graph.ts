import type { NodeInfo } from '../../electron/lacuna/read';
import type { NodeType } from '../../electron/lacuna/node';

/** 大纲里的一项：一个节点，以及在它的解释里问到的词（它的 depends_on）。 */
export interface OutlineItem {
  id: string;
  title: string;
  type: NodeType | undefined;
  children: OutlineItem[];
  /** 这个词在同一棵树的上面已经出现过，这里不再展开，免得重复和绕圈。 */
  repeated?: true;
}

export interface Outline {
  /** 每个选题一棵树，树里是一层层问下来的词。 */
  topics: OutlineItem[];
  /** 没有挂在任何选题下的词，按它们之间的依赖组织成树。 */
  loose: OutlineItem[];
}

export interface GraphEdge {
  /** from 依赖 to：在 from 的解释里问到了 to。 */
  from: string;
  to: string;
}

export interface Graph {
  nodes: Array<{ id: string; title: string; type: NodeType | undefined }>;
  /** 只含两端都存在的边。 */
  edges: GraphEdge[];
}

const titleOf = (node: NodeInfo) => node.title ?? node.id;

/**
 * 按选题生成大纲：从每个选题出发，沿着 depends_on 往下展开。
 * 同一个词在一棵树里出现第二次时标成 repeated，不再展开；不同选题之间互不影响，
 * 同一个词可以在两个选题下各出现一次。指向不存在节点的依赖跳过。
 *
 * 最外层只放“顶层选题”：被另一个选题包含的子选题（另一个选题能沿依赖走到它，它却走不回去）
 * 只出现在上级的树里，不再单独列一棵。互相包含成环的选题都算顶层。
 */
export function outlineOf(nodes: NodeInfo[]): Outline {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const allTopics = nodes.filter((node) => node.type === 'topic');
  const reach = new Map(allTopics.map((topic) => [topic.id, reachable(topic, byId)]));
  const contained = (topic: NodeInfo) =>
    allTopics.some(
      (other) => other !== topic && reach.get(other.id)!.has(topic.id) && !reach.get(topic.id)!.has(other.id),
    );

  const covered = new Set<string>();
  const topics = allTopics
    .filter((topic) => !contained(topic))
    .map((topic) => {
      const seen = new Set<string>();
      const tree = expand(topic, byId, seen);
      for (const id of seen) covered.add(id);
      return tree;
    });

  // 剩下的词：没有被其他剩下的词依赖的当作根；全在环里、找不到根时，按文件顺序取第一个没展开过的。
  // 这些树共用一个 seen，同一个词只完整出现一次。
  const rest = nodes.filter((node) => !covered.has(node.id));
  const restIds = new Set(rest.map((node) => node.id));
  const needed = new Set(rest.flatMap((node) => node.dependsOn.filter((id) => restIds.has(id))));
  const loose: OutlineItem[] = [];
  const seen = new Set<string>();
  for (const node of [...rest.filter((node) => !needed.has(node.id)), ...rest]) {
    if (!seen.has(node.id)) loose.push(expand(node, byId, seen, restIds));
  }
  return { topics, loose };
}

/** 从 start 沿着 depends_on 能走到的所有节点，不含它自己（除非绕回来）。 */
function reachable(start: NodeInfo, byId: Map<string, NodeInfo>): Set<string> {
  const seen = new Set<string>();
  const stack = [...start.dependsOn];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    stack.push(...node.dependsOn);
  }
  return seen;
}

/** 沿着 depends_on 展开一个节点。seen 里已有的标成 repeated；给了 allowed 时只展开其中的节点。 */
function expand(
  node: NodeInfo,
  byId: Map<string, NodeInfo>,
  seen: Set<string>,
  allowed?: Set<string>,
): OutlineItem {
  const item: OutlineItem = { id: node.id, title: titleOf(node), type: node.type, children: [] };
  if (seen.has(node.id)) return { ...item, repeated: true };
  seen.add(node.id);
  for (const id of node.dependsOn) {
    const child = byId.get(id);
    if (child && (!allowed || allowed.has(id))) item.children.push(expand(child, byId, seen, allowed));
  }
  return item;
}

/** 以某个节点为根的大纲。节点不存在时返回 undefined。 */
export function outlineFrom(nodes: NodeInfo[], id: string): OutlineItem | undefined {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const root = byId.get(id);
  return root ? expand(root, byId, new Set()) : undefined;
}

/** 整张图的节点和边，给关系图使用。 */
export function graphOf(nodes: NodeInfo[]): Graph {
  const ids = new Set(nodes.map((node) => node.id));
  return {
    nodes: nodes.map((node) => ({ id: node.id, title: titleOf(node), type: node.type })),
    edges: nodes.flatMap((node) =>
      node.dependsOn.filter((id) => ids.has(id)).map((to) => ({ from: node.id, to })),
    ),
  };
}
