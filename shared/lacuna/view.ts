import { summaryOf, type NodeStatus, type NodeType } from '../../electron/lacuna/node';
import type { NodeInfo } from '../../electron/lacuna/read';

export interface NodeRef {
  id: string;
  /** 节点不存在或没有标题时为 undefined。 */
  title: string | undefined;
}

/** 一个节点对外展示的样子，`show`、`find --json` 和界面都用它。 */
export interface NodeView {
  id: string;
  title: string | undefined;
  type: NodeType | undefined;
  status: NodeStatus | undefined;
  aliases: string[];
  /** 标题下的第一段，用于悬停预览（ADR-0006）。 */
  summary: string;
  /** 标题下的全部正文。 */
  body: string;
  /** 这个节点依赖的节点。 */
  dependsOn: NodeRef[];
  /** 依赖这个节点的节点，也就是“在哪些地方问到了它”。 */
  dependedBy: NodeRef[];
  file: string;
}

export function nodeView(node: NodeInfo, all: NodeInfo[]): NodeView {
  const byId = new Map(all.map((other) => [other.id, other]));
  const ref = (id: string): NodeRef => ({ id, title: byId.get(id)?.title });
  return {
    id: node.id,
    title: node.title,
    type: node.type,
    status: node.status,
    aliases: node.aliases,
    summary: summaryOf(node.body),
    body: node.body.replace(/^\s*# .*(?:\r?\n|$)/, '').trim(),
    dependsOn: node.dependsOn.map(ref),
    dependedBy: all.filter((other) => other.dependsOn.includes(node.id)).map((other) => ref(other.id)),
    file: node.file,
  };
}
