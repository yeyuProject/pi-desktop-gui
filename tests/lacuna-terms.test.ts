import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NodeInfo } from '../electron/lacuna/read';
import { TermIndex, annotateMarkdown, termIndexOf } from '../shared/lacuna/terms';

const index = new TermIndex([
  { id: 'vae', names: ['变分自编码器', 'VAE', 'Variational Autoencoder'] },
  { id: 'autoencoder', names: ['自编码器'] },
  { id: 'ln', names: ['LN'] },
  { id: 'c', names: ['C'] },
  { id: 'cpp', names: ['C++'] },
  { id: 'attention-ml', names: ['注意力'] },
  { id: 'attention-psy', names: ['注意力'] },
]);

/** 只看认出的原文和对应的 id，方便断言。 */
function found(text: string): string[] {
  return index.match(text).map((m) => `${text.slice(m.start, m.end)}→${m.ids.join('/')}`);
}

test('从左往右，每处取最长的叫法', () => {
  assert.deepEqual(found('先学变分自编码器，再学自编码器'), ['变分自编码器→vae', '自编码器→autoencoder']);
});

test('忽略大小写、全角半角和多余空白，位置换算回原文', () => {
  assert.deepEqual(found('用 ＶＡＥ 和 variational   AUTOENCODER'), [
    'ＶＡＥ→vae',
    'variational   AUTOENCODER→vae',
  ]);
  // 前面有占两个 UTF-16 单元的表情，位置仍然对得上。
  const text = '🙂VAE';
  const [match] = index.match(text);
  assert.equal(text.slice(match?.start, match?.end), 'VAE');
});

test('英文叫法要求前后是词的边界，中文没有这个限制', () => {
  assert.deepEqual(found('kiln 和 LNG 里没有 LN'), ['LN→ln']);
  assert.deepEqual(found('变分自编码器的'), ['变分自编码器→vae']);
  assert.deepEqual(found('VAE的结构'), ['VAE→vae']);
});

test('不忽略标点：C 和 C++ 是两个叫法', () => {
  assert.deepEqual(found('C++ 和 C 不一样'), ['C++→cpp', 'C→c']);
});

test('一个叫法对应多个节点时都列出来', () => {
  assert.deepEqual(found('注意力机制'), ['注意力→attention-ml/attention-psy']);
});

test('Markdown 里跳过代码；[[id|原文]] 直接用它指定的节点', () => {
  const markdown = ['VAE 用 `VAE()` 构造', '```', 'VAE', '```', '见 [[vae|变分自编码器]] 和 [[ln]]'].join(
    '\n',
  );
  const matches = annotateMarkdown(markdown, index).map((m) => [
    m.line,
    m.kind,
    m.text,
    m.ids.join('/'),
    markdown.slice(m.start, m.end),
  ]);
  assert.deepEqual(matches, [
    [1, 'term', 'VAE', 'vae', 'VAE'],
    [5, 'link', '变分自编码器', 'vae', '[[vae|变分自编码器]]'],
    [5, 'link', 'ln', 'ln', '[[ln]]'],
  ]);
});

test('termIndexOf 用标题和别名认词，不用 id，也不认选题', () => {
  const node = (id: string, title: string, type: NodeInfo['type'], aliases: string[] = []): NodeInfo => ({
    file: `${id}.md`,
    id,
    title,
    aliases,
    type,
    status: undefined,
    dependsOn: [],
    references: [],
    body: '',
  });
  const index = termIndexOf([
    node('variational', '变分自编码器', 'concept', ['VAE']),
    node('voice-clone', '声音克隆', 'topic'),
  ]);
  // id「variational」不是叫法，选题「声音克隆」也不认。
  assert.deepEqual(
    index.match('variational 和 VAE，还有声音克隆').map((m) => m.text),
    ['VAE'],
  );
});
