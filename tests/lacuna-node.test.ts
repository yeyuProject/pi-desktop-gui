import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parse } from 'yaml';
import { assertValidId, normalizeTerm, parseReference, renderNode, slugify } from '../electron/lacuna/node';

test('slugify 由标题生成 id', () => {
  assert.equal(slugify('TCP 三次握手'), 'tcp-三次握手');
  assert.equal(slugify('  Hello, World!  '), 'hello-world');
  assert.equal(slugify('ＴＣＰ／ＩＰ'), 'tcp-ip'); // 全角统一成半角
  assert.equal(slugify('!!!'), '');
});

test('assertValidId 接受规范的 id，拒绝不规范的并给出建议', () => {
  assert.equal(assertValidId('tcp-三次握手'), 'tcp-三次握手');
  assert.throws(() => assertValidId('TCP'), /可以改成「tcp」/);
  assert.throws(() => assertValidId('a--b'), /可以改成「a-b」/);
  assert.throws(() => assertValidId(''), /不合法/);
  assert.throws(() => assertValidId('长'.repeat(100)), /太长/);
});

test('renderNode 生成可以解析回来的 frontmatter', () => {
  const meta = {
    id: 'a',
    title: 'A: 标题里带冒号',
    type: 'concept',
    status: 'unknown',
    created: '2026-11-07',
    depends_on: ['b'],
  } as const;
  const text = renderNode({ ...meta, depends_on: [...meta.depends_on] });
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(match?.[1], 'frontmatter 应该在文件开头');
  assert.deepEqual(parse(match[1]), meta);
  assert.match(text, /\n# A: 标题里带冒号\n$/);
});

test('renderNode 把 aliases 放在 title 后面，没有别名时省略', () => {
  const base = {
    id: 'ln',
    title: '层归一化',
    type: 'concept',
    status: 'unknown',
    created: '2026-11-08',
    depends_on: [],
  } as const;
  const text = renderNode({ ...base, depends_on: [], aliases: ['Layer Normalization', 'LN'] });
  assert.match(
    text,
    /^---\nid: ln\ntitle: 层归一化\naliases:\n {2}- Layer Normalization\n {2}- LN\ntype: concept\n/,
  );
  assert.doesNotMatch(renderNode({ ...base, depends_on: [], aliases: [] }), /aliases/);
});

test('normalizeTerm 忽略大小写、全角半角和多余空白，但保留标点', () => {
  assert.equal(normalizeTerm('  Layer   Normalization '), 'layer normalization');
  assert.equal(normalizeTerm('ＬＮ'), 'ln');
  assert.notEqual(normalizeTerm('C'), normalizeTerm('C++'));
  assert.notEqual(normalizeTerm('layer-norm'), normalizeTerm('layer norm'));
});

test('parseReference 在第一个 | 处拆开', () => {
  assert.deepEqual(parseReference('ln'), { id: 'ln', text: undefined });
  assert.deepEqual(parseReference('ln|层归一化'), { id: 'ln', text: '层归一化' });
  assert.deepEqual(parseReference('a|b|c'), { id: 'a', text: 'b|c' });
});

test('renderNode 把正文写在标题下面，空正文时只有标题', () => {
  const meta = {
    id: 'a',
    title: 'A',
    type: 'concept',
    status: 'unknown',
    created: '2026-11-08',
    depends_on: [],
  } as const;
  assert.match(renderNode({ ...meta, depends_on: [] }, '  出处：某论文。\n'), /\n# A\n\n出处：某论文。\n$/);
  assert.match(renderNode({ ...meta, depends_on: [] }, ' '), /\n# A\n$/);
});
