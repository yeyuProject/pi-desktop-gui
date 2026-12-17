import { statSync } from 'node:fs';
import { assertValidId, idProblem } from '../lacuna/node';
import { readRoute, routePath, runRoute } from '../lacuna/route';
import { LacunaError } from '../lacuna/errors';
import { flattenBranches, type RouteEdit, type RouteResult } from '../../shared/lacuna/route';
import { LACUNA_MAX_TEXTS, LACUNA_MAX_TEXT_LENGTH } from '../../shared/lacuna';
import type { LacunaService } from '../lacuna';
import type { HandlerContext, HandlerMap } from './handler-context';

interface LacunaHandlerContext extends Pick<HandlerContext, 'text'> {
  lacuna: LacunaService;
  revealRoute: (file: string) => void;
}
export type LacunaHandlerName =
  | 'lacunaStatus'
  | 'lacunaAnnotate'
  | 'lacunaNode'
  | 'lacunaGraph'
  | 'lacunaRoute'
  | 'lacunaRoutes'
  | 'lacunaRouteEdit'
  | 'lacunaRevealRoute';

/** 知溯术语解释和知识图：知识库只有一个，和会话无关（lacuna ADR-0010，见 electron/lacuna.ts）。 */
export function createLacunaHandlers(context: LacunaHandlerContext) {
  const { lacuna } = context;
  const text: HandlerContext['text'] = context.text;

  const handlers: HandlerMap<LacunaHandlerName> = {
    lacunaStatus: async () => lacuna.status(),
    lacunaAnnotate: async (texts) => {
      if (!Array.isArray(texts) || texts.length > LACUNA_MAX_TEXTS) throw new Error('要认词的文字太多');
      for (const value of texts) text(value, LACUNA_MAX_TEXT_LENGTH);
      return lacuna.annotate(texts);
    },
    lacunaNode: async (id) => {
      text(id, 300);
      return lacuna.node(id);
    },
    lacunaGraph: async () => lacuna.graph(),
    lacunaRoutes: () => {
      // 手工创建的文件可能有不合法的名字，不能因此隐藏其他选题。
      return lacuna.nodes
        .filter((n) => n.type === 'topic' && !idProblem(n.id))
        .flatMap((node) => {
          const file = routePath(lacuna.root, node.id);
          const stat = statSync(file, { throwIfNoEntry: false });
          return stat ? [{ topic: node.id, title: node.title ?? node.id, modified: stat.mtimeMs }] : [];
        })
        .sort((a, b) => b.modified - a.modified);
    },
    /**
     * 1. 检查选题编号再定位文件，非法编号不能用于打开文件夹。
     * 2. 只取路线用到的词名，避免每次切换分支都读一遍知识库。
     * 3. 文件损坏时保留原件，返回原因和已确定的路径。
     */
    lacunaRoute: (topic: string): RouteResult => {
      text(topic, 300);
      // 1. 只有校验通过的编号才对应可打开的文件。
      const reason = idProblem(topic);
      if (reason) return { reason };
      const file = routePath(lacuna.root, topic);
      try {
        const route = readRoute(file, topic);
        // 2. 词标签跟随节点缓存，已经删除的词不再显示。
        const terms: Record<string, string> = {};
        for (const branch of flattenBranches(route?.branches ?? [])) {
          for (const id of branch.terms ?? []) {
            const node = lacuna.node(id);
            if (node) terms[id] = node.title;
          }
        }
        return { route, terms };
      } catch (error) {
        // 3. 让用户知道需要修复哪一份路线。
        console.error('[lacuna]', error);
        return {
          file,
          reason:
            error instanceof LacunaError ? error.message : '读不了路线文件 ' + file + '，请检查读取权限。',
        };
      }
    },
    lacunaRouteEdit: async (topic: string, edit: RouteEdit) => {
      text(topic, 300);
      if (
        edit?.action === 'mark' &&
        (edit.state === 'known' || edit.state === 'open') &&
        Array.isArray(edit.branches) &&
        edit.branches.every((id) => typeof id === 'string')
      ) {
        await runRoute({ topic, action: 'mark', state: edit.state, branches: edit.branches });
        return;
      }
      if (edit?.action === 'remove' && typeof edit.branch === 'string') {
        await runRoute({ topic, action: 'remove', branch: edit.branch });
        return;
      }
      throw new Error('面板只能标记或删除已有分支。');
    },
    lacunaRevealRoute: (topic: string) => {
      text(topic, 300);
      context.revealRoute(routePath(lacuna.root, assertValidId(topic)));
    },
  };
  return { handlers };
}
