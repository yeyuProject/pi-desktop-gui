import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse, stringify } from 'yaml';
import { Type, type Static } from 'typebox';
import {
  branchState,
  flattenBranches,
  type Route,
  type RouteDetails,
  type Branch,
} from '../../shared/lacuna/route';
import { assertValidId, idProblem, YAML_OPTIONS } from './node';
import { readNode, type NodeInfo } from './read';
import { storeRoot, trashFile, withStoreWrite } from './store';
import { LacunaError } from './errors';

const key = Type.String({ minLength: 1 });
const definition = Type.Object({ title: key, note: key }, { additionalProperties: false });
export const routeParams = Type.Object(
  {
    topic: key,
    action: Type.Union([
      Type.Literal('show'),
      Type.Literal('start'),
      Type.Literal('split'),
      Type.Literal('focus'),
      Type.Literal('mark'),
      Type.Literal('summarize'),
      Type.Literal('remove'),
    ]),
    reset: Type.Optional(Type.Boolean()),
    parent: Type.Optional(key),
    branch: Type.Optional(key),
    branches: Type.Optional(Type.Union([Type.Array(definition), Type.Array(key)])),
    state: Type.Optional(
      Type.Union([Type.Literal('open'), Type.Literal('known'), Type.Literal('explained')]),
    ),
    text: Type.Optional(key),
  },
  { additionalProperties: false },
);
type Request = Static<typeof routeParams>;

export function routePath(root: string, topic: string) {
  return path.join(root, 'routes', topic + '.yaml');
}

function checkText(text: unknown, max: number, name: string) {
  if (typeof text !== 'string' || !text.trim() || Array.from(text).length > max)
    throw new LacunaError(name + '不能为空，最多 ' + max + ' 字。');
}

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * 1. 校验文件头，防止把另一选题的路线写回来。
 * 2. 按层核对分支、编号和长度，损坏时停止读取。
 * 3. 确认当前位置仍存在，已用编号不能倒退。
 */
function validate(data: unknown, topic: string): asserts data is Route {
  // 1. 文件名和选题对应，不能跨选题改动。
  if (!object(data) || data.version !== 1 || data.topic !== topic || !Array.isArray(data.branches))
    throw new LacunaError('路线版本、选题或分支列表有误。');
  // 2. 同一编号只能指向一处，避免编辑时改错分支。
  const ids = new Set<string>();
  function visit(items: unknown[], depth: number) {
    for (const b of items) {
      if (depth > 6) throw new LacunaError('路线最多 6 层。');
      if (
        !object(b) ||
        typeof b.id !== 'string' ||
        !/^b[1-9]\d*$/.test(b.id) ||
        !Number.isSafeInteger(Number(b.id.slice(1))) ||
        ids.has(b.id) ||
        typeof b.state !== 'string' ||
        !Object.hasOwn(branchState, b.state) ||
        !Array.isArray(b.children)
      )
        throw new LacunaError('分支编号、状态或子分支有误。');
      ids.add(b.id);
      if (ids.size > 120) throw new LacunaError('一条路线最多 120 个分支。');
      checkText(b.title, 80, '标题');
      checkText(b.note, 200, '说明');
      if (b.summary !== undefined) checkText(b.summary, 2000, '往上推');
      if (
        b.terms !== undefined &&
        (!Array.isArray(b.terms) || b.terms.some((id) => typeof id !== 'string' || idProblem(id)))
      )
        throw new LacunaError('分支里记下的词有误。');
      visit(b.children, depth + 1);
    }
  }
  visit(data.branches, 1);
  // 3. 允许从示例中省略编号记录的文件开始，第一次拆分时从已有最大号继续。
  if (data.current !== undefined && (typeof data.current !== 'string' || !ids.has(data.current)))
    throw new LacunaError('当前分支不存在。');
  if (
    data.lastId !== undefined &&
    (typeof data.lastId !== 'number' ||
      !Number.isSafeInteger(data.lastId) ||
      data.lastId < Math.max(0, ...[...ids].map((id) => Number(id.slice(1)))))
  )
    throw new LacunaError('已用分支编号有误。');
}

