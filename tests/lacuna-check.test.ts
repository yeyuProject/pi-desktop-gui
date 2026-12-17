import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkFiles, checkStore } from '../electron/lacuna/check';
import { renderNode, type NodeMeta } from '../electron/lacuna/node';

/** 在临时目录里建一个知识库，files 是 nodes/ 下的文件名和内容。 */
function store(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'lacuna-check-'));
  mkdirSync(path.join(root, 'nodes'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, 'nodes', name), text);
  return root;
}

/** 生成一个合法的节点文件，可以覆盖部分字段，并在末尾追加正文。 */
function node(id: string, meta: Partial<NodeMeta> = {}, body = ''): string {
  return (
    renderNode({
      id,
      title: id,
      type: 'concept',
      status: 'unknown',
      created: '2026-11-07',
      depends_on: [],
      ...meta,
    }) + body
  );
}

/** 一个合法节点的 frontmatter，正好 8 行，所以正文从第 9 行开始。断言行号的测试用它。 */
function head(id: string, dependsOn = '[]'): string {
  const lines = [
    '---',
    `id: ${id}`,
    `title: ${id}`,
    'type: concept',
    'status: unknown',
    'created: 2026-11-07',
  ];
  return [...lines, `depends_on: ${dependsOn}`, '---', ''].join('\n');
}

/** 把问题列表转成 “文件名 级别 消息” 的字符串，方便断言。 */
function problems(files: Record<string, string>): string[] {
  return checkStore(store(files)).problems.map(
    (p) => `${path.basename(p.file)} ${p.severity === 'error' ? '错误' : '提醒'} ${p.message}`,
  );
}

test('合法的节点没有问题', () => {
  const root = store({ 'a.md': node('a', { depends_on: ['b'] }, '\n见 [[b]]。\n'), 'b.md': node('b') });
  assert.deepEqual(checkStore(root), { fileCount: 2, problems: [] });
});

test('知识库不存在时返回空结果', () => {
  assert.deepEqual(checkStore(path.join(tmpdir(), 'lacuna-check-不存在')), { fileCount: 0, problems: [] });
});

test('frontmatter 不完整或写错时报错', () => {
  const cases: Array<[string, string, RegExp]> = [
    ['没有 frontmatter', '# 标题\n', /缺少 frontmatter/],
    ['YAML 语法错误，行号对应整个文件', '---\nid: x\nid: y\n---\n', /frontmatter 第 3 行不是合法的 YAML/],
    ['frontmatter 是列表', '---\n- x\n---\n', /应该是“字段: 值”的形式/],
    ['frontmatter 是空的', '---\n---\n', /应该是“字段: 值”的形式/],
    ['缺少字段', '---\nid: x\n---\n', /缺少字段 title/],
    ['纯数字 id 没加引号', node('x').replace('id: x', 'id: 007'), /id 应该是字符串；纯数字/],
    ['id 和文件名不一致', node('y'), /id「y」和文件名「x\.md」不一致/],
    ['id 不合法', node('x').replace('id: x', 'id: X'), /可以改成「x」/],
    ['标题为空', node('x', { title: ' ' }), /title 不能为空/],
    ['type 不对', node('x').replace('type: concept', 'type: note'), /type 只能是 concept、adr/],
    ['status 不对', node('x').replace('status: unknown', 'status: done'), /status 只能是/],
    ['日期不存在', node('x', { created: '2026-02-30' }), /created 应该是 YYYY-MM-DD/],
    ['日期格式不对', node('x', { created: '2026/11/07' }), /created 应该是 YYYY-MM-DD/],
    ['depends_on 不是列表', node('x').replace('depends_on: []', 'depends_on: y'), /depends_on 应该是列表/],
    ['depends_on 为空值', node('x').replace('depends_on: []', 'depends_on:'), /depends_on 应该是列表/],
    [
      'depends_on 里有数字',
      node('x').replace('depends_on: []', 'depends_on: [1]'),
      /每一项都应该是 id 字符串/,
    ],
    ['depends_on 里的 id 不合法', node('x', { depends_on: ['Y'] }), /depends_on 里的 id「Y」不合法/],
    ['依赖自己', node('x', { depends_on: ['x'] }), /不能依赖自己/],
  ];
  for (const [name, text, message] of cases) {
    const found = problems({ 'x.md': text });
    assert.ok(
      found.some((p) => p.includes('错误') && message.test(p)),
      `${name}：${found.join('；')}`,
    );
  }
});

