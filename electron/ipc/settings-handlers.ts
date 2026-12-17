import { isTeamSettings } from '../../shared/team';
import { parseSidebarView } from '../../shared/sidebar-view';
import { isMaterial } from '../../shared/material';
import { BrowserWindow, dialog, nativeTheme } from 'electron';
import { nativeThemeSource, STYLE_META, styleTheme, THEMES, UI_STYLES } from '../../shared/window-theme';
import { updateFeed, updateProxy } from '../update-network';
import { UpdateService } from '../updater';
import type { HandlerContext, HandlerMap } from './handler-context';

interface SettingsHandlerContext extends Pick<
  HandlerContext,
  'store' | 'service' | 'text' | 'save' | 'publishState'
> {
  window: BrowserWindow | undefined;
  updates: UpdateService;
  refreshEnvironment: () => Promise<import('../../shared/types').Environment>;
  updateWindowTheme: () => void;
  chooseFile: (title: string, filters?: Electron.FileFilter[]) => Promise<string | null>;
}
export type SettingsHandlerName = 'saveSettings' | 'setSidebarView' | 'choosePath' | 'detect';
export function createSettingsHandlers(context: SettingsHandlerContext) {
  const { store, service, save, refreshEnvironment, updateWindowTheme, chooseFile } = context;
  const text: HandlerContext['text'] = context.text;

  const handlers: HandlerMap<SettingsHandlerName> = {
    setSidebarView: async (view: unknown) => {
      await store.setSidebarView(parseSidebarView(view, true));
      return context.publishState();
    },
    saveSettings: async (value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('设置格式无效');
      // 设置页的草稿可能还带着旧的 sidebarView，显示方式只从单独的 IPC 写入。
      const next = { ...store.state.settings };
      if (value.team !== undefined) {
        if (!isTeamSettings(value.team)) throw new Error('团队设置无效。');
        next.team = structuredClone(value.team);
      }
      for (const key of [
        'piPath',
        'nodePath',
        'agentDir',
        'editorPath',
        'provider',
        'modelId',
        'thinking',
        'updateProxy',
        'updateMirror',
      ] as const)
        if (key in value) {
          text(value[key], 4096);
          next[key] = value[key];
        }
      if (value.theme !== undefined) {
        if (!(THEMES as readonly unknown[]).includes(value.theme)) throw new Error('主题无效');
        next.theme = value.theme;
      }
      if (value.uiStyle !== undefined) {
        if (!(UI_STYLES as readonly unknown[]).includes(value.uiStyle)) {
          const labels = UI_STYLES.map((style) => STYLE_META[style].label);
          throw new Error(`请选择 ${labels.slice(0, -1).join('、')} 或 ${labels.at(-1)} 界面风格。`);
        }
        next.uiStyle = value.uiStyle;
      }
      next.theme = styleTheme(next.theme, next.uiStyle);
      if (value.material !== undefined) {
        if (!isMaterial(value.material)) throw new Error('请选择实色或玻璃材质。');
        next.material = value.material;
      }
      if (value.solidOnBattery !== undefined) {
        if (typeof value.solidOnBattery !== 'boolean') throw new Error('电池供电时的材质设置无效。');
        next.solidOnBattery = value.solidOnBattery;
      }
      for (const [key, min, max] of [
        ['fontScale', 1, 2],
        ['sidebarWidth', 180, 360],
        ['inspectorWidth', 300, 720],
        ['sideChatWidth', 300, 560],
        ['inspectorSplit', 15, 70],
      ] as const)
        if (value[key] !== undefined) {
          if (!Number.isFinite(value[key])) throw new Error('尺寸无效');
          next[key] = Math.max(min, Math.min(max, value[key]));
        }
      if (typeof value.onboardingDone === 'boolean') next.onboardingDone = value.onboardingDone;
      if (typeof value.expandThinking === 'boolean') next.expandThinking = value.expandThinking;
      if (typeof value.notifyOnFinish === 'boolean') next.notifyOnFinish = value.notifyOnFinish;
      if (typeof value.notifyOnApproval === 'boolean') next.notifyOnApproval = value.notifyOnApproval;
      if (typeof value.notifyOnError === 'boolean') next.notifyOnError = value.notifyOnError;
      if (typeof value.lacunaEnabled === 'boolean') next.lacunaEnabled = value.lacunaEnabled;
      if (typeof value.lacunaTerms === 'boolean') next.lacunaTerms = value.lacunaTerms;
      updateFeed(next.updateMirror);
      updateProxy(next.updateProxy, {});
      if (value.autoDownloadUpdates !== undefined) {
        if (typeof value.autoDownloadUpdates !== 'boolean') throw new Error('自动下载更新设置无效');
        next.autoDownloadUpdates = value.autoDownloadUpdates;
      }
      const modelsChanged = (
        ['piPath', 'nodePath', 'agentDir', 'provider', 'modelId', 'thinking'] as const
      ).some((key) => next[key] !== store.state.settings[key]);
      store.state.settings = next;
      await save();
      if (modelsChanged) service.invalidateModels();
      if (value.team !== undefined) service.team.settingsChanged();
      nativeTheme.themeSource = nativeThemeSource(next.theme);
      updateWindowTheme();
      context.updates.configure(next.autoDownloadUpdates);
    },
    choosePath: async (kind) => {
      if (kind === 'agent') {
        const p = await dialog.showOpenDialog(context.window!, {
          title: '选择 Pi 配置目录',
          properties: ['openDirectory'],
        });
        return p.canceled ? null : p.filePaths[0];
      }
      if (!['pi', 'node', 'editor'].includes(kind)) throw new Error('无效路径类型');
      return chooseFile(
        kind === 'pi'
          ? '选择 Pi 入口 cli.js 或可执行文件'
          : kind === 'node'
            ? '选择 node.exe'
            : '选择代码编辑器可执行文件',
      );
    },
    detect: refreshEnvironment,
  };
  return handlers;
}
