import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { legacyLacunaPackage } from '../electron/environment';
import { LacunaService } from '../electron/lacuna';
import {
  addTool,
  findTool,
  showTool,
  linkTool,
  removeTool,
  listTool,
  configTool,
} from '../electron/lacuna/tools';
import { checkStore } from '../electron/lacuna/check';

const root = path.join(mkdtempSync(path.join(tmpdir(), 'pi-knowledge-')), 'home');
process.env.LACUNA_HOME = root;
const file = (id: string) => path.join(root, 'nodes', id + '.md');
const topic = { title: '网页速度', id: 'web', type: 'topic' as const };
const cdn = {
  title: '内容分发网络',
  aliases: ['CDN', 'ＣＤＮ'],
  note: '缓存资源。\n\n帮助加速网页。',
  'needed-by': ['web'],
};

test('知识库按需创建，新增词触发重读，别名能查到，选题和代码不标词', async (t) => {
  const changed = new AbortController();
  const service = new LacunaService(() => changed.abort());
  t.after(() => service.dispose());
  assert.deepEqual(service.graph(), { graph: { nodes: [], edges: [], outline: { topics: [], loose: [] } } });
  assert.equal(existsSync(root), false);
  await addTool.execute('', topic);
  const result = await addTool.execute('', cdn);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('未收到知识库通知')), 4000);
    changed.signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  const id = result.details.id;
  assert.equal((await findTool.execute('', { term: 'cdn' })).details[0].id, id);
  assert.deepEqual(
    (await listTool.execute('', { type: 'topic' })).details.map((n) => n.id),
    ['web'],
  );
  assert.equal((await showTool.execute('', { id: 'CDN' })).details.dependedBy[0].id, 'web');
  const annotation = service.annotate(['网页速度 CDN `CDN` [[missing]]'])[0];
  assert.deepEqual(
    annotation.matches.map((m) => m.text),
    ['CDN'],
  );
  assert.equal(annotation.terms[id].summary, '缓存资源。');
  assert.equal(service.node(id)?.body, cdn.note);
  assert.equal(checkStore(root).problems.length, 0);
  assert.equal((await configTool.execute('', {})).details.config.dive.mode, 'ask');
  writeFileSync(path.join(root, 'config.yaml'), 'dive: { mode: outline }');
  assert.equal((await configTool.execute('', {})).details.config.dive.mode, 'outline');
});

test('写之前查重、检查引用和上一层，错误不落盘，重名只提醒', async () => {
  const initial = readFileSync(file('web'), 'utf8');
  await assert.rejects(addTool.execute('', topic), /已经存在/);
  await assert.rejects(addTool.execute('', { title: 'X', 'needed-by': ['no'] }), /不存在/);
  await assert.rejects(addTool.execute('', { title: 'X', note: '[[CDN]]' }), /应该写节点 id/);
  await assert.rejects(addTool.execute('', { title: 'X', id: '../bad' }), /不合法/);
  assert.equal(existsSync(file('x')), false);
  assert.equal(readFileSync(file('web'), 'utf8'), initial);
  const { details } = await addTool.execute('', { title: 'X', aliases: ['CDN'] });
  assert.match(details.warnings.join(''), /叫法/);
});

test('关联、去重、删除保留注释和用户正文，文件移到 trash', async () => {
  const original = readFileSync(file('web'), 'utf8');
  writeFileSync(file('web'), original.replace('title:', '# 我的备注\ntitle:'));
  appendFileSync(file('web'), '[[x]]\n');
  const args = { id: 'web', depends_on: ['x'] };
  assert.deepEqual((await linkTool.execute('', args)).details.added, ['x']);
  assert.deepEqual((await linkTool.execute('', args)).details.added, []);
  assert.match((await removeTool.execute('', { ids: ['x'] })).details.warnings.join(''), /仍引用/);
  assert.ok(existsSync(path.join(root, 'trash/x.md')));
  assert.match(readFileSync(file('web'), 'utf8'), /# 我的备注[\s\S]+\[\[x\]\]/);
  assert.equal((await showTool.execute('', { id: 'web' })).details.dependsOn.length, 1);
});

test('旧插件按包名识别，保留 Pi 设置里的相对路径和绝对路径', async () => {
  const base = mkdtempSync(path.join(tmpdir(), 'pi-packages-'));
  const agentDir = path.join(base, 'agent');
  const source = '../lacuna-main/adapters/pi';
  const local = path.resolve(agentDir, source);
  mkdirSync(local, { recursive: true });
  writeFileSync(path.join(local, 'package.json'), JSON.stringify({ name: 'lacuna-pi' }));
  assert.equal(await legacyLacunaPackage(['npm:other', { source }], agentDir), source);
  assert.equal(await legacyLacunaPackage([local], agentDir), local);
  assert.equal(await legacyLacunaPackage(['../other/adapters/pi'], agentDir), undefined);
  const original = '../lacuna/adapters/pi';
  assert.equal(await legacyLacunaPackage([original], agentDir), original);
  const other = path.resolve(agentDir, original);
  mkdirSync(other, { recursive: true });
  writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'other' }));
  assert.equal(await legacyLacunaPackage([original], agentDir), undefined);
});
