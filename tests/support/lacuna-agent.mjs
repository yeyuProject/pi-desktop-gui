import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { AgentService } from '../../electron/agent.ts';
import { Workspace } from '../../electron/workspace.ts';
import { prepareRealPiFixture } from './local-provider.ts';
import { createAskProvider } from './ask-provider.ts';

/**
 * 1. 在隔离目录启动 Pi，检查工具和技能已发现。
 * 2. 由本地模型发出工具调用，返回真实会话记录给界面检查。
 * 3. 关闭知溯后新建会话，检查工具和技能已移除。
 */
export async function runLacunaAgent(dir) {
  // 1. 只替换模型，实际加载打包后的扩展。
  const provider = await createAskProvider();
  const fixture = await prepareRealPiFixture(provider.baseUrl, dir);
  const service = new AgentService(fixture.store, new Workspace(fixture.dataDir));
  const id = fixture.sessionId;
  fixture.store.session(id).approvalMode = 'readonly';
  try {
    await service.connect(id);
    const resources = await service.admin(id, 'resources');
    assert.ok(resources.activeTools.includes('lacuna_route'));
    assert.ok(resources.activeTools.includes('lacuna_add'), JSON.stringify(service.runtime.diagnostic));
    for (const name of ['skill:learn', 'skill:explain'])
      assert.equal(service.runtime.commands.filter((c) => c.name === name).length, 1);
    // 2. 在只读会话里写知识库，不应触发文件审批。
    provider.respond({
      tool: 'lacuna_add',
      args: { id: 'topic', title: '如何优化 GPT-SoVITS 的效果？', type: 'topic', note: '选题。' },
    });
    const route = (action, args = {}) =>
      provider.respond({ tool: 'lacuna_route', args: { action, topic: 'topic', ...args } });
    route('show');
    route('start');
    route('split', {
      branches: [
        { title: '解码器', note: '把表示还原为声音' },
        { title: '训练数据', note: '如何准备样本' },
        { title: '部署', note: '模型上线' },
      ],
    });
    route('focus', { branch: 'b1' });
    provider.respond({
      tool: 'lacuna_add',
      args: {
        id: 'vae',
        title: '变分自编码器',
        aliases: ['VAE'],
        note: '把数据压成隐变量的分布，再从隐变量还原出数据。\n\n训练时用变分推断求近似。',
        'needed-by': ['topic'],
      },
    });
    route('summarize', { branch: 'b1', text: '解码器决定了重建效果。' });
    provider.respond('这里会用到 VAE。');
    await service.send(id, 'VAE 是什么意思？', [], 'steer');
    await expect.poll(() => service.hasPendingWork, { timeout: 30000 }).toBe(false);
    const messages = structuredClone(service.runtime.messages);
    const results = messages.filter((m) => m.role === 'toolResult');
    assert.equal(results.length, 7, JSON.stringify(messages));
    for (const result of results) assert.ok(!result.isError, JSON.stringify(result));
    // 3. 同项目切换也必须让新的工具开关生效。
    fixture.store.state.settings.lacunaEnabled = false;
    const next = fixture.store.createPlaceholder(fixture.projectId);
    await service.connect(next.id);
    assert.ok(!(await service.admin(next.id, 'resources')).activeTools.some((t) => t.startsWith('lacuna_')));
    assert.ok(!service.runtime.commands.some((c) => ['skill:learn', 'skill:explain'].includes(c.name)));
    return messages;
  } finally {
    await service.dispose();
    await provider.close();
  }
}
