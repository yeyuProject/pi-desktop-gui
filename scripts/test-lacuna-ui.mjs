// 知溯术语解释：真实 Electron 渲染进程，临时知识库和真实 Pi 工具。
// 检查：助手回复里问过的词带下划线（代码和链接里的不标）、悬停显示简短解释、点击打开解释卡片、
// 卡片里的词能接着点开并显示路径、在卡片和对话里选中文字问“这是什么意思”会把问题填进输入框、
// 顶栏打开知识图（默认关系图，可切到大纲）并从中打开卡片、切换会话时知识图不关、
// 窗口窄时知识图盖在对话上面、关掉设置后不再标。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'playwright/test';
import { launchApp, closeApp } from '../tests/support/desktop-app.mjs';
import { workbenchFixture } from '../tests/support/workbench-fixture.mjs';
import { startReadmeServer } from './readme-server.mjs';

import { runLacunaAgent } from '../tests/support/lacuna-agent.mjs';
import { LacunaService } from '../electron/lacuna.ts';
import { createLacunaHandlers } from '../electron/ipc/lacuna-handlers.ts';
import { readRoute, runRoute } from '../electron/lacuna/route.ts';
import { addTool } from '../electron/lacuna/tools.ts';

const output = path.resolve('test-results');
const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-lacuna-ui-'));
const entry = path.join(dir, 'main.cjs');
await fs.mkdir(output, { recursive: true });
await fs.writeFile(
  entry,
  `const { app, BrowserWindow } = require('electron');
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1440, height: 1000, x: -3000, y: -2000,
    useContentSize: true, frame: false, show: false, webPreferences: { contextIsolation: true } });
  win.loadURL('about:blank'); win.showInactive();
});`,
);
const server = await startReadmeServer();
let app, page;
const errors = [];
const messages = [
  { role: 'user', content: '如何优化 GPT-SoVITS 的效果？' },
  {
    role: 'assistant',
    content:
      'SoVITS 解码器的核心是一个 VAE，它的隐变量带着音色信息。\n\n' +
      '代码里写成 `VAE()`，链接 [VAE](https://example.com) 里的不标。\n\n' +
      '**变分自编码器**也就是 VAE。\n\n' +
      '实验记录在[这份报告](file:///tmp/lacuna-report.md)里。',
  },
].map((message, index) => ({ ...message, timestamp: 1800000000000 + index }));
process.env.PI_OFFLINE = '1';
process.env.LACUNA_HOME = path.join(dir, 'knowledge');
process.env.PI_DESKTOP_DATA_DIR = path.join(dir, 'app-data');
const lacuna = new LacunaService((event) => page.evaluate((event) => window.notifyLacuna?.(event), event));
const { handlers } = createLacunaHandlers({ lacuna, text: (value) => value, revealRoute: () => {} });