export function readRoute(file: string, topic: string) {
  try {
    const data: unknown = parse(readFileSync(file, 'utf8'), { maxAliasCount: 0 });
    validate(data, topic);
    return data;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    const reason = error instanceof LacunaError ? error.message : '请检查文件权限和 YAML 格式。';
    throw new LacunaError('读不了路线文件 ' + file + '。' + reason, { cause: error });
  }
}

function save(file: string, route: Route) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  writeFileSync(temp, stringify(route, YAML_OPTIONS), { flag: 'wx' });
  renameSync(temp, file);
}

function lookup(branches: Branch[], id?: string) {
  const hit = branches.find((b) => b.id === id);
  if (!hit) throw new LacunaError('请用 show 查看路线，再选一个已有的分支编号。');
  return hit;
}

/**
 * 1. 只读取当前选题文件，选题无效时停止，只有明确重置才把旧路线移走。
 * 2. 查看或创建路线，其他操作必须已有路线。
 * 3. 在最新的树上执行一次修改，选题总结只写节点正文。
 * 4. 保存后把本次路线快照返回给对话，不让历史卡片随文件变化。
 */
function apply(root: string, p: Request): RouteDetails {
  // 1. 选题可能刚在其他会话中被删除，锁内只核对这一份文件，不扫描其他节点。
  const topic = assertValidId(p.topic);
  const file = routePath(root, topic);
  const node = readNode(path.join(root, 'nodes', topic + '.md'), (severity, message) => {
    if (severity === 'error') throw new LacunaError('请先选择已有的选题。' + message);
  });
  if (node.type !== 'topic') throw new LacunaError('请先选择已有的选题。');
  if (p.action === 'start' && p.reset && existsSync(file)) trashFile(root, file, 'routes');
  const route = readRoute(file, p.topic);
  const result = (label: string, snapshot = route) => ({
    topic: p.topic,
    action: p.action,
    label,
    route: snapshot,
  });
  // 2. start 可重复调用，未指定 reset 时保留原进度。
  if (p.action === 'show') return result(route ? '查看路线' : '还没有路线');
  if (p.action === 'start') {
    if (route) return result('路线：' + node.title);
    const created: Route = { version: 1, topic: p.topic, branches: [] };
    save(file, created);
    return result('开始学习：' + node.title, created);
  }
  if (!route) throw new LacunaError('还没有路线，请先用 start 创建。');
  // 3. 修改前整批检查编号和上限，失败时不写文件。
  const all = flattenBranches(route.branches);
  const finish = (label: string) => {
    // 4. 写入锁内的最新版本，工具和面板共用同一写法。
    save(file, route);
    return result(label);
  };
  switch (p.action) {
    case 'split': {
      const items = p.branches;
      if (!items || items.length < 2 || items.length > 6 || !items.every((item) => typeof item === 'object'))
        throw new LacunaError('一次请拆 2–6 个分支，每项包含标题和说明。');
      if (all.length + items.length > 120) throw new LacunaError('一条路线最多 120 个分支。');
      const parent = p.parent === undefined ? undefined : lookup(all, p.parent);
      const target = parent ? parent.children : route.branches;
      // 1 层选题下的分支算第一层，新增子分支不能超过第六层。
      const depth = (b: Branch): number => {
        const above = all.find((candidate) => candidate.children.includes(b));
        return above ? 1 + depth(above) : 1;
      };
      if (parent && depth(parent) >= 6) throw new LacunaError('路线最多 6 层。');
      route.lastId ??= Math.max(0, ...all.map((b) => Number(b.id.slice(1))));
      for (const item of items) {
        checkText(item.title, 80, '标题');
        checkText(item.note, 200, '说明');
        target.push({
          id: 'b' + ++route.lastId,
          title: item.title.trim(),
          note: item.note.trim(),
          state: 'open',
          children: [],
        });
      }
      return finish('路线：拆出 ' + items.length + ' 个分支');
    }
    case 'focus': {
      const branch = lookup(all, p.branch);
      route.current = branch.id;
      return finish('当前分支：' + branch.title);
    }
    case 'mark': {
      if (!p.state || !p.branches?.length || !p.branches.every((id) => typeof id === 'string'))
        throw new LacunaError('请选择分支编号和状态。');
      const marked = p.branches.map((id) => lookup(all, id));
      for (const b of marked) b.state = p.state;
      return finish(
        { known: '已了解', open: '改回没走', explained: '讲过' }[p.state] +
          '：' +
          marked.map((b) => b.title).join('、'),
      );
    }
    case 'summarize': {
      const text = p.text?.trim() ?? '';
      checkText(text, 2000, '往上推');
      if (p.branch === undefined) {
        appendFileSync(node.file, '\n\n往上推：' + text + '\n');
        return result('往上推：' + node.title);
      }
      const b = lookup(all, p.branch);
      b.summary = text;
      return finish('往上推：' + b.title);
    }
    case 'remove': {
      const branch = lookup(all, p.branch);
      const parent = all.find((b) => b.children.includes(branch));
      const removed = flattenBranches([branch]);
      const terms = removed.flatMap((b) => b.terms ?? []);
      if (parent && terms.length) parent.terms = [...new Set([...(parent.terms ?? []), ...terms])];
      if (removed.some((b) => b.id === route.current)) delete route.current;
      route.lastId ??= Math.max(0, ...all.map((b) => Number(b.id.slice(1))));
      const list = parent ? parent.children : route.branches;
      list.splice(list.indexOf(branch), 1);
      return finish('删除分支：' + branch.title);
    }
    default:
      throw new LacunaError('请选择路线操作。');
  }
}