test('文件名不合法时只报一次', () => {
  assert.deepEqual(problems({ 'Foo.md': node('Foo') }), [
    'Foo.md 错误 文件名就是 id，id「Foo」不合法：只能包含文字和数字（英文字母要小写），用单个连字符分隔，可以改成「foo」',
  ]);
});

test('不认识的字段不报错', () => {
  assert.deepEqual(problems({ 'x.md': node('x').replace('---\n\n', 'tags: [网络]\n---\n\n') }), []);
});

test('依赖和引用的节点不存在、依赖重复时只提醒', () => {
  const body = '[[b]] 和 [[c]]，再提一次 [[c]] [[c]]。\n\n[[c]]\n';
  assert.deepEqual(problems({ 'a.md': head('a', '[b, b]') + body }), [
    'a.md 提醒 depends_on 里的「b」重复了',
    'a.md 提醒 依赖的节点「b」还不存在',
    'a.md 提醒 第 9 行引用的节点「b」还不存在',
    'a.md 提醒 第 9、11 行引用的节点「c」还不存在',
  ]);
});

test('frontmatter 有错的节点仍然算作存在', () => {
  assert.deepEqual(
    problems({ 'a.md': node('a', { depends_on: ['b'] }, '[[b]]\n'), 'b.md': '没有 frontmatter\n' }).filter(
      (p) => p.startsWith('a.md'),
    ),
    [],
  );
});

test('[[...]] 里写的不是 id 时报错，并给出建议写法', () => {
  const body = '[[TCP 三次握手]] [[IP 协议]] [[b|别名]] [[b#小节]] [[]]\n';
  const found = problems({ 'a.md': head('a') + body, 'b.md': node('b', { title: 'TCP 三次握手' }) });
  assert.deepEqual(found, [
    'a.md 错误 第 9 行：[[TCP 三次握手]] 里应该写节点 id。「TCP 三次握手」是节点 b 的叫法，可以改成 [[b|TCP 三次握手]]',
    'a.md 错误 第 9 行：[[IP 协议]] 里应该写节点 id，可以改成 [[ip-协议|IP 协议]]',
    'a.md 错误 第 9 行：[[b#小节]] 目前不支持：不能用 [[id#标题]] 链到节点里的某一节',
    'a.md 错误 第 9 行：[[]] 里应该写节点 id',
  ]);
});

test('[[id|原文]]：| 前面是 id，后面是正文里显示的文字', () => {
  const body = ['[[b|别名]] [[b|C#]] [[c|还没建]]', '[[b|]] [[B|别名]] [[LN|层归一化]]', ''].join('\n');
  const found = problems({ 'a.md': head('a') + body, 'b.md': node('b', { aliases: ['LN'] }) });
  assert.deepEqual(found, [
    'a.md 错误 第 10 行：[[b|]] 的 | 后面要写正文里显示的文字，不想写就去掉 |',
    'a.md 错误 第 10 行：[[B|别名]] 的 | 前面应该写节点 id。「B」是节点 b 的叫法，可以改成 [[b|别名]]',
    'a.md 错误 第 10 行：[[LN|层归一化]] 的 | 前面应该写节点 id。「LN」是节点 b 的叫法，可以改成 [[b|层归一化]]',
    'a.md 提醒 第 9 行引用的节点「c」还不存在',
  ]);
});