const install = ({ messages, history }) => {
  const original = window.desktop.invoke;
  const query = new URLSearchParams(location.search);
  const streaming = query.has('stream');
  if (query.has('agent')) messages = history;
  const listeners = new Set();
  window.desktop.onEvent = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  window.notifyLacuna = (event) => listeners.forEach((listener) => listener(event));
  if (streaming) {
    messages.at(-1).content = '**前一段**\n\n接下来解释 VAE。';
    window.finishLacunaReply = () => {
      for (const listener of listeners) {
        listener({
          type: 'runtimePatch',
          patch: {
            sessionId: 's1',
            status: 'completed',
            messagesFrom: messages.length,
            messages: [],
            messageCount: messages.length,
            toolsFrom: 0,
            tools: [],
            toolCount: 0,
          },
        });
      }
    };
  }
  window.lacunaRequests = 0;
  window.desktop.invoke = async (method, ...args) => {
    if (method === 'readHistory') return args[0] === 'new-route' ? [] : messages;
    if (method === 'newSession') {
      window.createdProject = args[0];
      window.lacunaSelected = 'new-route';
      return { id: 'new-route' };
    }
    if (method === 'saveDraft' && args[0] === 'new-route') {
      window.routeDraft = args[1];
      return;
    }
    // 记下选中的会话，工作台确认选择时（navigationState）才会真的切过去。
    if (method === 'selectSession') {
      window.lacunaSelected = args[0];
      return messages;
    }
    if (method === 'navigationState') {
      const value = await original(method, ...args);
      if (window.lacunaSelected) value.state.selectedSessionId = window.lacunaSelected;
      if (window.lacunaSelected === 'new-route')
        value.state.sessions.push({
          ...value.state.sessions[0],
          id: 'new-route',
          title: '新会话',
          draft: window.routeDraft,
        });
      return value;
    }
    if (method === 'lacunaAnnotate') window.lacunaRequests++;
    if (method.startsWith('lacuna')) return window.knowledge(method, ...args);
    // 点会话时侧边栏会检查能否拖动；空字符串表示可以。
    if (method === 'sessionMoveStatus') return { reason: '' };
    if (method === 'send') window.lacunaSent = [...(window.lacunaSent ?? []), args[1]];
    if (method === 'bootstrap') {
      const value = await original(method, ...args);
      value.runtime.tools = [];
      value.runtime.messages = messages;
      if (streaming) value.runtime.status = 'running';
      value.state.settings.uiStyle = query.get('style');
      value.state.settings.theme = query.get('theme');
      value.state.settings.lacunaEnabled = query.get('terms') !== 'off';
      value.state.settings.lacunaTerms = !query.has('no-mark');
      return value;
    }
    return original(method, ...args);
  };
};

/** 选中 element 里的一段文字，并像松开鼠标一样触发 pointerup。 */
async function select(locator, text) {
  await locator.evaluate((element, text) => {
    // 脚本直接设选区时也要像鼠标选字那样离开输入框。
    document.activeElement.blur();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const start = node.data.indexOf(text);
      if (start === -1) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + text.length);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      node.parentElement.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      return;
    }
    throw new Error('没有找到要选中的文字：' + text);
  }, text);
}

