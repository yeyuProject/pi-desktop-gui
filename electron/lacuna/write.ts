import { readFileSync, writeFileSync } from 'node:fs';
import { isScalar, isSeq, parseDocument, type Document, type YAMLSeq } from 'yaml';
import { LacunaError } from './errors';
import { YAML_OPTIONS, splitFrontmatter } from './node';

/**
 * 给已有节点的 depends_on 加上几个 id，已经有的跳过。返回这次实际加上的 id。
 * 用 yaml 的 Document 修改，保留其他字段、注释和正文不变。
 */
export function addDependencies(file: string, ids: string[]): string[] {
  return updateDependencies(file, (list, doc) => {
    const existing = new Set(list.items.map(itemText));
    const added = ids.filter((id, index) => !existing.has(id) && ids.indexOf(id) === index);
    for (const id of added) list.add(doc.createNode(id));
    return added;
  });
}

/** 从已有节点的 depends_on 里去掉几个 id。返回这次实际去掉的 id。 */
export function removeDependencies(file: string, ids: string[]): string[] {
  return updateDependencies(file, (list) => {
    const removed: string[] = [];
    list.items = list.items.filter((item) => {
      const id = itemText(item);
      if (!ids.includes(id)) return true;
      if (!removed.includes(id)) removed.push(id);
      return false;
    });
    return removed;
  });
}

function itemText(item: unknown): string {
  return String(isScalar(item) ? item.value : item);
}

function updateDependencies(file: string, change: (list: YAMLSeq, doc: Document) => string[]): string[] {
  const text = readFileSync(file, 'utf8');
  const split = splitFrontmatter(text);
  if (!split) throw new LacunaError(`${file} 开头缺少 frontmatter，请先修正文件开头的节点信息`);
  const doc = parseDocument(split.frontmatter);
  if (doc.errors.length > 0)
    throw new LacunaError(`${file} 的 frontmatter 不是合法的 YAML，请先修正文件开头的节点信息`);

  let list = doc.get('depends_on', true);
  if (list === undefined || list === null || (isScalar(list) && list.value === null)) {
    doc.set('depends_on', doc.createNode([]));
    list = doc.get('depends_on', true);
  }
  if (!isSeq(list)) throw new LacunaError(`${file} 的 depends_on 不是列表，请先修正文件开头的节点信息`);

  const changed = change(list, doc);
  if (changed.length === 0) return [];
  // 有依赖时用和 lacuna_add 一样的分行写法，空了就写成 depends_on: []。
  list.flow = list.items.length === 0;
  writeFileSync(file, `---\n${doc.toString(YAML_OPTIONS)}---\n${split.body}`);
  return changed;
}
