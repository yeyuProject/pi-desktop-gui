import { existsSync, writeFileSync } from 'node:fs';
import { attachTerms, routeParams, routePath, routeText, runRoute } from './route';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type, type Static, type TSchema } from 'typebox';
import path from 'node:path';
import { nodeView } from '../../shared/lacuna/view';
import { checkNameClashes, checkReferences, graphOf } from './check';
import { loadConfig } from './config';
import { LacunaError } from './errors';
import {
  assertValidId,
  extractReferences,
  normalizeTerm,
  parseReference,
  renderNode,
  slugify,
  type NodeMeta,
} from './node';
import { nameIndex, readStore, type NodeInfo } from './read';
import { storeRoot, trashFile, withStoreWrite } from './store';
import { addDependencies, removeDependencies } from './write';

const text = Type.String({ pattern: '\\S' });
const ids = Type.Array(text, { minItems: 1, uniqueItems: true });
const type = Type.Union([Type.Literal('concept'), Type.Literal('topic'), Type.Literal('adr')]);
const addParams = Type.Object(
  {
    title: text,
    id: Type.Optional(text),
    type: Type.Optional(type),
    aliases: Type.Optional(ids),
    note: Type.Optional(Type.String({ description: '用空行分开简短解释、详细解释和出处。' })),
    'needed-by': Type.Optional(ids),
    depends_on: Type.Optional(ids),
  },
  { additionalProperties: false },
);

function existing(nodes: NodeInfo[], id: string) {
  const node = nodes.find((item) => item.id === id);
  if (!node) throw new LacunaError('节点「' + id + '」不存在，请先查找已有的词或选题。');
  return node;
}

/**
 * 1. 检查节点名称、依赖和上一层，避免建出无法关联的词。
 * 2. 把新节点放进待检查的图，错误阻止写入，重名和缺失引用给出提醒。
 * 3. 新建节点并保存上一层的依赖，再把难词挂到当前分支。路线损坏只提醒。
 */
function addNode(root: string, p: Static<typeof addParams>) {
  // 1. 同一叫法的全角、半角和大小写只保留第一种。
  const { nodes, problems } = readStore(root);
  const title = p.title.trim();
  const id = assertValidId(p.id ?? slugify(title));
  if (nodes.some((n) => n.id === id))
    throw new LacunaError('节点「' + id + '」已经存在，请用 lacuna_link 关联，或换一个 id。');
  const parents = (p['needed-by'] ?? []).map((key) => existing(nodes, assertValidId(key)));
  const problem = problems.find(
    (issue) => issue.severity === 'error' && parents.some((parent) => parent.file === issue.file),
  );
  if (problem) throw new LacunaError('请先修好上一层节点 ' + problem.file + '。' + problem.message);
  const deps = (p.depends_on ?? []).map(assertValidId);
  if (deps.includes(id)) throw new LacunaError('节点不能依赖自己。');
  const names = new Set([normalizeTerm(title)]);
  const aliases = (p.aliases ?? [])
    .map((a) => a.trim())
    .filter((a) => {
      const key = normalizeTerm(a);
      if (names.has(key)) return false;
      names.add(key);
      return true;
    });
  const meta: NodeMeta = {
    id,
    title,
    aliases,
    type: p.type ?? 'concept',
    created: new Date().toISOString().slice(0, 10),
    depends_on: deps,
  };
  const file = path.join(root, 'nodes', id + '.md');
  const body = p.note ?? '';
  const node: NodeInfo = {
    id,
    file,
    title,
    aliases,
    type: meta.type,
    status: undefined,
    dependsOn: deps,
    body,
    references: extractReferences(body),
  };
  // 2. 复用知识库检查规则，先报错再落盘，避免留下半个节点。
  const graph = graphOf([...nodes, node]);
  const warnings = deps
    .filter((dep) => !graph.existing.has(dep))
    .map((dep) => '依赖的节点「' + dep + '」还不存在');
  checkReferences(node.references, graph, (severity, message) => {
    if (severity === 'error') throw new LacunaError(message);
    warnings.push(message);
  });
  checkNameClashes(node, graph, (_, message) => warnings.push(message));
  // 3. 先存选题依赖，确保路线损坏时知识图里仍然能找到这个词。
  writeFileSync(file, renderNode(meta, body), { flag: 'wx' });
  for (const parent of parents) addDependencies(parent.file, [id]);
  const attachedTo =
    meta.type === 'concept'
      ? parents
          .map((parent) => attachTerms(root, parent, [id], warnings))
          .filter((value) => value !== undefined)
      : [];
  return {
    id,
    title,
    neededBy: parents.map((parent) => parent.id),
    attachedTo,
    warnings,
  };
}

/**
 * 1. 先确认所有待删节点都存在，再从其他节点解除依赖。
 * 2. 保留用户手写的引用并提示位置，原文件移到回收目录。
 */