try {
  const history = await runLacunaAgent(dir);
  await addTool.execute('', {
    id: 'latent',
    title: '隐变量',
    aliases: ['latent variable'],
    note: '没有直接观测到、由模型自己学出来的变量。',
    'needed-by': ['vae'],
  });
  await addTool.execute('', {
    id: 'zero',
    title: '零样本',
    aliases: ['zero-shot'],
    note: '不针对目标专门训练，只凭一段参考样例就完成任务。',
    depends_on: ['latent'],
    'needed-by': ['topic'],
  });
  ({ app, page } = await launchApp({ dataDir: process.env.PI_DESKTOP_DATA_DIR, args: [entry], errors }));
  await page.exposeFunction('knowledge', (method, ...args) => handlers[method](...args));
  await page.addInitScript({
    content: `(${workbenchFixture.toString()})({}); (${install.toString()})(${JSON.stringify({ messages, history })});`,
  });
  await page.goto(server.url + '?style=classic&theme=light&agent');
  await expect(page.locator('.message.assistant .lacuna-term')).toHaveText(['VAE']);
  await page.getByRole('button', { name: '知识图', exact: true }).click();
  await expect(page.locator('.lacuna-graph-node', { hasText: '变分自编码器' })).toBeVisible();
  const file = path.join(process.env.LACUNA_HOME, 'routes/topic.yaml');
  const snapshot = () => readRoute(file, 'topic');
  assert.deepEqual(snapshot().branches[0].terms, ['vae', 'zero']);
  const cards = page.locator('.lacuna-route-card');
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(1)).toContainText('路线：拆出 3 个分支');
  await cards.last().getByText('查看路线').click();
  const route = page.locator('.lacuna-route');
  const menu = (title) => route.getByRole('button', { name: title + '的分支菜单' });
  await expect(route.locator('.route-state')).toHaveText(['▶', '○', '○']);
  await expect(route).toContainText('解码器决定了重建效果。');
  const draft = page.getByLabel('任务输入');
  const start = route.getByRole('button', { name: '开始一个选题' });
  await start.click();
  await expect(draft).toHaveValue('/skill:learn ');
  await draft.fill('abc');
  await start.click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue('/skill:learn abc');
  await expect.poll(() => draft.evaluate((input) => input.selectionStart)).toBe('/skill:learn '.length);
  await start.click();
  await expect(draft).toHaveValue('/skill:learn abc');
  await draft.fill('');
  await page.screenshot({ path: path.join(output, 'lacuna-route.png') });
  await route.getByText('变分自编码器', { exact: true }).click();
  await expect(page.locator('.lacuna-panel h3')).toHaveText('变分自编码器');
  await page.locator('.lacuna-panel nav button').first().click();
  await menu('训练数据').click();
  await route.getByText('标为已了解').click();
  await expect(route.locator('.route-state')).toHaveText(['▶', '—', '○']);
  assert.equal(snapshot().branches[1].state, 'known');
  const annotationCount = await page.evaluate(() => window.lacunaRequests);
  await runRoute({ topic: 'topic', action: 'mark', state: 'explained', branches: ['b3'] });
  await expect(route.locator('.route-state')).toHaveText(['▶', '—', '✓']);
  await menu('解码器').click();
  await route.getByText('从这里接着学').click();
  await expect(page.getByLabel('任务输入')).toHaveValue(/路线 topic\/b1/);
  await expect(page.getByLabel('任务输入')).toBeFocused();
  assert.equal(await page.evaluate(() => window.createdProject), undefined);
  await menu('解码器').click();
  await route.getByText('删除分支').click();
  await expect(page.getByRole('dialog', { name: '删除分支' })).toContainText('词仍挂在选题下');
  await page.getByText('取消', { exact: true }).last().click();
  assert.equal(snapshot().branches.length, 3);
  await menu('部署').click();
  await route.getByText('删除分支').click();
  await page.getByText('确认删除', { exact: true }).click();
  await expect(route.locator('.route-state')).toHaveCount(2);
  assert.equal(snapshot().branches.length, 2);
  await expect(cards.nth(1)).toContainText('拆出 3 个分支');
  assert.equal(await page.evaluate(() => window.lacunaRequests), annotationCount, '路线变更不应触发重新认词');
  const saved = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, '[');
  await expect(route).toContainText(file);
  await expect(route.getByText('在文件夹中显示')).toBeVisible();
  assert.equal(await fs.readFile(file, 'utf8'), '[');
  await fs.writeFile(file, saved);
  await expect(menu('解码器')).toBeVisible();
  await page.goto(server.url + '?style=classic&theme=light&no-mark');
  await expect(page.locator('.message.assistant .lacuna-term')).toHaveCount(0);
  await page.getByRole('button', { name: '知识图', exact: true }).click();
  await page.getByRole('tab', { name: '路线' }).click();
  await menu('解码器').click();
  await route.getByText('从这里接着学').click();
  await expect(page.getByLabel('任务输入')).toHaveValue(/路线 topic\/b1/);
  await expect(page.getByLabel('任务输入')).toBeFocused();
  assert.equal(await page.evaluate(() => window.createdProject), 'p1');
  for (const [style, theme] of [
    ['classic', 'light'],
    ['classic', 'dark'],
    ['codex', 'light'],
    ['claude', 'dark'],
  ]) {
    await page.goto(`${server.url}?style=${style}&theme=${theme}`);
    const reply = page.locator('.message.assistant').last();
    const terms = reply.locator('.lacuna-term');
    // VAE、隐变量、变分自编码器、VAE；代码和链接里的两个 VAE 不标。
    await expect(terms).toHaveText(['VAE', '隐变量', '变分自编码器', 'VAE']);
    await expect(reply.locator('code .lacuna-term, .inline-link .lacuna-term')).toHaveCount(0);
    // 开了认词的回复照样允许本地文件链接（v0.14.75 的 urlTransform），链接地址不能被清掉。
    await expect(reply.getByRole('button', { name: '这份报告' })).toHaveAttribute(
      'title',
      'file:///tmp/lacuna-report.md',
    );

    await terms.first().hover();
    const preview = page.locator('.lacuna-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('变分自编码器');
    await expect(preview).toContainText('把数据压成隐变量的分布');
    await page.screenshot({ path: path.join(output, `lacuna-hover-${style}-${theme}.png`) });

    await terms.first().click();
    const panel = page.locator('.lacuna-panel');
    await expect(panel.locator('h3')).toHaveText('变分自编码器');
    await expect(panel.getByText('也叫：VAE')).toBeVisible();
    await expect(panel.locator('.lacuna-refs button')).toHaveText(['隐变量', '如何优化 GPT-SoVITS 的效果？']);

    // 卡片里的词也能点开，路径变成两层；点路径回到上一层。
    await panel.locator('.lacuna-body .lacuna-term', { hasText: '隐变量' }).first().click();
    await expect(panel.locator('h3')).toHaveText('隐变量');
    await expect(panel.locator('nav button')).toHaveText(['知识图', '变分自编码器']);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: path.join(output, `lacuna-panel-${style}-${theme}.png`) });
    await panel.locator('nav button', { hasText: '变分自编码器' }).click();
    await expect(panel.locator('h3')).toHaveText('变分自编码器');

    // 在卡片里选中文字问“这是什么意思”：问题带上是在哪个词的解释里问的。
    const composer = page.getByLabel('任务输入');
    await select(panel.locator('.lacuna-body'), '变分推断');
    await panel.getByRole('button', { name: '这是什么意思' }).click();
    await expect(composer).toHaveValue(
      /「变分推断」是什么意思？（在「变分自编码器」的解释里问的，节点 id：vae）$/,
    );

    // 在对话里选中文字，选区菜单里也有“这是什么意思”。
    await expect(composer).toBeFocused();
    await select(reply, '音色信息');
    await page.locator('.selection-menu').getByRole('button', { name: '这是什么意思' }).click();
    await expect(composer).toHaveValue(/「音色信息」是什么意思？$/);

    await panel.getByRole('button', { name: '关闭知溯解释' }).click();
    await expect(panel).toHaveCount(0);

    // 知识图：顶栏的“知识图”打开，默认是关系图；关系图和大纲里点任何一个词都进入解释卡片。
    const toggle = page.locator('.workspace-header').getByRole('button', { name: '知识图', exact: true });
    await toggle.click();
    await expect(panel.getByRole('tab', { name: '关系图' })).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveClass(/wide/);
    await expect(panel).not.toHaveClass(/drawer/);
    const graphNodes = panel.locator('.lacuna-graph-node');
    await expect(graphNodes).toHaveCount(4);
    await expect(panel.locator('.lacuna-graph-edge')).toHaveCount(4);
    await graphNodes.filter({ hasText: '隐变量' }).hover();
    await expect(panel.locator('.lacuna-graph-node.dim')).toHaveCount(1);
    await page.screenshot({ path: path.join(output, `lacuna-graph-${style}-${theme}.png`) });
    await graphNodes.filter({ hasText: '变分自编码器' }).click();
    await expect(panel.locator('h3')).toHaveText('变分自编码器');
    await panel.locator('nav button', { hasText: '知识图' }).click();
    await expect(panel.getByRole('tab', { name: '关系图' })).toHaveAttribute('aria-selected', 'true');

    await panel.getByRole('tab', { name: '大纲' }).click();
    await expect(panel).not.toHaveClass(/wide/);
    const titles = panel.locator('.lacuna-outline-title');
    await expect(titles).toHaveText([
      '如何优化 GPT-SoVITS 的效果？',
      '变分自编码器',
      '隐变量',
      '零样本',
      '隐变量',
    ]);
    await panel.getByLabel('搜索问过的词').fill('零样');
    await expect(titles).toHaveText(['如何优化 GPT-SoVITS 的效果？', '零样本']);
    await panel.getByLabel('搜索问过的词').fill('');
    await panel.getByRole('button', { name: '收起「变分自编码器」' }).click();
    await expect(titles).toHaveText(['如何优化 GPT-SoVITS 的效果？', '变分自编码器', '零样本', '隐变量']);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: path.join(output, `lacuna-outline-${style}-${theme}.png`) });

    await titles.filter({ hasText: '零样本' }).click();
    await expect(panel.locator('h3')).toHaveText('零样本');
    await expect(panel.locator('nav button')).toHaveText(['知识图']);
    await panel.locator('nav button', { hasText: '知识图' }).click();
    await expect(panel.getByRole('tab', { name: '大纲' })).toHaveAttribute('aria-selected', 'true');

    // 知识库只有一个，和会话无关：切换会话时知识图不关，看的还是大纲。
    const session = (id) => page.locator(`.session-row[data-session-id="${id}"] > button`).first();
    await session('s2').click();
    await expect(session('s2')).toHaveAttribute('aria-current', 'page');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('tab', { name: '大纲' })).toHaveAttribute('aria-selected', 'true');
    await session('s1').click();
    await expect(session('s1')).toHaveAttribute('aria-current', 'page');
    await expect(panel).toBeVisible();

    // 面板靠边显示时不是弹层：输入框照常回车发送；在面板里按 Esc 关掉面板。
    await composer.fill(`面板开着也能发送 ${style}-${theme}`);
    await composer.press('Enter');
    await expect
      .poll(() => page.evaluate(() => window.lacunaSent ?? []))
      .toContain(`面板开着也能发送 ${style}-${theme}`);
    await panel.getByLabel('搜索问过的词').press('Escape');
    await expect(panel).toHaveCount(0);
    await toggle.click();
    await expect(panel).toBeVisible();
    await toggle.click();
    await expect(panel).toHaveCount(0);
  }

  // 窗口窄、靠边显示会让对话窄于 520px 时，和侧边对话一样盖在对话上面：点旁边或按 Esc 关掉。
  await page.goto(`${server.url}?style=classic&theme=light`);
  const resize = (width) =>
    app.evaluate(
      ({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 1000),
      width,
    );
  {
    const panel = page.locator('.lacuna-panel');
    const toggle = page.locator('.workspace-header').getByRole('button', { name: '知识图', exact: true });
    await resize(900);
    await toggle.click();
    await expect(panel).toHaveClass(/drawer/);
    await expect(panel).toHaveAttribute('role', 'dialog');
    const conversation = await page.locator('.conversation').boundingBox();
    const box = await panel.boundingBox();
    assert.ok(box.x + box.width <= conversation.x + conversation.width + 1, '盖在对话上面，不占对话的宽度');
    await page.screenshot({ path: path.join(output, 'lacuna-graph-drawer.png') });
    await page.locator('.lacuna-backdrop').click({ position: { x: 10, y: 10 } });
    await expect(panel).toHaveCount(0);
    await toggle.click();
    await expect(panel).toHaveClass(/drawer/);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    // 窗口变宽后靠边显示，不再是弹层。
    await resize(1440);
    await toggle.click();
    await expect(panel).not.toHaveClass(/drawer/);
    await expect(page.locator('.lacuna-backdrop')).toHaveCount(0);
    await toggle.click();
  }

  // 纯文字段落流式输出时走快速渲染，结束后其中的术语仍应标出。
  await page.goto(`${server.url}?style=classic&theme=light&stream`);
  const streamed = page.locator('.message.assistant').last().locator('.message-content');
  await expect(streamed.locator('strong')).toHaveText('前一段');
  await expect(streamed.locator('p').last()).toHaveText('接下来解释 VAE。');
  await expect(streamed.locator('.lacuna-term')).toHaveCount(0);
  await page.evaluate(() => window.finishLacunaReply());
  await expect(streamed.locator('.lacuna-term')).toHaveText(['VAE']);

  // 关掉设置后不认词，选区菜单里也没有“这是什么意思”。
  await page.goto(`${server.url}?style=classic&theme=light&terms=off`);
  const reply = page.locator('.message.assistant').last();
  await expect(reply).toContainText('音色信息');
  const before = await page.evaluate(() => window.lacunaRequests);
  await page.waitForTimeout(300);
  await expect(reply.locator('.lacuna-term')).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.lacunaRequests), before);
  await select(reply, '音色信息');
  await expect(page.locator('.selection-menu')).toBeVisible();
  await expect(page.locator('.selection-menu').getByRole('button', { name: '这是什么意思' })).toHaveCount(0);

  assert.deepEqual(errors, []);
  console.log(
    'PASS lacuna terms: underline, hover, nested cards, ask from card and conversation, knowledge graph, session switch, drawer, streaming, setting off',
  );
} finally {
  lacuna.dispose();
  await closeApp(app);
  await server.close();
}
