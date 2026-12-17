import {
  FolderOpen,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  Terminal,
  RefreshCw,
  ExternalLink,
  Download,
  Sun,
  Moon,
  Monitor,
  CircleHelp,
  Link2,
  Trash2,
  Users,
} from 'lucide-react';
import { platform } from '../lib/platform';
import { readableError, relativeTime } from '../lib/format';
import { useEffect, useState } from 'react';
import { IconButton } from './IconButton';
import { Modal } from './Modal';
import { CopyButton } from './CopyButton';
import { ErrorFeedback } from './ErrorFeedback';
import { CodeBlock } from './conversation/Markdown';
import { compatibilityLabels, PI_INSTALL_COMMAND, PI_SOURCE_URL, VERIFIED } from '../../shared/pi-version';
import { PiCompatibilityNotice } from './PiCompatibilityNotice';
const api = window.desktop;
import type { Workbench } from '../hooks/useWorkbench';
import type { ReactNode } from 'react';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { UI_STYLES, STYLE_META, styleTheme } from '../../shared/window-theme';
const draftKeys = [
  'team',
  'piPath',
  'nodePath',
  'agentDir',
  'editorPath',
  'theme',
  'uiStyle',
  'material',
  'solidOnBattery',
  'expandThinking',
  'lacunaEnabled',
  'lacunaTerms',
  'fontScale',
  'sidebarWidth',
  'inspectorWidth',
  'inspectorSplit',
  'notifyOnFinish',
  'notifyOnApproval',
  'notifyOnError',
  'updateProxy',
  'updateMirror',
] as const;