export async function runRoute(p: Request) {
  return p.action === 'show' ? apply(storeRoot(), p) : withStoreWrite((root) => apply(root, p));
}

export function routeText({ route }: RouteDetails) {
  if (!route) return '还没有路线';
  const lines = [route.topic];
  const current = route.current;
  function draw(items: Branch[], indent: string) {
    for (const b of items) {
      lines.push(
        indent +
          (b.id === current ? '▶ ' : '') +
          branchState[b.state] +
          ' ' +
          b.id +
          ' ' +
          b.title +
          ' — ' +
          b.note,
      );
      if (b.summary) lines.push(indent + '  往上推：' + b.summary);
      if (b.terms?.length) lines.push(indent + '  词：' + b.terms.join('、'));
      draw(b.children, indent + '  ');
    }
  }
  draw(route.branches, '');
  return lines.join('\n');
}

/**
 * 1. 只给有当前分支的选题挂词，上一层为词时直接跳过。
 * 2. 词和选题依赖已保存，路线损坏时返回文件位置，保留原件。
 * 3. 有当前分支时补上新词，同一分支不重复记。
 */
export function attachTerms(root: string, parent: NodeInfo, ids: string[], warnings: string[]) {
  // 1. 词的下级已经可以通过关系图找到。
  if (parent.type !== 'topic' || !ids.length) return;
  const file = routePath(root, parent.id);
  // 2. 不能因路线损坏让模型误以为记词失败，转而重建词节点。
  try {
    const route = readRoute(file, parent.id);
    if (!route?.current) return;
    // 3. 同一条依赖也可以在不同分支中被问到。
    const branch = lookup(flattenBranches(route.branches), route.current);
    branch.terms = [...new Set([...(branch.terms ?? []), ...ids])];
    save(file, route);
    return parent.id + '/' + branch.id + ' ' + branch.title;
  } catch (error) {
    if (!(error instanceof LacunaError)) throw error;
    warnings.push(
      error.message + '词和选题关联已保存，但没有挂到分支。修好路线后可用 lacuna_link 重新关联。',
    );
  }
}