test('aliases 是可选的字符串列表', () => {
  const withAliases = (aliases: string) => ({
    'x.md': node('x').replace('---\n\n', `aliases: ${aliases}\n---\n\n`),
  });
  assert.deepEqual(problems(withAliases('[Layer Normalization, LN]')), []);
  assert.deepEqual(problems(withAliases('')), []); // Obsidian 清空属性后留下的空值
  assert.deepEqual(problems(withAliases('LN')), [
    'x.md 错误 aliases 应该是列表，例如 aliases: [Layer Normalization, LN]',
  ]);
  assert.deepEqual(problems(withAliases('[2017, " "]')), [
    'x.md 错误 aliases 里的每一项都应该是不为空的字符串，「2017」不是；纯数字要加引号',
    'x.md 错误 aliases 里的每一项都应该是不为空的字符串，「 」不是；纯数字要加引号',
  ]);
  assert.deepEqual(problems(withAliases('[LN, ln]')), ['x.md 提醒 aliases 里的「ln」重复了']);
});

test('一个叫法对应多个节点时提醒', () => {
  const found = problems({
    'layernorm.md': node('layernorm', { title: '层归一化', aliases: ['LN'] }),
    'ln.md': node('ln', { title: '自然对数' }),
    'c.md': node('c', { title: 'C' }),
    'cpp.md': node('cpp', { title: 'C++' }),
  });
  // 叫法比较时不去掉标点，所以 C 和 C++ 不算重名。
  assert.deepEqual(found, [
    'layernorm.md 提醒 叫法「LN」也是 ln 的叫法，确认它们是不是同一个概念',
    'ln.md 提醒 叫法「ln」也是 layernorm 的叫法，确认它们是不是同一个概念',
  ]);
});

test('checkFiles 检查笔记文件里的引用，不要求 frontmatter', () => {
  const root = store({ 'b.md': node('b', { aliases: ['Bee'] }) });
  const note = path.join(root, '笔记.md');
  writeFileSync(note, '# 读论文\n\n先懂 [[b|B]]，再看 [[Bee]] 和 [[c]]。\n');
  const report = checkFiles(root, [note, path.join(root, '不存在.md')]);
  assert.equal(report.fileCount, 2);
  assert.deepEqual(
    report.problems.map((p) => `${path.basename(p.file)} ${p.severity} ${p.message.replace(/：.*$/, '')}`),
    [
      '笔记.md error 第 3 行',
      '笔记.md warning 第 3 行引用的节点「c」还不存在',
      '不存在.md error 读不了这个文件，请检查文件是否存在和读取权限。',
    ],
  );
  assert.match(report.problems[0]?.message ?? '', /可以改成 \[\[b\|Bee\]\]/);
});

test('代码里的 [[ ]] 不算引用', () => {
  const body = [
    '`[[ -f x ]]` 和 ``a ` [[y]]``', // 第 9 行：行内代码
    '```bash',
    'if [[ -f x ]]; then :; fi',
    '```',
    '~~~~', // 第 13 行：用 ~ 开始的围栏，里面的 ``` 不会结束它
    '```',
    '[[z]]',
    '~~~~',
    '[[w]]', // 第 17 行：围栏已经结束，这个是真引用
    '',
  ].join('\n');
  assert.deepEqual(problems({ 'a.md': head('a') + body }), ['a.md 提醒 第 17 行引用的节点「w」还不存在']);
});

test('能读 BOM 开头、CRLF 换行的文件', () => {
  const text = `\uFEFF${head('a')}\n[[b]]\n`.replaceAll('\n', '\r\n');
  assert.deepEqual(problems({ 'a.md': text }), ['a.md 提醒 第 10 行引用的节点「b」还不存在']);
});

test('跳过隐藏文件、目录和不是 .md 的文件，读不了的文件报错', () => {
  const root = store({ 'a.md': node('a'), '.a.md.swp': 'x', 'notes.txt': 'x' });
  mkdirSync(path.join(root, 'nodes', '.obsidian'));
  mkdirSync(path.join(root, 'nodes', 'dir.md'));
  symlinkSync(
    path.join(root, '不存在'),
    path.join(root, 'nodes', 'broken.md'),
    process.platform === 'win32' ? 'junction' : 'file',
  );
  const report = checkStore(root);
  assert.equal(report.fileCount, 2);
  assert.deepEqual(
    report.problems.map((p) => [path.basename(p.file), p.severity]),
    [['broken.md', 'error']],
  );
  assert.match(report.problems[0]?.message ?? '', /读不了这个文件/);
});