function removeNodes(root: string, keys: string[]) {
  const { nodes } = readStore(root);
  // 1. 一个 id 写错时整批不删。
  const removed = keys.map((key) => existing(nodes, assertValidId(key)));
  const warnings: string[] = [];
  for (const node of nodes) {
    if (keys.includes(node.id)) continue;
    if (node.dependsOn.some((dep) => keys.includes(dep))) removeDependencies(node.file, keys);
    // 2. 正文可能有用户笔记，不能一起改掉。
    for (const ref of node.references)
      if (keys.includes(parseReference(ref.target).id))
        warnings.push(node.id + ' 第 ' + ref.line + ' 行仍引用 [[' + ref.target + ']]');
  }
  for (const node of removed) {
    if (node.type === 'topic') {
      const file = routePath(root, node.id);
      if (existsSync(file)) trashFile(root, file, 'routes');
    }
    trashFile(root, node.file);
  }
  return { removed: keys, warnings };
}

function lacunaTool<S extends TSchema, D>(
  name: string,
  description: string,
  parameters: S,
  run: (input: Static<S>) => D,
  display?: (value: Awaited<D>) => string,
) {
  return {
    name,
    label: description,
    description,
    parameters,
    exposure: 'model-only' as const,
    executionMode: 'sequential' as const,
    async execute(_id: string, input: Static<S>) {
      const details = await run(input);
      return {
        content: [{ type: 'text' as const, text: display ? display(details) : JSON.stringify(details) }],
        details,
      };
    },
  };
}

export const findTool = lacunaTool(
  'lacuna_find',
  '按词、别名或 id 查找知溯节点。',
  Type.Object({ term: text }),
  ({ term }) => {
    const { nodes } = readStore(storeRoot());
    return nameIndex(nodes)(term).map((node) => nodeView(node, nodes));
  },
);
export const showTool = lacunaTool(
  'lacuna_show',
  '查看知溯节点的解释和上下游。',
  Type.Object({ id: text }),
  ({ id }) => {
    const { nodes } = readStore(storeRoot());
    const matches = nameIndex(nodes)(id);
    const node = matches.find((n) => n.id === id);
    if (!node && matches.length > 1)
      throw new LacunaError('有多个同名节点，请指定 id：' + matches.map((n) => n.id).join('、'));
    return nodeView(node ?? matches[0] ?? existing(nodes, id), nodes);
  },
);
export const listTool = lacunaTool(
  'lacuna_list',
  '列出知溯节点，可按类型筛选。',
  Type.Object({ type: Type.Optional(type) }),
  (p) =>
    readStore(storeRoot())
      .nodes.filter((n) => !p.type || n.type === p.type)
      .map(({ id, title, type, aliases }) => ({ id, title, type, aliases })),
);
export const addTool = lacunaTool(
  'lacuna_add',
  '新建知溯节点。默认 concept，选题用 topic，决策用 adr。needed-by 是提问所在的上一层 id 列表。',
  addParams,
  (p) => withStoreWrite((root) => addNode(root, p)),
);
export const linkTool = lacunaTool(
  'lacuna_link',
  '为上一层节点 id 添加依赖的词。',
  Type.Object({ id: text, depends_on: ids }),
  (p) =>
    withStoreWrite((root) => {
      const { nodes } = readStore(root);
      const parent = existing(nodes, assertValidId(p.id));
      const deps = p.depends_on.map(assertValidId);
      if (deps.includes(parent.id)) throw new LacunaError('节点不能依赖自己。');
      const added = addDependencies(parent.file, deps);
      const warnings: string[] = [];
      const attachedTo = attachTerms(
        root,
        parent,
        nodes.filter((n) => n.type === 'concept' && deps.includes(n.id)).map((n) => n.id),
        warnings,
      );
      return {
        added,
        attachedTo,
        warnings,
        missing: deps.filter((dep) => !nodes.some((n) => n.id === dep)),
      };
    }),
);
export const removeTool = lacunaTool(
  'lacuna_remove',
  '按用户要求把节点移入回收目录。',
  Type.Object({ ids }),
  (p) => withStoreWrite((root) => removeNodes(root, p.ids)),
);
export const configTool = lacunaTool(
  'lacuna_config',
  '查看知溯学习设置，包括 dive.mode。',
  Type.Object({}),
  () => loadConfig(),
);

export const routeTool = lacunaTool(
  'lacuna_route',
  '学习路线。show 查看，start 创建（reset 为 true 时移走旧路线），split 在 parent 下追加 2–6 个 {title,note}，focus 选 branch，mark 用 branches 编号列表和 state，summarize 用 text 写 branch 或选题总结，remove 删除 branch 子树。',
  routeParams,
  runRoute,
  routeText,
);

export function registerLacuna(pi: ExtensionAPI, skills: string | undefined) {
  const names = new Set<string>();
  if (!skills) return names;
  pi.on('resources_discover', () => ({ skillPaths: [skills] }));
  for (const tool of [findTool, showTool, listTool, addTool, linkTool, removeTool, configTool, routeTool]) {
    names.add(tool.name);
    pi.registerTool<TSchema, unknown>(tool);
  }
  const enable = () => {
    const active = pi.getActiveTools();
    const missing = [...names].filter((name) => !active.includes(name));
    if (missing.length) pi.setActiveTools([...active, ...missing]);
  };
  pi.on('session_start', enable);
  pi.on('session_tree', enable);
  pi.on('before_agent_start', enable);
  return names;
}
