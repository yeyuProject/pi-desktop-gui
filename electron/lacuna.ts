import { watch, existsSync, type FSWatcher } from 'node:fs';
import path from 'node:path';
import type { AppEvent } from '../shared/types';
import { readStore } from './lacuna/read';
import { storeRoot } from './lacuna/store';
import { annotateMarkdown, termIndexOf } from '../shared/lacuna/terms';
import { graphOf, outlineOf } from '../shared/lacuna/graph';
import { nodeView, type NodeView } from '../shared/lacuna/view';
import type {
  LacunaAnnotation,
  LacunaGraph,
  LacunaGraphResult,
  LacunaMatch,
  LacunaNode,
  LacunaRef,
  LacunaStatus,
  LacunaTerm,
} from '../shared/lacuna';

export type LacunaChangedEvent = Extract<AppEvent, { type: 'lacunaChanged' }>;

function read(root: string) {
  const { nodes } = readStore(root);
  return {
    nodes,
    index: termIndexOf(nodes),
    views: new Map(nodes.map((node) => [node.id, nodeView(node, nodes)])),
  };
}

export class LacunaService {
  readonly root = storeRoot();
  #store?: ReturnType<typeof read>;
  #graph?: LacunaGraph;
  #revision = 0;
  #watchers = new Map<string, FSWatcher>();
  #poll?: NodeJS.Timeout;
  #timer?: NodeJS.Timeout;
  #nodesChanged = false;

  constructor(private notify: (event: LacunaChangedEvent) => void) {}

  #load() {
    if (!this.#store) {
      this.#store = read(this.root);
      this.#watch();
    }
    return this.#store;
  }

  get nodes() {
    return this.#load().nodes;
  }

  status(): LacunaStatus {
    try {
      return {
        available: true,
        scope: 'personal',
        root: this.root,
        nodeCount: this.#load().nodes.length,
        revision: this.#revision,
      };
    } catch (error) {
      return { available: false, reason: reasonOf(error) };
    }
  }

  annotate(texts: string[]): LacunaAnnotation[] {
    try {
      const store = this.#load();
      return texts.map((text) => {
        const terms: Record<string, LacunaTerm> = {};
        const matches: LacunaMatch[] = [];
        for (const match of annotateMarkdown(text, store.index)) {
          const ids = match.ids.filter((id) => store.views.has(id));
          if (!ids.length) continue;
          matches.push({ start: match.start, end: match.end, text: match.text, ids, kind: match.kind });
          for (const id of ids) terms[id] ??= termOf(store.views.get(id)!);
        }
        return { matches, terms };
      });
    } catch (error) {
      console.error('[lacuna]', error);
      return texts.map(() => ({ matches: [], terms: {} }));
    }
  }

  node(id: string) {
    const view = this.#load().views.get(id);
    return view ? nodeOf(view) : null;
  }

  graph(): LacunaGraphResult {
    try {
      const { nodes } = this.#load();
      this.#graph ??= { outline: outlineOf(nodes), ...graphOf(nodes) };
      return { graph: this.#graph };
    } catch (error) {
      return { reason: reasonOf(error) };
    }
  }

  /**
   * 1. 合并同一次写入的多条通知，只要节点也变过就按节点刷新。
   * 2. 只改路线时沿用原有词表和关系图，通知面板重读路线。
   */
  #changed(scope: LacunaChangedEvent['scope']) {
    // 1. 记词会先写节点再写路线，后一个事件不能盖掉前一个。
    this.#nodesChanged ||= scope === 'nodes';
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      // 2. 切换当前分支、标记已了解都不会改变词表。
      const changed = this.#nodesChanged ? 'nodes' : 'routes';
      if (this.#nodesChanged) {
        this.#store = undefined;
        this.#graph = undefined;
        this.#nodesChanged = false;
      }
      this.notify({ type: 'lacunaChanged', root: this.root, revision: ++this.#revision, scope: changed });
    }, 150);
  }

  /**
   * 1. 监听已存在的目录，目录被移走时重新等待它出现。
   * 2. 首次使用前不创建目录，发现目录出现后通知已打开的面板。
   */
  #watch() {
    // 1. 多个窗口和会话共用同一份数据，每个目录只监听一次。
    const dirs = ['nodes', 'routes'] as const;
    for (const dir of dirs) {
      const target = path.join(this.root, dir);
      if (this.#watchers.has(dir) || !existsSync(target)) continue;
      const watcher = watch(target, () => this.#changed(dir));
      this.#watchers.set(dir, watcher);
      watcher.on('error', () => {
        watcher.close();
        this.#watchers.delete(dir);
        this.#watch();
        this.#changed(dir);
      });
    }
    // 2. 只在目录还没出现时轮询，避免一直扫描文件。
    if (this.#watchers.size === dirs.length || this.#poll) return;
    this.#poll = setInterval(() => {
      const added = dirs.find((dir) => !this.#watchers.has(dir) && existsSync(path.join(this.root, dir)));
      if (!added) return;
      clearInterval(this.#poll);
      this.#poll = undefined;
      this.#watch();
      this.#changed(added);
    }, 500);
    this.#poll.unref();
  }

  dispose() {
    for (const watcher of this.#watchers.values()) watcher.close();
    this.#watchers.clear();
    clearInterval(this.#poll);
    clearTimeout(this.#timer);
  }
}

function reasonOf(error: unknown): string {
  console.error('[lacuna]', error);
  return '读取知溯知识库时出错，详细信息已写入诊断日志';
}

const refOf = (ref: { id: string; title: string | undefined }): LacunaRef =>
  ref.title === undefined ? { id: ref.id } : { id: ref.id, title: ref.title };

function termOf(view: NodeView): LacunaTerm {
  return { id: view.id, title: view.title ?? view.id, aliases: view.aliases, summary: view.summary };
}

function nodeOf(view: NodeView): LacunaNode {
  return {
    ...termOf(view),
    type: view.type,
    body: view.body,
    dependsOn: view.dependsOn.map(refOf),
    dependedBy: view.dependedBy.map(refOf),
  };
}
