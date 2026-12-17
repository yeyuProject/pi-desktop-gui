import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graphOf, outlineFrom, outlineOf, type OutlineItem } from '../shared/lacuna/graph';
import type { NodeInfo } from '../electron/lacuna/read';

function node(id: string, dependsOn: string[] = [], type: NodeInfo['type'] = 'concept'): NodeInfo {
  return {
    file: `${id}.md`,
    id,
    title: id.toUpperCase(),
    aliases: [],
    type,
    status: undefined,
    dependsOn,
    references: [],
    body: '',
  };
}

/** 把大纲画成缩进的文字，方便断言。repeated 的项后面加 ↺。 */
function draw(items: OutlineItem[], depth = 0): string[] {
  return items.flatMap((item) => [
    '  '.repeat(depth) + item.title + (item.repeated ? ' ↺' : ''),
    ...draw(item.children, depth + 1),
  ]);
}

test('每个选题一棵树；同一棵树里第二次出现的词不再展开', () => {
  const nodes = [
    node('topic', ['decoder', 'vae'], 'topic'),
    node('decoder', ['vae']),
    node('vae', ['latent']),
    node('latent'),
  ];
  assert.deepEqual(draw(outlineOf(nodes).topics), [
    'TOPIC',
    '  DECODER',
    '    VAE',
    '      LATENT',
    '  VAE ↺',
  ]);
});

test('不同选题互不影响：同一个词可以在两个选题下各完整出现一次', () => {
  const nodes = [
    node('a', ['vae'], 'topic'),
    node('b', ['vae'], 'topic'),
    node('vae', ['latent']),
    node('latent'),
  ];
  assert.deepEqual(draw(outlineOf(nodes).topics), ['A', '  VAE', '    LATENT', 'B', '  VAE', '    LATENT']);
});

test('依赖成环时不会无限展开，指向不存在节点的依赖跳过', () => {
  const nodes = [node('topic', ['x', 'missing'], 'topic'), node('x', ['y']), node('y', ['x'])];
  assert.deepEqual(draw(outlineOf(nodes).topics), ['TOPIC', '  X', '    Y', '      X ↺']);
});

test('没挂在选题下的词按依赖组织成树，成环的也能列出来', () => {
  const nodes = [
    node('topic', ['vae'], 'topic'),
    node('vae'),
    node('ln', ['norm']),
    node('norm'),
    node('p', ['q']),
    node('q', ['p']),
  ];
  const { topics, loose } = outlineOf(nodes);
  assert.deepEqual(draw(topics), ['TOPIC', '  VAE']);
  assert.deepEqual(draw(loose), ['LN', '  NORM', 'P', '  Q', '    P ↺']);
});

test('outlineFrom 从任意节点展开；graphOf 只保留两端都存在的边', () => {
  const nodes = [node('topic', ['vae', 'missing'], 'topic'), node('vae', ['latent']), node('latent')];
  assert.deepEqual(draw([outlineFrom(nodes, 'vae')!]), ['VAE', '  LATENT']);
  assert.equal(outlineFrom(nodes, 'missing'), undefined);
  assert.deepEqual(graphOf(nodes).edges, [
    { from: 'topic', to: 'vae' },
    { from: 'vae', to: 'latent' },
  ]);
  assert.deepEqual(graphOf(nodes).nodes[0], { id: 'topic', title: 'TOPIC', type: 'topic' });
});

test('子选题只出现在上级选题的树里；互相包含成环的选题都列在最外层', () => {
  const nodes = [
    node('plan', [], 'topic'),
    node('fill', ['split', 'plan'], 'topic'),
    node('split'),
    node('lack', ['fill'], 'topic'),
    node('character', ['vae'], 'topic'),
    node('vae'),
  ];
  assert.deepEqual(draw(outlineOf(nodes).topics), [
    'LACK',
    '  FILL',
    '    SPLIT',
    '    PLAN',
    'CHARACTER',
    '  VAE',
  ]);

  const loop = [node('a', ['b'], 'topic'), node('b', ['a'], 'topic')];
  assert.deepEqual(draw(outlineOf(loop).topics), ['A', '  B', '    A ↺', 'B', '  A', '    B ↺']);
});
