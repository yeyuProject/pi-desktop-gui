import { useEffect, useState } from 'react';
import { Ellipsis, Plus } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
  branchState,
  flattenBranches,
  type Branch,
  type RouteEdit,
  type RouteItem,
  type RouteResult,
} from '../../../shared/lacuna/route';
import { openLacunaNode, openLacunaRoute, useLacunaRouteRevision } from '../../lib/lacuna-store';
import { Modal } from '../Modal';

const api = window.desktop;

/**
 * 1. 跟随最近学习的选题，手动选中的路线优先。
 * 2. 监听知识库变化，重读列表和选题，不让旧结果盖住新选择。
 * 3. 标记和删除由主进程执行，接着学只填写草稿。
 */
export function LacunaRoute({
  current,
  selected,
  prompt,
}: {
  current?: string;
  selected?: string;
  prompt: (message: string, topic?: string) => void;
}) {
  const revision = useLacunaRouteRevision();
  const [items, setItems] = useState<RouteItem[]>();
  const [loaded, setLoaded] = useState<{ topic: string; data: RouteResult }>();
  const [menu, setMenu] = useState<string>();
  const [deleting, setDeleting] = useState<Branch>();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [error, setError] = useState('');
  // 1. 旧会话指向已经删掉的选题时，选最近修改的那条。
  const item = items?.find((i) => i.topic === (selected ?? current)) ?? items?.[0];
  const topic = item?.topic;
  // 2. 工具和面板都能改变路线，切换时丢弃上一个选题的请求。
  useEffect(() => {
    let stale = false;
    setError('');
    void api.invoke('lacunaRoutes').then(
      (value) => {
        if (!stale) setItems(value);
      },
      () => {
        if (!stale) setError('读不了路线列表，请检查知识库目录的读取权限。');
      },
    );
    return () => {
      stale = true;
    };
  }, [revision]);
  useEffect(() => {
    if (!topic) return;
    let stale = false;
    void api.invoke('lacunaRoute', topic).then(
      (data) => {
        if (!stale) setLoaded({ topic, data });
      },
      () => {
        if (!stale) setError('读不了选题路线，请检查知识库目录。');
      },
    );
    return () => {
      stale = true;
    };
  }, [topic, revision]);
  useEffect(() => {
    setMenu(undefined);
    setDeleting(undefined);
    setExpanded([]);
  }, [topic]);

  const start = (
    <button className="route-start" onClick={() => prompt('/skill:learn ')}>
      <Plus size={14} />
      开始一个选题
    </button>
  );
  if (!items) return <p className="lacuna-muted">{error || '正在读取路线…'}</p>;
  if (!item)
    return (
      <div className="route-empty">
        <p>
          在对话里说“我想弄懂 X”，或者输入 <code>/skill:learn X</code>，拆出的路线会显示在这里。
        </p>
        {start}
      </div>
    );
  const data = loaded?.topic === item.topic ? loaded.data : undefined;
  const route = data && 'route' in data ? data.route : null;
  const all = route ? flattenBranches(route.branches) : [];
  const count = (state: Branch['state']) => all.filter((b) => b.state === state).length;
  const removed = deleting ? flattenBranches([deleting]) : [];
  // 3. 文件锁内重新读取并修改，不能把本地树整份写回。
  const edit = async (change: RouteEdit) => {
    setMenu(undefined);
    setDeleting(undefined);
    try {
      await api.invoke('lacunaRouteEdit', item.topic, change);
    } catch {
      setError('没能修改路线，请检查文件或重新选择分支。');
    }
  };
  return (
    <div className="lacuna-route">
      <div className="route-picker">
        <select aria-label="学习选题" value={item.topic} onChange={(e) => openLacunaRoute(e.target.value)}>
          {items.map((i) => (
            <option key={i.topic} value={i.topic}>
              {i.title}
            </option>
          ))}
        </select>
        {start}
      </div>
      {error && <p role="alert">{error}</p>}
      {data && 'reason' in data && (
        <div role="alert">
          <p>{data.reason}</p>
          {data.file && (
            <button onClick={() => void api.invoke('lacunaRevealRoute', item.topic)}>在文件夹中显示</button>
          )}
        </div>
      )}
      {route && data && 'terms' in data && (
        <>
          <button className="route-topic" onClick={() => openLacunaNode(item.topic)}>
            {item.title}
          </button>
          <div className="route-count">
            讲过 {count('explained')} · 已了解 {count('known')} · 没走 {count('open')}
          </div>
          {!all.length && <p className="lacuna-muted">还没有分支，接着在对话里拆解这个选题。</p>}
          <ol className="route-tree">
            {route.branches.map(function row(b): React.ReactNode {
              const active = b.id === route.current;
              const open = expanded.includes(b.id);
              return (
                <li key={b.id}>
                  <div className="route-line" aria-current={active ? 'step' : undefined}>
                    <div className="route-heading">
                      <span className="route-state">{active ? '▶' : branchState[b.state]}</span>
                      <strong>{b.title}</strong>
                      <button
                        aria-label={b.title + '的分支菜单'}
                        aria-expanded={menu === b.id}
                        onClick={() => setMenu(menu === b.id ? undefined : b.id)}
                      >
                        <Ellipsis size={16} />
                      </button>
                    </div>
                    {menu === b.id && (
                      <div className="route-actions">
                        <button
                          onClick={() => {
                            setMenu(undefined);
                            prompt(
                              '接着学「' +
                                item.title +
                                '」里的「' +
                                b.title +
                                '」（路线 ' +
                                item.topic +
                                '/' +
                                b.id +
                                '）',
                              item.topic,
                            );
                          }}
                        >
                          从这里接着学
                        </button>
                        <button
                          onClick={() =>
                            void edit({
                              action: 'mark',
                              branches: [b.id],
                              state: b.state === 'known' ? 'open' : 'known',
                            })
                          }
                        >
                          {b.state === 'known' ? '改回没走' : '标为已了解'}
                        </button>
                        {b.state === 'explained' && (
                          <button
                            onClick={() => void edit({ action: 'mark', branches: [b.id], state: 'open' })}
                          >
                            改回没走
                          </button>
                        )}
                        <button onClick={() => setDeleting(b)}>删除分支</button>
                      </div>
                    )}
                    <div className="route-note">{b.note}</div>
                    {b.summary && (
                      <button
                        className="route-summary"
                        aria-expanded={open}
                        onClick={() =>
                          setExpanded(open ? expanded.filter((id) => id !== b.id) : [...expanded, b.id])
                        }
                      >
                        <span>{b.summary}</span>
                        <small>{open ? '收起' : '展开小结'}</small>
                      </button>
                    )}
                    <div className="lacuna-refs">
                      {b.terms?.map(
                        (id) =>
                          data.terms[id] && (
                            <button key={id} onClick={() => openLacunaNode(id)}>
                              {data.terms[id]}
                            </button>
                          ),
                      )}
                    </div>
                  </div>
                  {b.children.length > 0 && <ol>{b.children.map(row)}</ol>}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {deleting &&
        createPortal(
          <Modal title="删除分支" close={() => setDeleting(undefined)}>
            <p>删除「{deleting.title}」和它下面的所有分支？</p>
            {removed.some((b) => b.terms?.length) && (
              <p>
                {route?.branches.some((b) => b.id === deleting.id)
                  ? '记下的词仍挂在选题下，可以在关系图里查看。只在这里记过的词将不再显示在路线上。'
                  : '记下的词会移到上一层，词本身会保留。'}
              </p>
            )}
            {removed.some((b) => b.summary) && <p>这些分支的往上推小结会一起删除。</p>}
            <footer>
              <button onClick={() => setDeleting(undefined)}>取消</button>
              <button onClick={() => void edit({ action: 'remove', branch: deleting.id })}>确认删除</button>
            </footer>
          </Modal>,
          document.body,
        )}
    </div>
  );
}