export function SettingsModal(
  props: Pick<
    Workbench,
    | 'state'
    | 'runtime'
    | 'environment'
    | 'materialStatus'
    | 'piUpdate'
    | 'setNotice'
    | 'error'
    | 'setError'
    | 'settingsOpen'
    | 'setSettingsOpen'
    | 'settingsTab'
    | 'setSettingsTab'
    | 'prefs'
    | 'setPrefs'
    | 'pending'
    | 'setFeatureTab'
    | 'testResult'
    | 'setTestResult'
    | 'diagnostic'
    | 'setDiagnostic'
    | 'selected'
    | 'sessionEnabled'
    | 'running'
    | 'modelLocked'
    | 'attempt'
    | 'action'
    | 'detect'
    | 'saveSettings'
    | 'connect'
    | 'chooseSettingPath'
    | 'setModel'
    | 'setThinking'
  > & { updatePanel: ReactNode },
) {
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveRevision, setSaveRevision] = useState(0);
  const [cleanupResult, setCleanupResult] = useState('');
  const [connectionError, setConnectionError] = useState('');
  useEffect(() => {
    if (saved) {
      const timer = setTimeout(() => setSaved(false), 1500);
      return () => clearTimeout(timer);
    }
  }, [saved, saveRevision]);
  const {
    runtime,
    environment,
    error,
    setError,
    settingsOpen,
    setSettingsOpen,
    settingsTab,
    setSettingsTab,
    prefs,
    setPrefs,
    pending,
    setFeatureTab,
    testResult,
    setTestResult,
    diagnostic,
    setDiagnostic,
    selected,
    sessionEnabled,
    running,
    modelLocked,
    attempt,
    action,
    detect,
    saveSettings,
    connect,
    chooseSettingPath,
    setModel,
    setThinking,
  } = props;
  const { piUpdate } = props;
  const glassSelected = prefs?.material === 'glass';
  const piUpdating = piUpdate?.status === 'updating';
  const piUpdateAvailable =
    piUpdate?.status === 'available' || (piUpdate?.status === 'failed' && Boolean(piUpdate.latest));
  const unseenPiVersion =
    piUpdate?.status === 'available' && piUpdate.latest !== piUpdate.seenVersion
      ? piUpdate.latest
      : undefined;
  const installCommand =
    piUpdate?.status !== 'failed' && environment?.piUpdateRestriction === 'development'
      ? 'npm install -D @earendil-works/pi-coding-agent@latest'
      : PI_INSTALL_COMMAND;
  useEffect(() => {
    if (settingsOpen && settingsTab === 'environment' && unseenPiVersion)
      void api.invoke('seePiUpdate', unseenPiVersion).catch((error) => setError(readableError(error)));
  }, [settingsOpen, settingsTab, unseenPiVersion, setError]);
  const dirty = Boolean(
    settingsOpen &&
    prefs &&
    props.state &&
    draftKeys.some((key) =>
      key === 'team'
        ? JSON.stringify(prefs.team) !== JSON.stringify(props.state!.settings.team)
        : prefs[key] !== props.state!.settings[key],
    ),
  );
  const guard = useUnsavedChanges(dirty);
  const unsaved = (key: (typeof draftKeys)[number]) =>
    prefs &&
    props.state &&
    (key === 'team'
      ? JSON.stringify(prefs.team) !== JSON.stringify(props.state.settings.team)
      : prefs[key] !== props.state.settings[key]) ? (
      <small>未保存</small>
    ) : null;
  const teamUnsaved = (key: keyof NonNullable<typeof prefs>['team']) =>
    prefs &&
    props.state &&
    JSON.stringify(prefs.team[key] ?? null) !== JSON.stringify(props.state.settings.team[key] ?? null) ? (
      <small>未保存</small>
    ) : null;
  const memberModel = prefs?.team?.memberModel;
  const memberModelKey = memberModel ? `${memberModel.provider}/${memberModel.id}` : '';
  const memberModelMissing = Boolean(
    memberModel && !runtime.models.some((m) => `${m.provider}/${m.id}` === memberModelKey),
  );
  const appearanceKeys = [
    'theme',
    'uiStyle',
    'material',
    'solidOnBattery',
    'fontScale',
    'sidebarWidth',
    'inspectorWidth',
    'inspectorSplit',
    'expandThinking',
    'lacunaEnabled',
    'lacunaTerms',
  ] as const;
  const appearance = (value: NonNullable<typeof prefs>) => {
    setPrefs(value);
    const patch = Object.fromEntries(appearanceKeys.map((key) => [key, value[key]]));
    void attempt(() => api.invoke('saveSettings', patch));
  };
  const requestClose = () => {
    if (!pending) guard.confirmLeave(() => setSettingsOpen(false));
  };

  return (
    <>
      {settingsOpen && prefs && (
        <Modal wide title="设置" subtitle="连接你的 Pi，保留你的工作方式。" close={requestClose}>
          <div className="settings-layout">
            <nav>
              {[
                ['environment', '运行环境', Terminal],
                ['models', '模型连接', Link2],
                ['appearance', '外观与编辑器', Monitor],
                ['team', '团队', Users],
                ['diagnostic', '诊断与数据', CircleHelp],
                ['updates', '关于与更新', Download],
              ].map(([key, label, Icon]) => (
                <button
                  key={String(key)}
                  className={settingsTab === key ? 'active' : ''}
                  onClick={() => setSettingsTab(String(key))}
                >
                  {typeof Icon !== 'string' && <Icon size={16} />}
                  <span>{String(label)}</span>
                </button>
              ))}
            </nav>
            <div className="settings-content">
              {settingsTab === 'updates' && props.updatePanel}
              <ErrorFeedback as="div" className="error-banner" message={error}>
                {(text) => (
                  <>
                    <AlertCircle size={16} />
                    <span>{text}</span>
                    <IconButton title="关闭设置错误" onClick={() => setError('')}>
                      <X size={14} />
                    </IconButton>
                  </>
                )}
              </ErrorFeedback>
              {settingsTab === 'environment' && (
                <>
                  <div className="settings-heading">
                    <h3>本机运行环境</h3>
                    <button
                      disabled={pending || piUpdating}
                      title={piUpdating ? 'Pi 正在更新' : undefined}
                      onClick={() => void action(detect)}
                    >
                      <RefreshCw size={14} />
                      重新检测
                    </button>
                  </div>
                  <div className="environment-status">
                    <div className="pi-version-status">
                      <span>Pi 版本</span>
                      <strong>
                        {environment?.version || '未检测到'}
                        {environment?.compatibility === 'unknown' &&
                          ` · ${compatibilityLabels[environment.compatibility]}`}
                      </strong>
                      {environment?.supported ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                      {piUpdateAvailable && (
                        <span className="pi-update-available">
                          可更新到 {piUpdate.latest}
                          {piUpdate.latest !== VERIFIED && <small>未经桌面端验证</small>}
                        </span>
                      )}
                      {piUpdate?.status === 'current' && piUpdate.checkedAt !== undefined && (
                        <span>已是最新 · {relativeTime(piUpdate.checkedAt)}检查</span>
                      )}
                      {piUpdate?.status === 'checking' && <span role="status">正在检查 Pi 更新…</span>}
                      {piUpdating && (
                        <span role="status">
                          <LoaderCircle size={13} className="spin" /> 正在更新 Pi…
                        </span>
                      )}
                      {piUpdate?.status === 'error' && <span role="status">检查失败：{piUpdate.error}</span>}
                      {piUpdateAvailable && (
                        <button
                          disabled={Boolean(piUpdate.blockedReason) || pending}
                          title={piUpdate.blockedReason}
                          onClick={() =>
                            void action(async () => {
                              const version = await api.invoke('updatePi');
                              if (version) props.setNotice(`Pi 已更新到 ${version}`);
                            })
                          }
                        >
                          更新 Pi
                        </button>
                      )}
                      {environment?.version && !piUpdating && piUpdate?.status !== 'checking' && (
                        <button onClick={() => void attempt(() => api.invoke('checkPiUpdate'))}>
                          {piUpdate?.status === 'error' ? '重试' : '检查更新'}
                        </button>
                      )}
                    </div>
                    <div>
                      <span>Git</span>
                      <strong>{environment?.git ? '已找到' : '未找到'}</strong>
                    </div>
                    <div>
                      <span>Git Bash</span>
                      <strong>{environment?.bash ? '已找到' : '未找到'}</strong>
                    </div>
                  </div>
                  {piUpdating && piUpdate.error && (
                    <div className="environment-note" role="alert">
                      <p>{piUpdate.error}</p>
                      {piUpdate.canRetryStop && (
                        <button onClick={() => void attempt(() => api.invoke('retryPiUpdateStop'))}>
                          重试停止
                        </button>
                      )}
                    </div>
                  )}
                  {piUpdating && (
                    <details className="pi-update-output">
                      <summary>
                        更新输出{piUpdate.output?.length ? `（${piUpdate.output.length} 行）` : ''}
                      </summary>
                      <pre>{piUpdate.output?.join('\n') || '正在等待 Pi 输出…'}</pre>
                    </details>
                  )}
                  {piUpdating && (
                    <pre className="pi-update-tail">{piUpdate.output?.slice(-6).join('\n')}</pre>
                  )}
                  {piUpdate?.status === 'failed' && (
                    <div className="environment-note" role="status">
                      <strong>更新失败</strong>
                      <p>{piUpdate.error}</p>
                      {Boolean(piUpdate.output?.length) && (
                        <pre>{piUpdate.output?.slice(-20).join('\n')}</pre>
                      )}
                    </div>
                  )}
                  {((piUpdateAvailable && piUpdate.blockedReason) || piUpdate?.status === 'failed') && (
                    <div className="environment-note">
                      {piUpdate.blockedReason && <p>{piUpdate.blockedReason}</p>}
                      <code>{installCommand}</code>
                      <div className="button-row">
                        <CopyButton title="复制命令" copy={() => api.invoke('copy', installCommand)} />
                        {environment?.piUpdateRestriction === 'standalone' && (
                          <button onClick={() => void api.invoke('openLink', 'https://pi.dev/docs/latest')}>
                            查看官方安装说明
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {environment && <PiCompatibilityNotice environment={environment} />}
                  {environment?.errors.map((e) => (
                    <p className="environment-note" key={e}>
                      {e}
                    </p>
                  ))}
                  <label className="field-label">
                    Pi 入口 {unsaved('piPath')} <small>保存后，下次启动 Pi 时生效；留空自动检测</small>
                  </label>
                  <div className="path-field">
                    <input
                      aria-label="Pi 入口"
                      value={prefs.piPath}
                      placeholder={environment?.piPath || '自动检测'}
                      onChange={(e) => setPrefs({ ...prefs, piPath: e.target.value })}
                    />
                    <button onClick={() => void chooseSettingPath('pi')}>选择</button>
                  </div>
                  <label className="field-label">
                    Node.js 入口 {unsaved('nodePath')} <small>保存后，下次启动 Pi 时生效</small>
                  </label>
                  <div className="path-field">
                    <input
                      aria-label="Node.js 入口"
                      id="settings-node"
                      data-autofocus={/Node/i.test(environment?.errors[0] ?? '') || undefined}
                      value={prefs.nodePath}
                      placeholder={environment?.nodePath || '自动检测'}
                      onChange={(e) => setPrefs({ ...prefs, nodePath: e.target.value })}
                    />
                    <button onClick={() => void chooseSettingPath('node')}>选择</button>
                  </div>
                  <label className="field-label">
                    Pi 配置目录 {unsaved('agentDir')} <small>保存后，下次启动 Pi 时生效</small>
                  </label>
                  <div className="path-field">
                    <input
                      aria-label="Pi 配置目录"
                      value={prefs.agentDir}
                      placeholder={environment?.agentDir}
                      onChange={(e) => setPrefs({ ...prefs, agentDir: e.target.value })}
                    />
                    <button onClick={() => void chooseSettingPath('agent')}>选择</button>
                  </div>
                  <div className="button-row">
                    <button
                      disabled={!selected || !sessionEnabled || pending || running}
                      onClick={() => {
                        guard.confirmLeave(() => {
                          setSettingsOpen(false);
                          setFeatureTab('resources');
                        });
                      }}
                    >
                      管理 Skills、扩展与提示词模板
                    </button>
                  </div>
                  <details className="setup-guide">
                    <summary>还没有安装 Pi？</summary>
                    <p>在终端安装受支持的版本线，再回到这里重新检测：</p>
                    <CodeBlock>{PI_INSTALL_COMMAND}</CodeBlock>
                    <button
                      className="text-button"
                      onClick={() => void api.invoke('openLink', 'https://pi.dev/docs/latest')}
                    >
                      查看官方安装说明 <ExternalLink size={13} />
                    </button>
                  </details>
                </>
              )}
              {settingsTab === 'models' && (
                <>
                  <div className="settings-heading">
                    <h3>模型与凭据</h3>
                    <button
                      disabled={!sessionEnabled || pending || running}
                      title={piUpdating ? 'Pi 正在更新' : undefined}
                      onClick={connect}
                    >
                      <Link2 size={14} />
                      连接 Pi
                    </button>
                  </div>
                  <p className="settings-copy">使用 Pi 已保存的凭据。模型请求直接发往你配置的服务商。</p>
                  <div className="credential-status">
                    <span className={'connection-dot ' + (environment?.authExists ? 'ready' : '')} />
                    {environment?.authExists
                      ? '已发现凭据配置，连接状态以实际请求为准'
                      : '尚未发现 Pi 凭据文件；也可以使用环境变量配置'}
                  </div>
                  {!selected && <p className="environment-note">请先新建会话，再连接 Pi 获取模型列表。</p>}
                  <label className="field-label">当前模型</label>
                  <select
                    className="input"
                    aria-label="选择模型"
                    disabled={modelLocked || !runtime.models.length}
                    value={
                      (runtime.nextTask?.model ?? runtime.model)
                        ? `${(runtime.nextTask?.model ?? runtime.model)!.provider}::${(runtime.nextTask?.model ?? runtime.model)!.id}`
                        : ''
                    }
                    onChange={(e) => void setModel(e.target.value)}
                  >
                    <option value="" disabled>
                      {runtime.models.length ? '选择模型' : '连接 Pi 后读取可用模型'}
                    </option>
                    {runtime.models.map((m) => (
                      <option key={m.provider + '::' + m.id} value={m.provider + '::' + m.id}>
                        {m.provider} / {m.name || m.id}
                      </option>
                    ))}
                  </select>
                  <p className="settings-copy">
                    运行中修改模型和推理级别，将在下次发送新任务时生效。工具继续推理和补充要求沿用本轮设置，无需点击保存设置。
                  </p>
                  {runtime.nextTask && (
                    <p className="environment-note">
                      本轮：{runtime.model?.id} · {runtime.thinking}；下次新任务：{runtime.nextTask.model.id}{' '}
                      · {runtime.nextTask.thinking}
                    </p>
                  )}
                  <label className="field-label">推理级别</label>
                  <select
                    className="input"
                    aria-label="推理级别"
                    disabled={
                      !(runtime.nextTask?.thinkingLevels ?? runtime.thinkingLevels).length || modelLocked
                    }
                    value={runtime.nextTask?.thinking ?? runtime.thinking ?? ''}
                    onChange={(e) => void setThinking(e.target.value)}
                  >
                    {(runtime.nextTask?.thinkingLevels ?? runtime.thinkingLevels).length ? (
                      (runtime.nextTask?.thinkingLevels ?? runtime.thinkingLevels).map((v) => (
                        <option key={v}>{v}</option>
                      ))
                    ) : (
                      <option>当前模型未提供可选级别</option>
                    )}
                  </select>
                  <div className="connection-test">
                    <button
                      disabled={
                        !runtime.model ||
                        pending ||
                        running ||
                        !selected ||
                        !sessionEnabled ||
                        !environment?.supported
                      }
                      onClick={() =>
                        void action(async () => {
                          setTestResult('正在连接…');
                          setConnectionError('');
                          try {
                            const r = await api.invoke('testConnection', selected!.id);
                            if (r.ok) setTestResult(`连接成功 · ${r.elapsed} ms · ${r.text.slice(0, 100)}`);
                            else {
                              setConnectionError(r.details);
                              setTestResult(`${r.error.title}。${r.error.detail}`);
                            }
                          } catch (e) {
                            setTestResult(readableError(e));
                          }
                        })
                      }
                    >
                      <RefreshCw size={15} />
                      测试模型连接
                    </button>
                    <small>将发送一次简短请求，可能产生模型费用。</small>
                  </div>
                  {testResult && <p className="test-result">{testResult}</p>}
                  {connectionError && (
                    <CopyButton title="复制详情" copy={() => api.invoke('copy', connectionError)} />
                  )}
                  <details className="setup-guide" open={!environment?.authExists}>
                    <summary>登录或配置模型</summary>
                    <button
                      onClick={() => {
                        guard.confirmLeave(() => {
                          setSettingsOpen(false);
                          setFeatureTab('providers');
                        });
                      }}
                    >
                      管理供应商与登录
                    </button>
                    <CodeBlock>
                      {environment?.piPath && /\.m?js$/i.test(environment.piPath)
                        ? `& '${(environment.nodePath || 'node').replaceAll("'", "''")}' '${environment.piPath.replaceAll("'", "''")}'`
                        : 'pi'}
                    </CodeBlock>
                    <p>可在供应商管理中登录、保存 API Key 或编辑自定义模型。已有密钥不会回显。</p>
                    <button
                      className="text-button"
                      onClick={() => void api.invoke('openLink', PI_SOURCE_URL + '/docs/providers.md')}
                    >
                      查看凭据配置说明 <ExternalLink size={13} />
                    </button>
                  </details>
                </>
              )}
              {settingsTab === 'team' && (
                <>
                  <h3>团队</h3>
                  <p className="settings-copy">成员拥有独立的上下文和用量，由负责人分派子任务。</p>
                  <label className="field-label" htmlFor="team-concurrency">
                    并行上限 {teamUnsaved('concurrency')}
                    <small>所有团队合计，超出的成员排队等待</small>
                  </label>
                  <select
                    className="input"
                    id="team-concurrency"
                    aria-label="并行上限"
                    value={prefs.team.concurrency}
                    onChange={(e) =>
                      setPrefs({ ...prefs, team: { ...prefs.team, concurrency: Number(e.target.value) } })
                    }
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} 个成员
                      </option>
                    ))}
                  </select>
                  <label className="field-label" htmlFor="team-member-budget">
                    单个成员用量上限 {teamUnsaved('memberTokenBudget')}
                    <small>按输入 + 输出 + 缓存写入计算，不含缓存命中</small>
                  </label>
                  <select
                    className="input"
                    id="team-member-budget"
                    aria-label="单个成员用量上限"
                    value={prefs.team.memberTokenBudget ?? ''}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        team: {
                          ...prefs.team,
                          memberTokenBudget: e.target.value ? Number(e.target.value) : null,
                        },
                      })
                    }
                  >
                    <option value="">不限</option>
                    <option value={500000}>500k tokens</option>
                    <option value={1000000}>1m tokens</option>
                    <option value={2000000}>2m tokens</option>
                  </select>
                  <label className="field-label" htmlFor="team-member-model">
                    成员默认模型 {teamUnsaved('memberModel')}
                    <small>角色文件指定的模型优先；不可用时回退到负责人的模型</small>
                  </label>
                  <select
                    className="input"
                    id="team-member-model"
                    aria-label="成员默认模型"
                    value={memberModelKey}
                    onChange={(e) => {
                      const model = runtime.models.find((m) => `${m.provider}/${m.id}` === e.target.value);
                      setPrefs({
                        ...prefs,
                        team: {
                          ...prefs.team,
                          memberModel: model ? { provider: model.provider, id: model.id } : null,
                        },
                      });
                    }}
                  >
                    <option value="">跟随负责人</option>
                    {memberModelMissing && (
                      <option value={memberModelKey}>
                        {memberModel!.provider} / {memberModel!.id}（当前不可用）
                      </option>
                    )}
                    {runtime.models.map((m) => (
                      <option key={`${m.provider}/${m.id}`} value={`${m.provider}/${m.id}`}>
                        {m.provider} / {m.name || m.id}
                      </option>
                    ))}
                  </select>
                  {!runtime.models.length && <p className="settings-copy">连接 Pi 后可选择其他模型。</p>}
                </>
              )}
              {settingsTab === 'appearance' && (
                <>
                  <h3>界面外观</h3>
                  <label className="field-label" id="ui-style-label">
                    界面风格
                  </label>
                  <div className="theme-options" role="group" aria-labelledby="ui-style-label">
                    {UI_STYLES.map((style) => (
                      <button
                        key={style}
                        className={prefs.uiStyle === style ? 'active' : ''}
                        aria-pressed={prefs.uiStyle === style}
                        onClick={() =>
                          appearance({ ...prefs, uiStyle: style, theme: styleTheme(prefs.theme, style) })
                        }
                      >
                        {STYLE_META[style].label}
                      </button>
                    ))}
                  </div>
                  <label className="field-label" id="material-label">
                    材质
                  </label>
                  <div className="theme-options" role="group" aria-labelledby="material-label">
                    <button
                      data-material-option="solid"
                      className={glassSelected ? '' : 'active'}
                      aria-pressed={!glassSelected}
                      onClick={() => appearance({ ...prefs, material: 'solid' })}
                    >
                      实色
                    </button>
                    <button
                      data-material-option="glass"
                      className={glassSelected ? 'active' : ''}
                      aria-pressed={glassSelected}
                      onClick={() => appearance({ ...prefs, material: 'glass' })}
                    >
                      玻璃
                    </button>
                  </div>
                  {props.materialStatus && (
                    <p className="settings-footer-note" data-material-status role="status">
                      {props.materialStatus}
                    </p>
                  )}
                  {glassSelected && (
                    <label className="check-row">
                      <input
                        type="checkbox"
                        data-material-battery
                        checked={prefs.solidOnBattery !== false}
                        onChange={(e) => appearance({ ...prefs, solidOnBattery: e.target.checked })}
                      />
                      <span>使用电池时改用实色</span>
                    </label>
                  )}
                  <label className="field-label">主题</label>
                  <div className="theme-options">
                    {(
                      [
                        ['light', '浅色', Sun],
                        ['dark', '深色', Moon],
                        ['system', '跟随系统', Monitor],
                        ['sepia', '护眼米黄', null],
                        ['green', '豆沙绿', null],
                        ['navy', '深蓝', null],
                      ] as const
                    )
                      .filter(
                        ([key]) =>
                          !STYLE_META[prefs.uiStyle].basicThemesOnly ||
                          styleTheme(key, prefs.uiStyle) === key,
                      )
                      .map(([key, label, Icon]) => (
                        <button
                          className={prefs.theme === key ? 'active' : ''}
                          key={key}
                          onClick={() => {
                            appearance({ ...prefs, theme: key });
                          }}
                        >
                          {Icon ? <Icon size={23} /> : <span className="theme-swatch" data-theme={key} />}
                          {STYLE_META[prefs.uiStyle].themeLabels?.[key] ?? label}
                        </button>
                      ))}
                  </div>
                  <label className="field-label">
                    字号比例 <span>{Math.round(prefs.fontScale * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    aria-label="字号比例"
                    min="1"
                    max="2"
                    step="0.1"
                    value={prefs.fontScale}
                    onChange={(e) => {
                      const fontScale = Number(e.target.value);
                      appearance({ ...prefs, fontScale });
                    }}
                  />
                  <label className="field-label">
                    项目侧栏宽度 <span>{prefs.sidebarWidth} px</span>
                  </label>
                  <input
                    type="range"
                    aria-label="侧栏宽度"
                    min="180"
                    max="360"
                    step="10"
                    value={prefs.sidebarWidth}
                    onChange={(e) => {
                      const sidebarWidth = Number(e.target.value);
                      appearance({ ...prefs, sidebarWidth });
                    }}
                  />
                  <label className="field-label">
                    文件面板宽度 <span>{prefs.inspectorWidth} px</span>
                  </label>
                  <input
                    type="range"
                    aria-label="面板宽度"
                    min="300"
                    max="720"
                    step="10"
                    value={prefs.inspectorWidth}
                    onChange={(e) => {
                      const inspectorWidth = Number(e.target.value);
                      appearance({ ...prefs, inspectorWidth });
                    }}
                  />
                  <label className="field-label">
                    文件列表高度 <span>{prefs.inspectorSplit}%</span>
                  </label>
                  <input
                    type="range"
                    aria-label="文件列表高度"
                    min="15"
                    max="70"
                    step="1"
                    value={prefs.inspectorSplit}
                    onChange={(e) => {
                      const inspectorSplit = Number(e.target.value);
                      appearance({ ...prefs, inspectorSplit });
                    }}
                  />
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={prefs.expandThinking}
                      onChange={(e) => appearance({ ...prefs, expandThinking: e.target.checked })}
                    />
                    <span>
                      默认展开思考过程
                      <small>开启后，运行中和已完成的思考过程默认展开，仍可手动收起</small>
                    </span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={prefs.lacunaEnabled}
                      onChange={(e) => appearance({ ...prefs, lacunaEnabled: e.target.checked })}
                    />
                    <span>
                      知溯<small>在知识图中查看选题和难词。工具和学习技能的开关在新会话生效。</small>
                    </span>
                  </label>
                  {environment?.lacunaPackage && (
                    <p>
                      检测到旧版知溯。请运行 <code>pi remove "{environment.lacunaPackage}"</code>
                      ，避免同时加载两套技能。通过 npm link 安装的 lacuna 命令也可以卸载。
                    </p>
                  )}
                  <label className="check-row">
                    <input
                      type="checkbox"
                      disabled={!prefs.lacunaEnabled}
                      checked={prefs.lacunaTerms}
                      onChange={(e) => appearance({ ...prefs, lacunaTerms: e.target.checked })}
                    />
                    <span>
                      标出知溯里问过的词
                      <small>助手回复里出现记下的词时加上下划线，鼠标停留显示解释，点击查看完整解释。</small>
                    </span>
                  </label>
                  <label className="field-label">
                    代码编辑器 {unsaved('editorPath')}{' '}
                    <small>保存后生效；留空时在{platform.fileManager}中定位文件</small>
                  </label>
                  <div className="path-field">
                    <input
                      aria-label="代码编辑器"
                      value={prefs.editorPath}
                      onChange={(e) => setPrefs({ ...prefs, editorPath: e.target.value })}
                    />
                    <button onClick={() => void chooseSettingPath('editor')}>选择</button>
                  </div>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={prefs.notifyOnFinish}
                      onChange={(e) => {
                        const notifyOnFinish = e.target.checked;
                        setPrefs({ ...prefs, notifyOnFinish });
                      }}
                    />
                    <span>
                      任务完成时发送系统通知
                      {prefs.notifyOnFinish !== props.state?.settings.notifyOnFinish && <small>未保存</small>}
                      <small>当前未查看的会话完成时提醒</small>
                    </span>
                  </label>
                  {(['notifyOnApproval', 'notifyOnError'] as const).map((key) => (
                    <label className="check-row" key={key}>
                      <input
                        type="checkbox"
                        checked={prefs[key] !== false}
                        onChange={(event) => setPrefs({ ...prefs, [key]: event.target.checked })}
                      />
                      <span>
                        {key === 'notifyOnApproval'
                          ? '审批或等待回复时发送系统通知'
                          : '任务失败时发送系统通知'}
                        {prefs[key] !== props.state?.settings[key] && <small>未保存</small>}
                      </span>
                    </label>
                  ))}
                  <h3>更新网络</h3>
                  <label className="field-label" htmlFor="update-proxy">
                    更新代理
                  </label>
                  <input
                    className="input"
                    id="update-proxy"
                    placeholder="http://127.0.0.1:7890"
                    value={prefs.updateProxy ?? ''}
                    onChange={(event) => setPrefs({ ...prefs, updateProxy: event.target.value })}
                  />
                  <p className="settings-copy">
                    留空时使用启动环境的 HTTPS_PROXY / ALL_PROXY，否则使用系统代理。仅作用于应用更新。
                  </p>
                  <label className="field-label" htmlFor="update-mirror">
                    更新镜像目录
                  </label>
                  <input
                    className="input"
                    id="update-mirror"
                    placeholder="https://example.com/pi-desktop/"
                    value={prefs.updateMirror ?? ''}
                    onChange={(event) => setPrefs({ ...prefs, updateMirror: event.target.value })}
                  />
                  <p className="settings-copy">
                    留空使用 GitHub。镜像必须包含原始更新清单、发布者签名和安装包；更换镜像仍会验证签名。
                  </p>
                </>
              )}
              {settingsTab === 'diagnostic' && (
                <>
                  <h3>诊断与本地数据</h3>
                  <p className="settings-copy">
                    诊断仅包含环境路径、状态和已过滤的错误，不包含对话正文。导出前请检查下方内容。
                  </p>
                  <div className="button-row">
                    <button
                      onClick={() => void attempt(async () => setDiagnostic(await api.invoke('diagnostics')))}
                    >
                      <RefreshCw size={14} />
                      生成预览
                    </button>
                    <button
                      disabled={!diagnostic}
                      onClick={() => void attempt(() => api.invoke('exportDiagnostics'))}
                    >
                      <Download size={14} />
                      导出诊断
                    </button>
                  </div>
                  {diagnostic && <pre className="diagnostic-preview">{diagnostic}</pre>}
                  <button
                    className="text-button"
                    onClick={() => void attempt(() => api.invoke('revealData'))}
                  >
                    <FolderOpen size={15} />
                    打开应用数据目录
                  </button>
                  <p className="settings-copy">
                    运行差异基线保留 7 天，总计不超过 200 MiB。清理基线不影响项目与 Pi 会话文件。
                  </p>
                  <h3>旧空会话</h3>
                  <p className="settings-copy">
                    新建后未使用的占位不会成为长期历史。旧版本留下的空会话可在这里手动清理；草稿、附件、图片、自定义设置和正在使用的会话会保留。
                  </p>
                  <button
                    disabled={pending}
                    onClick={() =>
                      void attempt(async () => {
                        setCleanupResult('');
                        const count = await api.invoke('cleanupEmptySessions');
                        if (count === null) return;
                        setCleanupResult(count ? `已清理 ${count} 个空会话` : '没有可清理的会话。');
                      })
                    }
                  >
                    <Trash2 size={15} />
                    清理空会话
                  </button>
                  {cleanupResult && (
                    <p className="feature-notice" role="status">
                      {cleanupResult}
                    </p>
                  )}
                  <section className="danger-actions">
                    {' '}
                    <h3>危险操作</h3>
                    <button
                      disabled={pending || running}
                      onClick={() => void attempt(() => api.invoke('clearLocalData'))}
                    >
                      <Trash2 size={15} />
                      清除桌面本地数据…
                    </button>
                  </section>
                </>
              )}
            </div>
          </div>
          <footer>
            <span className="settings-footer-note">
              {dirty
                ? '未保存。外观立即预览；其他设置需要保存。'
                : '运行环境路径在下一次启动对应进程时生效。'}
            </span>
            <button disabled={pending} onClick={requestClose}>
              关闭
            </button>
            <button
              className="primary settings-save"
              data-saved={(saved && !dirty) || undefined}
              disabled={saving || (pending && !running)}
              onClick={async () => {
                setSaved(false);
                setSaving(true);
                try {
                  if (await saveSettings()) {
                    setSaved(true);
                    setSaveRevision((value) => value + 1);
                  }
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? (
                <LoaderCircle size={14} className="spin" />
              ) : saved && !dirty ? (
                <span className="copy-feedback-icon" key={saveRevision}>
                  <Check size={14} />
                </span>
              ) : null}
              {saved && !dirty ? '已保存' : '保存设置'}
            </button>
          </footer>
        </Modal>
      )}
      {guard.confirmation}
    </>
  );
}
