import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { LacunaService } from '../electron/lacuna';
import { createLacunaHandlers } from '../electron/ipc/lacuna-handlers';
import { addTool, linkTool, removeTool, routeTool, showTool } from '../electron/lacuna/tools';
import { runRoute, routePath } from '../electron/lacuna/route';
import { storeRoot } from '../electron/lacuna/store';
import { validateAskAnswer } from '../shared/ask';

const topic = 'web';
const branches = [
  { title: '首屏加载', note: '首次看到内容' },
  { title: '部署', note: '服务上线' },
];
const start = () => runRoute({ topic, action: 'start' });
const split = (parent?: string) => runRoute({ topic, action: 'split', parent, branches });
const focus = (branch: string) => runRoute({ topic, action: 'focus', branch });
const show = () => runRoute({ topic, action: 'show' });
beforeEach(async () => {
  process.env.LACUNA_HOME = mkdtempSync(path.join(tmpdir(), 'route-'));
  await addTool.execute('', { title: '网页速度', id: topic, type: 'topic' });
});

test('读写路线、标记、分支和选题小结，跨会话保留树和当前位置', async () => {
  assert.equal((await routeTool.execute('', { topic, action: 'show' })).content[0].text, '还没有路线');
  await start();
  const old = await split();
  await focus('b1');
  await runRoute({ topic, action: 'mark', branches: ['b2'], state: 'known' });
  await runRoute({ topic, action: 'summarize', branch: 'b1', text: '第一版' });
  await runRoute({ topic, action: 'summarize', branch: 'b1', text: '第二版' });
  await runRoute({ topic, action: 'summarize', text: '先减少资源体积' });
  const result = await routeTool.execute('', { topic, action: 'show' });
  assert.match(result.content[0].text, /▶ .*b1.*首屏加载[\s\S]+第二版[\s\S]+— b2/);
  assert.equal(old.route?.current, undefined);
  assert.deepEqual((await start()).route, result.details.route);
  assert.match((await showTool.execute('', { id: topic })).details.body, /往上推：先减少资源体积$/);
  assert.doesNotMatch(JSON.stringify(result.details.route), /先减少资源体积|第一版/);
  await assert.rejects(focus('b30'), /已有的分支/);
  await assert.rejects(runRoute({ topic: 'no', action: 'start' }), /已有的选题/);
});

test('只有选题下的难词挂到当前分支，删子树上移词并清除位置，编号不复用', async () => {
  await addTool.execute('', { title: 'CDN', 'needed-by': [topic] });
  assert.equal((await show()).route, null);
  await start();
  await split();
  await linkTool.execute('', { id: topic, depends_on: ['cdn'] });
  assert.equal((await show()).route?.branches[0].terms, undefined);
  await split('b1');
  await focus('b4');
  assert.match((await linkTool.execute('', { id: topic, depends_on: ['cdn'] })).details.attachedTo!, /b4/);
  await addTool.execute('', { title: 'DNS', 'needed-by': [topic] });
  await addTool.execute('', { title: 'IP', 'needed-by': ['dns'] });
  await linkTool.execute('', { id: 'dns', depends_on: ['cdn'] });
  await addTool.execute('', { title: '子选题', type: 'topic', 'needed-by': [topic] });
  assert.deepEqual((await show()).route?.branches[0].children[1].terms, ['cdn', 'dns']);
  const removed = await runRoute({ topic, action: 'remove', branch: 'b4' });
  assert.equal(removed.route?.current, undefined);
  assert.deepEqual(removed.route?.branches[0].terms, ['cdn', 'dns']);
  assert.equal((await split()).route?.branches[2].id, 'b5');
  await removeTool.execute('', { ids: [topic] });
  assert.ok(existsSync(path.join(storeRoot(), 'trash/routes/web.yaml')));
  assert.equal(existsSync(routePath(storeRoot(), topic)), false);
  assert.equal((await showTool.execute('', { id: 'dns' })).details.title, 'DNS');
});

test('删除第一层分支保留选题依赖，同一个词能再挂到其他分支', async () => {
  await start();
  await split();
  await focus('b1');
  await addTool.execute('', { title: 'CDN', 'needed-by': [topic] });
  await runRoute({ topic, action: 'remove', branch: 'b1' });
  assert.deepEqual(
    (await showTool.execute('', { id: topic })).details.dependsOn.map((n) => n.id),
    ['cdn'],
  );
  await focus('b2');
  const link = await linkTool.execute('', { id: topic, depends_on: ['cdn'] });
  assert.deepEqual(link.details.added, []);
  assert.deepEqual((await show()).route?.branches[0].terms, ['cdn']);
});

test('路线损坏仍能记词和关联，返回文件路径且只有显式 reset 才移走原件', async () => {
  await start();
  await addTool.execute('', { title: 'DNS' });
  const file = routePath(storeRoot(), topic);
  for (const broken of ['[', 'version: 1\ntopic: web\nbranches: [42]']) {
    writeFileSync(file, broken);
    await assert.rejects(start(), (error) => String(error).includes(file));
    await assert.rejects(show(), (error) => String(error).includes(file));
    assert.equal(readFileSync(file, 'utf8'), broken);
  }
  const original = readFileSync(file, 'utf8');
  const added = await addTool.execute('', { title: 'CDN', 'needed-by': [topic] });
  const linked = await linkTool.execute('', { id: topic, depends_on: ['dns'] });
  assert.deepEqual(added.details.attachedTo, []);
  assert.equal(linked.details.attachedTo, undefined);
  for (const result of [added, linked])
    assert.ok(result.details.warnings.some((w) => w.includes(file) && w.includes('没有挂到分支')));
  assert.deepEqual(
    (await showTool.execute('', { id: topic })).details.dependsOn.map((n) => n.id),
    ['cdn', 'dns'],
  );
  assert.equal(readFileSync(file, 'utf8'), original);
  await runRoute({ topic, action: 'start', reset: true });
  assert.match(readFileSync(path.join(storeRoot(), 'trash/routes/web.yaml'), 'utf8'), /42/);
  assert.deepEqual((await show()).route?.branches, []);
});

