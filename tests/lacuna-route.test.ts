import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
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

test('损坏的文件报路径，不写节点或路线，只有显式 reset 才移走原件', async () => {
  await start();
  const file = routePath(storeRoot(), topic);
  for (const broken of ['[', 'version: 1\ntopic: web\nbranches: [42]']) {
    writeFileSync(file, broken);
    await assert.rejects(start(), (error) => String(error).includes(file));
    await assert.rejects(addTool.execute('', { title: 'x', 'needed-by': [topic] }), /web\.yaml/);
    assert.equal(existsSync(path.join(storeRoot(), 'nodes/x.md')), false);
    assert.equal(readFileSync(file, 'utf8'), broken);
  }
  await runRoute({ topic, action: 'start', reset: true });
  assert.match(readFileSync(path.join(storeRoot(), 'trash/routes/web.yaml'), 'utf8'), /42/);
  assert.deepEqual((await show()).route?.branches, []);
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