test('手工写错的选题文件名不影响其他路线，错误编号不返回文件路径', async (t) => {
  await start();
  writeFileSync(
    path.join(storeRoot(), 'nodes/My Topic.md'),
    '---\nid: My Topic\ntype: topic\ntitle: 手工笔记\ncreated: 2026-12-17\ndepends_on: []\n---\n',
  );
  const lacuna = new LacunaService(() => {});
  t.after(() => lacuna.dispose());
  const { handlers } = createLacunaHandlers({
    lacuna,
    text(value): asserts value is string {
      assert.equal(typeof value, 'string');
    },
    revealRoute: () => assert.fail('不应打开文件夹'),
  });
  assert.equal(handlers.lacunaRoutes().length, 1);
  assert.equal(handlers.lacunaRoutes()[0].topic, topic);
  assert.equal(handlers.lacunaRoute(topic).route.topic, topic);
  const invalid = handlers.lacunaRoute('My Topic');
  assert.match(invalid.reason, /不合法/);
  assert.equal(invalid.file, undefined);
  assert.throws(() => handlers.lacunaRevealRoute('../web'), /不合法/);
  await assert.rejects(runRoute({ topic: '../web', action: 'start', reset: true }), /不合法/);
});

test('只改路线沿用节点和关系图，同时新增难词会刷新两者', { timeout: 10000 }, async (t) => {
  await start();
  await split();
  const events = new EventEmitter();
  const lacuna = new LacunaService((event) => events.emit(event.scope));
  t.after(() => lacuna.dispose());
  const nodes = lacuna.nodes;
  const before = lacuna.graph();
  assert.ok('graph' in before);
  const changed = once(events, 'routes');
  await focus('b1');
  await changed;
  const after = lacuna.graph();
  assert.ok('graph' in after);
  assert.equal(after.graph, before.graph);
  assert.equal(lacuna.nodes, nodes);
  const added = once(events, 'nodes');
  await addTool.execute('', { title: 'CDN', 'needed-by': [topic] });
  await added;
  assert.notEqual(lacuna.nodes, nodes);
  assert.equal(lacuna.node('cdn')?.title, 'CDN');
  assert.deepEqual((await show()).route?.branches[0].terms, ['cdn']);
  const graph = lacuna.graph();
  assert.ok('graph' in graph && graph.graph.nodes.some((n) => n.id === 'cdn'));
});

test('数量、层数和字数限制不产生半条路线', async () => {
  await start();
  for (const count of [1, 7])
    await assert.rejects(
      runRoute({ topic, action: 'split', branches: Array(count).fill(branches[0]) }),
      /2–6/,
    );
  for (const [field, max] of [
    ['title', 80],
    ['note', 200],
  ] as const)
    await assert.rejects(
      runRoute({
        topic,
        action: 'split',
        branches: [{ ...branches[0], [field]: '字'.repeat(max + 1) }, branches[1]],
      }),
      new RegExp(String(max)),
    );
  await assert.rejects(runRoute({ topic, action: 'summarize', text: '字'.repeat(2001) }), /2000/);
  await split();
  for (const id of ['b1', 'b3', 'b5', 'b7', 'b9']) await split(id);
  await assert.rejects(split('b11'), /6 层/);
  for (let i = 0; i < 18; i++)
    await runRoute({ topic, action: 'split', branches: [...branches, ...branches, ...branches] });
  await assert.rejects(split(), /120/);
});

test('删除当前分支的上级时，整棵子树的词移到保留的父分支', async () => {
  await start();
  await split();
  await split('b1');
  await split('b3');
  await focus('b5');
  await addTool.execute('', { title: 'DNS', 'needed-by': [topic] });
  const { route } = await runRoute({ topic, action: 'remove', branch: 'b3' });
  assert.equal(route?.current, undefined);
  assert.deepEqual(route?.branches[0].terms, ['dns']);
  assert.deepEqual(
    route?.branches[0].children.map((b) => b.id),
    ['b4'],
  );
});

test('两个 Pi 进程同时写入，20 次拆分和 20 次标记全部保留', async () => {
  await start();
  for (let i = 0; i < 10; i++) await split();
  await Promise.all(
    ['split', 'mark'].map((action) =>
      promisify(execFile)(
        process.execPath,
        [
          '--import',
          'tsx',
          '--input-type=module',
          '-e',
          "import {runRoute} from './electron/lacuna/route.ts';for(let i=1;i<=20;i++)await runRoute({topic:'web'," +
            (action === 'split'
              ? "action:'split',branches:" + JSON.stringify(branches)
              : "action:'mark',state:'known',branches:['b'+i]") +
            '});',
        ],
        { windowsHide: true },
      ),
    ),
  );
  const route = (await show()).route!;
  assert.equal(route.branches.length, 60);
  assert.equal(route.branches.filter((b) => b.state === 'known').length, 20);
});

test('已了解可以留空，普通多选仍需回答', () => {
  const question = {
    id: 'known',
    header: '了解',
    question: '哪些已了解',
    multiSelect: true,
    options: branches.map((b) => ({ label: b.title })),
  };
  const answer = { status: 'answered', answers: { known: { selected: [] } } };
  assert.throws(() => validateAskAnswer({ questions: [question] }, answer));
  validateAskAnswer({ questions: [{ ...question, allowEmpty: true }] }, answer);
});
