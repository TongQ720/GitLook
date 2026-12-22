import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANNELS, searchRepos, searchSmart, trendingQuery, translateQuery, fmtNum, getToken, setToken, validateRepos,
  RateLimitError, type Repo,
} from './lib/github';
import { getCurated, illustratedCover, fallbackTitle, stripUrls, chainAttr, nextImgSrc } from './lib/showcase';
import { snapshotDate, snapshotByChannel, snapshotHot, snapshotSearch, snapshotByOwners, ensureSnapshot, onSnapshotUpdate } from './lib/snapshot';
import { store, toSaved, useStoreTick, type SavedRepo } from './lib/store';
import Detail, { type DetailTab } from './components/Detail';
import ShareSheet, { platformLink } from './components/ShareSheet';
import ShareAppSheet from './components/ShareAppSheet';
import FeedbackSheet from './components/FeedbackSheet';
import Icon from './components/icons';
import { buildGuide } from './lib/showcase';
import { SITE_URL } from './lib/site';

type Route =
  | { name: 'home' } | { name: 'hot' } | { name: 'fav'; tab?: string } | { name: 'me' }
  | { name: 'author'; login: string }
  | { name: 'search'; q: string; lang: string }
  | { name: 'detail'; full: string; tab: DetailTab; path?: string };

function parseRoute(): Route {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = hash.split('?');
  const seg = pathPart.split('/').filter(Boolean);
  const params = new URLSearchParams(queryPart || '');
  if (seg[0] === 'repo' && seg[1] && seg[2]) {
    const tab = (['readme', 'code', 'activity'].includes(seg[3]) ? seg[3] : 'main') as DetailTab;
    return { name: 'detail', full: `${seg[1]}/${seg[2]}`, tab, path: params.get('path') || undefined };
  }
  if (seg[0] === 'hot') return { name: 'hot' };
  if (seg[0] === 'fav') return { name: 'fav', tab: params.get('tab') || undefined };
  if (seg[0] === 'author' && seg[1]) return { name: 'author', login: decodeURIComponent(seg[1]) };
  if (seg[0] === 'me') return { name: 'me' };
  if (seg[0] === 'search') return { name: 'search', q: params.get('q') || '', lang: params.get('lang') || '全部' };
  return { name: 'home' };
}

const go = (hash: string) => { location.hash = hash; };

/** 详情子页（README/源码/动态）历史层管理：
 *  从详情主页进入子页只压一层（glDepth=1），页签之间切换用 replace 不叠层，
 *  左上返回按 glDepth 一次退回详情主页，而不是逐个页签倒退。
 *  源码深入文件再压一层（glDepth+1），返回先回目录。 */
export type GoPush = (hash: string, depth: number) => void;
export type GoReplace = (hash: string, state?: unknown) => void;

/** 运行环境：微信内置浏览器装不了桌面，Safari 文案只在真 Safari 显示 */
export function envKind(): 'wechat' | 'safari' | 'ios-other' | 'other' {
  const ua = navigator.userAgent;
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  const isIOS = /iphone|ipad|ipod/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium|Android/i.test(ua);
  if (isSafari) return 'safari';
  if (isIOS) return 'ios-other';
  return 'other';
}
export const installHint = (): string => {
  switch (envKind()) {
    case 'wechat': return '点右上角「···」→「在浏览器打开」，再添加到主屏幕，就能像 App 一样用';
    case 'safari': return '点 Safari 底部「分享」→「添加到主屏幕」，更新会自动同步';
    case 'ios-other': return '用 Safari 打开本页，点底部「分享」→「添加到主屏幕」';
    default: return '点浏览器菜单「安装应用 / 添加到主屏幕」，更新会自动同步';
  }
};

let deferredInstall: any = null;
window.addEventListener('beforeinstallprompt', (e: any) => { e.preventDefault(); deferredInstall = e; });

export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [toastMsg, setToastMsg] = useState('');
  const [updateReady, setUpdateReady] = useState(false);
  const toastTimer = useRef<number>(0);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 2600);
  }, []);

  // pushState/replaceState 不触发 hashchange，手动同步路由
  const goPush = useCallback<GoPush>((hash, depth) => {
    history.pushState({ glDepth: depth }, '', hash);
    setRoute(parseRoute());
  }, []);
  const goReplace = useCallback<GoReplace>((hash, state) => {
    history.replaceState(state === undefined ? history.state : state, '', hash);
    setRoute(parseRoute());
  }, []);

  useEffect(() => {
    // 禁用浏览器滚动恢复：深链接/刷新进入详情必须停在顶部效果图，不停在中段
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const onHash = () => setRoute(parseRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    // Service Worker 注册与新版提示（同步更新）
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    let reg: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker.register('./sw.js').then((r) => {
      reg = r;
      r.addEventListener('updatefound', () => {
        const sw = r.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) setUpdateReady(true);
        });
      });
      // 每小时检查一次更新
      setInterval(() => r.update().catch(() => undefined), 3600_000);
    }).catch(() => undefined);
    (window as any).__gbApplyUpdate = () => {
      reg?.waiting?.postMessage('SKIP_WAITING');
      setTimeout(() => location.reload(), 300);
    };
  }, []);

  const prevRouteRef = useRef<Route | null>(null);
  // 路由切换回顶；内容异步撑高（图片/README 加载）时若用户还没滚动，再补几次回顶防停中段
  useEffect(() => {
    const prev = prevRouteRef.current;
    prevRouteRef.current = route;
    // README/源码/动态子页返回详情主页：Detail 恢复离开时的滚动位置，这里不回顶
    if (prev?.name === 'detail' && route.name === 'detail' && prev.full === route.full
      && prev.tab !== 'main' && route.tab === 'main') return;
    // 从详情返回搜索结果：保留滚动位置，不回顶
    if (route.name === 'search' && route.q && searchCache.get(`${route.q}|${route.lang}`)?.scrollY) return;
    let userScrolled = false;
    const mark = () => { userScrolled = true; };
    window.addEventListener('touchmove', mark, { passive: true });
    window.addEventListener('wheel', mark, { passive: true });
    const top = () => { if (!userScrolled) window.scrollTo(0, 0); };
    top();
    const raf = requestAnimationFrame(top);
    const t1 = window.setTimeout(top, 350);
    const t2 = window.setTimeout(top, 900);
    return () => {
      cancelAnimationFrame(raf); window.clearTimeout(t1); window.clearTimeout(t2);
      window.removeEventListener('touchmove', mark);
      window.removeEventListener('wheel', mark);
    };
  }, [route]);

  const isDetail = route.name === 'detail';

  return (
    <div className="app">
      {route.name === 'home' && <Home toast={toast} />}
      {route.name === 'hot' && <Hot toast={toast} />}
      {route.name === 'fav' && <Favorites key={route.tab || 'favorites'} toast={toast} initTab={route.tab} />}
      {route.name === 'author' && <AuthorPage key={route.login} login={route.login} toast={toast} />}
      {route.name === 'me' && <Me toast={toast} />}
      {route.name === 'search' && <Search key={`${route.q}|${route.lang}`} toast={toast} initQ={route.q} initLang={route.lang} />}
      {isDetail && <Detail full={route.full} tab={route.tab} filePath={route.path} go={go} goPush={goPush} goReplace={goReplace} toast={toast} />}

      {!isDetail && <BottomNav route={route.name === 'author' ? 'fav' : route.name} toast={toast} />}
      {toastMsg && <div className="toast">{toastMsg}</div>}
      {updateReady && (
        <div className="update-bar">
          发现新版本
          <button onClick={() => (window as any).__gbApplyUpdate?.()}>刷新更新</button>
          <button style={{ background: 'none', color: '#fff' }} onClick={() => setUpdateReady(false)}>✕</button>
        </div>
      )}
    </div>
  );
}

function BottomNav({ route, toast }: { route: string; toast: (m: string) => void }) {
  const [addOpen, setAddOpen] = useState(false);
  const [input, setInput] = useState('');
  const items: Array<[string, string, string, string]> = [
    ['home', '#/', 'home', '首页'],
    ['hot', '#/hot', 'flame', '热榜'],
  ];
  const items2: Array<[string, string, string, string]> = [
    ['fav', '#/fav', 'bookmark', '收藏'],
    ['me', '#/me', 'user', '我的'],
  ];
  const openRepo = () => {
    const m = input.trim().match(/(?:github\.com\/)?([\w.-]+)\/([\w.-]+)/);
    if (!m) { toast('请输入 owner/repo 或 GitHub 链接'); return; }
    setAddOpen(false); setInput('');
    go(`#/repo/${m[1]}/${m[2].replace(/\.git$/, '')}`);
  };
  return (
    <>
      <nav className="bottomnav">
        {items.map(([name, hash, ic, label]) => (
          <button key={name} className={route === name ? 'on' : ''} onClick={() => go(hash)}>
            <span className="ic" key={route}><Icon name={ic} size={24} filled={false} strokeWidth={route === name ? 2.3 : 1.8} /></span><span className="nav-label">{label}{route === name && <i className="nav-dot" />}</span>
          </button>
        ))}
        <button className="plus" onClick={() => setAddOpen(true)} aria-label="添加项目">
          <span className="ic">+</span>
        </button>
        {items2.map(([name, hash, ic, label]) => (
          <button key={name} className={route === name ? 'on' : ''} onClick={() => go(hash)}>
            <span className="ic" key={route}><Icon name={ic} size={24} filled={false} strokeWidth={route === name ? 2.3 : 1.8} /></span><span className="nav-label">{label}{route === name && <i className="nav-dot" />}</span>
          </button>
        ))}
      </nav>
      {addOpen && (
        <div className="sheet-mask" onClick={() => setAddOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3>打开一个项目 <button className="x" onClick={() => setAddOpen(false)}>✕</button></h3>
            <p className="hint">粘贴 GitHub 仓库链接，或输入 owner/repo，直接在本平台看效果图和中文导读。</p>
            <input className="token-input" placeholder="如 localsend/localsend" value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && openRepo()} autoFocus />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button className="btn-red" onClick={openRepo}>打开项目</button>
              <button className="btn-ghost" onClick={async () => {
                const link = SITE_URL;
                try { await navigator.clipboard.writeText(link); toast('本平台链接已复制，分享给朋友吧'); }
                catch { toast(link); }
              }}>复制本平台链接</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ---------- 卡片 ----------
function RepoCard({ repo, toast }: { repo: Repo; toast: (m: string) => void }) {
  const [share, setShare] = useState(false);
  useStoreTick();
  const curated = getCurated(repo.full_name);
  const title = curated?.title || fallbackTitle(repo);
  const desc = curated?.one || stripUrls(repo.description || '');
  const liked = store.has('likes', repo.full_name);
  const cover = (repo as { cover?: string }).cover || `https://opengraph.githubassets.com/1/${repo.full_name}`;
  const [coverSrc, setCoverSrc] = useState(cover);
  const guide = useMemo(() => buildGuide(repo, ''), [repo]);
  return (
    <>
      <div className="card" onClick={() => go(`#/repo/${repo.full_name}`)} role="button">
        <div className="cover">
          <img src={coverSrc} alt={repo.name} loading="lazy" data-chain={chainAttr(cover)}
            onError={(e) => { if (nextImgSrc(e.target as HTMLImageElement)) return; const fb = illustratedCover(repo); if (fb && coverSrc !== fb) setCoverSrc(fb); else (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />
          <span className="stars">★ {fmtNum(repo.stargazers_count)}</span>
        </div>
        <div className="body">
          <h3>{title}{curated && <span className="guide-badge">AI导读</span>}</h3>
          {desc && <p>{desc}</p>}
          <div className="meta">
            <a href={repo.owner.html_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()} title="打开作者 GitHub 主页">
              <img src={repo.owner.avatar_url} alt={repo.owner.login} loading="lazy" data-chain={chainAttr(repo.owner.avatar_url)} onError={(e) => nextImgSrc(e.target as HTMLImageElement)} />
            </a>
            <a href={repo.owner.html_url} target="_blank" rel="noreferrer"
              onClick={(e) => e.stopPropagation()}>{repo.owner.login}</a>
            <span className="sp" />
            <button className="share-mini" aria-label="分享"
              onClick={(e) => { e.stopPropagation(); setShare(true); }}><Icon name="share" size={19} /></button>
            <button className={`heart ${liked ? 'on' : ''}`} aria-label="喜欢"
              onClick={(e) => {
                e.stopPropagation();
                const on = store.toggle('likes', toSaved(repo));
                toast(on ? '已喜欢' : '已取消喜欢');
              }}><Icon name="heart" size={20} filled={liked} /></button>
          </div>
        </div>
      </div>
      {share && <ShareSheet repo={repo} guide={guide} cover={cover} onClose={() => setShare(false)} toast={toast} />}
    </>
  );
}

function useFeed(fetchPage: (page: number) => Promise<Repo[]>, deps: unknown[],
  fallback?: () => Repo[]) {
  const [items, setItems] = useState<Repo[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const reqId = useRef(0);
  const offlineRef = useRef(false);

  const load = useCallback(async (p: number) => {
    const id = ++reqId.current;
    // 快照优先秒开：第一页先用同域名快照渲染，API 回来再增强替换
    if (p === 1 && fallback) {
      const seed = fallback();
      if (seed.length) { setItems(seed); setOffline(true); offlineRef.current = true; setError(''); }
    }
    setLoading(true);
    try {
      const data = await fetchPage(p);
      if (id !== reqId.current) return;
      setItems((prev) => {
        const merged = p === 1 ? data : [...prev, ...data];
        const seen = new Set<number>();
        return merged.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
      });
      setHasMore(data.length >= 20);
      setError('');
      setOffline(false); offlineRef.current = false;
    } catch (e) {
      if (id !== reqId.current) return;
      // 离线兜底：第一页拉不到时展示内置精选快照，可刷卡片、点详情，不整页空白
      if (p === 1 && fallback) {
        const snap = fallback();
        if (snap.length) {
          setItems(snap);
          setHasMore(false);
          setOffline(true);
          setError('');
          return;
        }
      }
      setError(e instanceof RateLimitError
        ? 'GitHub API 限流了，稍等一会儿，或在「我的」里填自己的 Token 提高限额。'
        : '加载失败，请检查网络后重试。');
    } finally {
      if (id === reqId.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { setPage(1); load(1); }, [load]);
  // 远程快照到达后，若还在看快照数据就无感刷新一遍
  useEffect(() => {
    ensureSnapshot();
    return onSnapshotUpdate(() => { if (fallback && offlineRef.current) setItems(fallback()); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return {
    items, loading, error, offline, hasMore,
    more: () => { const p = page + 1; setPage(p); load(p); },
    retry: () => load(1),
  };
}

function Feed({ items, loading, error, offline, hasMore, more, retry, toast, emptyText }: {
  items: Repo[]; loading: boolean; error: string; offline?: boolean; hasMore: boolean;
  more: () => void; retry: () => void; toast: (m: string) => void; emptyText?: string;
}) {
  if (error && !items.length) return (
    <div className="state"><div className="big">😵</div>{error}<br />
      <button className="btn-red" style={{ marginTop: 14 }} onClick={retry}>重试</button></div>
  );
  if (!loading && !items.length) return <div className="state"><div className="big">🍃</div>{emptyText || '这里还没有内容'}</div>;
  return (
    <>
      {offline && (
        <div className="offline-tip">
          <span>📡 先看数据快照（{snapshotDate()} 更新），连上 GitHub 后自动刷新最新。</span>
          <button onClick={retry}>重试刷新</button>
        </div>
      )}
      <div className="feed">
        {items.map((r) => <RepoCard key={r.id} repo={r} toast={toast} />)}
      </div>
      {loading && <div className="state" style={{ padding: 26 }}>加载中…</div>}
      {!loading && hasMore && items.length > 0 && (
        <button className="load-more" onClick={more}>加载更多</button>
      )}
    </>
  );
}

// ---------- 首页 ----------
function Home({ toast }: { toast: (m: string) => void }) {
  const [tab, setTab] = useState<'follow' | 'discover' | 'latest'>('discover');
  const [channel, setChannel] = useState('推荐');
  const [showInstall, setShowInstall] = useState(() => !localStorage.getItem('gl-install-tip-off') && !localStorage.getItem('gb-install-tip-off'));
  useStoreTick();

  const feed = useFeed(async (page) => {
    if (tab === 'follow') {
      if (!store.follows.length) return [];
      const q = store.follows.slice(0, 5).map((o) => `user:${o}`).join(' ');
      return (await searchRepos(q, 'updated', page)).items;
    }
    const ch = CHANNELS.find((c) => c.name === channel) || CHANNELS[0];
    const sort = tab === 'latest' ? 'updated' : 'stars';
    return (await searchRepos(ch.q, sort, page)).items;
  }, [tab, channel], () => (tab === 'follow'
    ? snapshotByOwners(store.follows)
    : snapshotByChannel(channel, tab === 'latest')));

  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;

  return (
    <div className="page">
      <header className="topbar">
        <div className="toprow">
          <span className="logo"><img src="./icons/gitlook-logo.png" alt="" onError={(e) => { const t = e.currentTarget; if (!t.dataset.fbk) { t.dataset.fbk = '1'; t.src = './icons/icon-512.png'; } else t.style.display = 'none'; }} />GitLook</span>
          <nav className="tabs">
            {([['follow', '关注'], ['discover', '发现'], ['latest', '最新']] as const).map(([t, label]) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>
            ))}
          </nav>
          <button className="icon-btn" aria-label="搜索" onClick={() => go('#/search')}><Icon name="search" size={21} /></button>
        </div>
        {tab !== 'follow' && (
          <div className="channels">
            {CHANNELS.map((c) => (
              <button key={c.name} className={`chip ${channel === c.name ? 'on' : ''}`}
                onClick={() => setChannel(c.name)}>{c.name}</button>
            ))}
          </div>
        )}
      </header>

      {showInstall && !standalone && (
        <div className="install-tip">
          <span>📲 把 GitLook 装到桌面当 App 用：{installHint()}。</span>
          <button onClick={() => { localStorage.setItem('gl-install-tip-off', '1'); setShowInstall(false); }}>✕</button>
        </div>
      )}

      <Feed {...feed} toast={toast}
        emptyText={tab === 'follow' ? '还没关注作者。点开项目，在详情页点「关注作者」，他的新项目会出现在这里。' : undefined} />
    </div>
  );
}

// ---------- 热榜 ----------
function Hot({ toast }: { toast: (m: string) => void }) {
  const [range, setRange] = useState<'all' | 1 | 3 | 7 | 'new'>('all');
  const feed = useFeed(async (page) => {
    const { q, sort } = trendingQuery(range);
    return (await searchRepos(q, sort, page)).items;
  }, [range], () => snapshotHot(range));
  return (
    <div className="page">
      <header className="topbar">
        <div className="toprow hot-toprow">
          <span className="logo"><img src="./icons/gitlook-logo.png" alt="" onError={(e) => { const t = e.currentTarget; if (!t.dataset.fbk) { t.dataset.fbk = '1'; t.src = './icons/icon-512.png'; } else t.style.display = 'none'; }} />GitLook</span>
          <span className="hot-title">热榜</span>
          <button className="icon-btn" aria-label="搜索" onClick={() => go('#/search')}><Icon name="search" size={21} /></button>
        </div>
      </header>
      <div className="rank-tabs">
        {([['all', '总榜'], [1, '1 天'], [3, '3 天'], [7, '7 天'], ['new', '最新']] as const).map(([r, label]) => (
          <button key={String(r)} className={`chip ${range === r ? 'on' : ''}`} onClick={() => setRange(r)}>{label}</button>
        ))}
      </div>
      <p className="rank-note">
        总榜按累计 Star 排序；1/3/7 天为「近期新建且高星」项目近似涨星热度（公开 API 无涨星事件统计），口径供参考。
      </p>
      <Feed {...feed} toast={toast} />
    </div>
  );
}

// ---------- 搜索 ----------
const LANGS = ['全部', 'TypeScript', 'JavaScript', 'Python', 'Go', 'Rust', 'Swift', 'Kotlin', 'Java', 'C++'];
// 搜索结果缓存：从详情返回时恢复关键词/筛选/结果/滚动，不重新拉、不变空页
const searchCache = new Map<string, { items: Repo[]; page: number; hasMore: boolean; offline: boolean; scrollY: number }>();

function Search({ toast, initQ, initLang }: { toast: (m: string) => void; initQ: string; initLang: string }) {
  const [input, setInput] = useState(initQ);
  const [query, setQuery] = useState(initQ);
  const [lang, setLang] = useState(LANGS.includes(initLang) ? initLang : '全部');
  const cacheKey = `${query}|${lang}`;
  const cached = query ? searchCache.get(cacheKey) : undefined;
  const [items, setItems] = useState<Repo[]>(cached?.items || []);
  const [page, setPage] = useState(cached?.page || 1);
  const [loading, setLoading] = useState(!!initQ && !cached);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(!!cached?.offline);
  const [hasMore, setHasMore] = useState(cached?.hasMore ?? true);
  const reqId = useRef(0);
  const restored = useRef(!!cached);

  // q/lang 写进 hash（replace 不加历史层）：点详情再返回，回到带词的搜索结果页
  const syncHash = (q: string, l: string) => {
    const hash = q ? `#/search?q=${encodeURIComponent(q)}${l !== '全部' ? `&lang=${encodeURIComponent(l)}` : ''}` : '#/search';
    history.replaceState(null, '', hash);
  };

  const load = useCallback(async (p: number) => {
    if (!query) return;
    const id = ++reqId.current;
    if (p === 1) {
      const seed = snapshotSearch(query, lang);
      if (seed.length) { setItems(seed); setOffline(true); }
    }
    setLoading(true);
    try {
      const data = await searchSmart(query, translateQuery(query), lang, p);
      if (id !== reqId.current) return;
      setItems((prev) => {
        const merged = p === 1 ? data : [...prev, ...data];
        const seen = new Set<string>();
        return merged.filter((r) => {
          const k = r.full_name.toLowerCase();
          return seen.has(k) ? false : (seen.add(k), true);
        });
      });
      setHasMore(data.length >= 20);
      setError(''); setOffline(false);
    } catch (e) {
      if (id !== reqId.current) return;
      if (p === 1) {
        const snap = snapshotSearch(query, lang);
        if (snap.length) { setItems(snap); setHasMore(false); setOffline(true); setError(''); return; }
      }
      setError(e instanceof RateLimitError
        ? 'GitHub API 限流了，稍等一会儿，或在「我的」里填自己的 Token 提高限额。'
        : '加载失败，请检查网络后重试。');
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [query, lang]);

  useEffect(() => {
    if (!query) { setItems([]); return; }
    if (restored.current) { restored.current = false; return; } // 缓存恢复不重拉
    setPage(1); load(1);
  }, [load, query]);

  // 滚动位置持续记进缓存；恢复时滚回去
  useEffect(() => {
    if (!query) return;
    const entry = searchCache.get(cacheKey);
    if (entry?.scrollY) {
      const y = entry.scrollY;
      requestAnimationFrame(() => window.scrollTo(0, y));
      const t = window.setTimeout(() => window.scrollTo(0, y), 120);
      return () => window.clearTimeout(t);
    }
  }, [cacheKey, query]);
  useEffect(() => {
    if (!query) return;
    const onScroll = () => {
      const e = searchCache.get(cacheKey);
      // 只在搜索页记录：详情页回顶的 scroll 事件不能清掉缓存位置
      if (e && location.hash.startsWith('#/search')) e.scrollY = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [cacheKey, query]);
  useEffect(() => {
    if (query && items.length) {
      const prev = searchCache.get(cacheKey);
      searchCache.set(cacheKey, { items, page, hasMore, offline, scrollY: prev?.scrollY || 0 });
    }
  }, [cacheKey, query, items, page, hasMore, offline]);

  const submit = () => { const q = input.trim(); setQuery(q); syncHash(q, lang); };
  const pickLang = (l: string) => { setLang(l); syncHash(query, l); };

  return (
    <div className="page">
      <div className="search-head">
        <button style={{ fontSize: 22 }} onClick={() => history.back()}>←</button>
        <div className="search-box">
          <Icon name="search" size={18} />
          <input placeholder="搜项目或作者名：试试「传文件」「大模型」或 torvalds" value={input} autoFocus={!initQ}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()} />
          {input && <button onClick={() => { setInput(''); setQuery(''); syncHash('', lang); }}>✕</button>}
        </div>
        <button style={{ fontWeight: 700, color: 'var(--red)' }} onClick={submit}>搜索</button>
      </div>
      <div className="lang-row">
        {LANGS.map((l) => (
          <button key={l} className={`chip ${lang === l ? 'on' : ''}`} onClick={() => pickLang(l)}>{l}</button>
        ))}
      </div>
      {!query ? (
        <div className="state"><div className="big">🔭</div>
          支持中文关键词（自动转英文检索）、作者名、编程语言筛选，<br />也可以直接粘贴 owner/repo 打开项目。</div>
      ) : (
        <Feed items={items} loading={loading} error={error} offline={offline} hasMore={hasMore}
          more={() => { const p = page + 1; setPage(p); load(p); }}
          retry={() => load(1)} toast={toast} emptyText="没找到相关项目，换个关键词试试。" />
      )}
    </div>
  );
}

// ---------- 收藏 ----------
// 收藏夹页签记忆：从作者页返回时还停在「关注作者」，不重置回收藏
let favTabMemory: 'favorites' | 'likes' | 'follows' = 'favorites';

function Favorites({ toast, initTab }: { toast: (m: string) => void; initTab?: string }) {
  const [tab, setTabState] = useState<'favorites' | 'likes' | 'follows'>(
    initTab === 'likes' || initTab === 'follows' ? initTab : favTabMemory);
  const setTab = (t: 'favorites' | 'likes' | 'follows') => { favTabMemory = t; setTabState(t); };
  useStoreTick();
  const list = tab === 'follows' ? [] : store[tab];

  // 打开收藏夹时校验收藏+喜欢的原仓库：GitHub 明确 404（已删除）的自动
  // 清理并提示；网络失败/限流不误删。校验结果有 6 小时缓存，不烧配额。
  const validatedRef = useRef(false);
  useEffect(() => {
    if (validatedRef.current) return;
    validatedRef.current = true;
    const fulls = [...store.favorites, ...store.likes].map((r) => r.full);
    if (!fulls.length) return;
    validateRepos(fulls).then(({ gone, renamed }) => {
      for (const [oldFull, newFull] of Object.entries(renamed)) store.renameSaved(oldFull, newFull);
      if (gone.length) {
        const n = store.removeSaved(gone);
        if (n) toast(`已清理 ${n} 个失效项目（原仓库已被删除）`);
      }
    }).catch(() => undefined);
  }, [toast]);

  const shareList = async () => {
    if (!list.length) { toast('清单是空的'); return; }
    const text = '我在 GitLook 收藏的开源项目：\n' + list.map((r, i) =>
      `${i + 1}. ${r.full} ★${fmtNum(r.stars)}\n${platformLink(r.full)}`).join('\n');
    // 系统分享只传文本+链接，不带图片文件（微信带图会丢链接）
    if (navigator.share) {
      try { await navigator.share({ title: '我的 GitLook 收藏清单', text, url: SITE_URL }); return; }
      catch { /* 用户取消则不复制 */ return; }
    }
    try { await navigator.clipboard.writeText(text); toast('清单已复制（含本平台链接），去粘贴分享吧'); }
    catch { toast('复制失败'); }
  };

  return (
    <div className="page">
      <header className="topbar">
        <div className="toprow">
          <span className="logo"><img src="./icons/gitlook-logo.png" alt="" onError={(e) => { const t = e.currentTarget; if (!t.dataset.fbk) { t.dataset.fbk = '1'; t.src = './icons/icon-512.png'; } else t.style.display = 'none'; }} />收藏夹</span>
          <button className="icon-btn" aria-label="搜索" onClick={() => go('#/search')}><Icon name="search" size={21} /></button>
        </div>
        <div className="channels">
          <button className={`chip ${tab === 'favorites' ? 'on' : ''}`} onClick={() => setTab('favorites')}>收藏 {store.favorites.length}</button>
          <button className={`chip ${tab === 'likes' ? 'on' : ''}`} onClick={() => setTab('likes')}>喜欢 {store.likes.length}</button>
          <button className={`chip ${tab === 'follows' ? 'on' : ''}`} onClick={() => setTab('follows')}>关注作者 {store.follows.length}</button>
          {tab !== 'follows' && <button className="chip" onClick={shareList}>↗ 分享清单</button>}
          {tab !== 'follows' && <button className="chip" onClick={() => {
            const md = `# 我的开源收藏\n\n` + list.map((r) =>
              `- [${r.full}](${platformLink(r.full)}) ★${r.stars}${r.note ? ` — ${r.note}` : ''}`).join('\n');
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
            a.download = 'gitlook-收藏清单.md'; a.click();
            toast('清单已导出 Markdown');
          }}>导出</button>}
        </div>
      </header>
      {tab === 'follows' ? (
        !store.follows.length ? (
          <div className="state"><div className="big">👀</div>
            还没关注作者。点开项目，在详情页点「关注作者」，关注的人会出现在这里，他的新项目也会进首页「关注」。
          </div>
        ) : (
          <div className="follow-list">
            {store.follows.map((login) => (
              <div key={login} className="follow-row" role="button" onClick={() => go(`#/author/${encodeURIComponent(login)}`)}>
                <img src={`https://github.com/${login}.png?size=96`} alt={login} loading="lazy"
                  data-chain={chainAttr(`https://github.com/${login}.png?size=96`)}
                  onError={(e) => nextImgSrc(e.target as HTMLImageElement)} />
                <div className="follow-info">
                  <b>{login}</b>
                  <span>点开看他的项目</span>
                </div>
                <button className="follow-unbtn" onClick={(e) => {
                  e.stopPropagation();
                  store.toggleFollow(login);
                  toast(`已取消关注 ${login}`);
                }}>取消关注</button>
              </div>
            ))}
          </div>
        )
      ) : !list.length ? (
        <div className="state"><div className="big">🔖</div>
          {tab === 'favorites' ? '还没收藏项目。点开项目，右下角点「收藏」留一份清单。' : '还没喜欢的项目，刷到好项目点个 ❤️ 吧。'}
        </div>
      ) : (
        <div className="feed">
          {list.map((r) => <SavedCard key={r.full} saved={r} />)}
        </div>
      )}
    </div>
  );
}

// ---------- 关注作者的项目页 ----------
function AuthorPage({ login, toast }: { login: string; toast: (m: string) => void }) {
  useStoreTick();
  const following = store.follows.includes(login);
  const feed = useFeed(async (page) => (await searchRepos(`user:${login}`, 'updated', page)).items,
    [login], () => snapshotByOwners([login]));
  const avatar = `https://github.com/${login}.png?size=96`;
  return (
    <div className="page">
      <header className="topbar">
        <div className="toprow" style={{ paddingBottom: 12 }}>
          <button className="author-back" aria-label="返回" onClick={() => (history.length > 1 ? history.back() : go('#/fav?tab=follows'))}>←</button>
          <img className="author-avatar" src={avatar} alt={login}
            data-chain={chainAttr(avatar)} onError={(e) => nextImgSrc(e.target as HTMLImageElement)} />
          <div className="follow-info">
            <b>{login}</b>
            <span>他的开源项目</span>
          </div>
          <button className={`follow-toggle ${following ? 'on' : ''}`} onClick={() => {
            const on = store.toggleFollow(login);
            toast(on ? `已关注 ${login}，新项目会出现在「关注」` : `已取消关注 ${login}`);
          }}>{following ? '已关注' : '关注作者'}</button>
        </div>
      </header>
      <Feed {...feed} toast={toast} emptyText="这个作者暂时没有公开项目，或网络没连上 GitHub，稍后再试。" />
    </div>
  );
}

function SavedCard({ saved }: { saved: SavedRepo }) {
  const curated = getCurated(saved.full);
  return (
    <div className="card" onClick={() => go(`#/repo/${saved.full}`)} role="button">
      <div className="cover">
        <img src={`https://opengraph.githubassets.com/1/${saved.full}`} alt={saved.name} loading="lazy"
          data-chain={chainAttr(`https://opengraph.githubassets.com/1/${saved.full}`)}
          onError={(e) => { if (!nextImgSrc(e.target as HTMLImageElement)) (e.target as HTMLImageElement).style.visibility = 'hidden'; }} />
        <span className="stars">★ {fmtNum(saved.stars)}</span>
      </div>
      <div className="body">
        <h3>{curated?.title || (/[\u4e00-\u9fff]/.test(saved.desc || '') && (saved.desc || '').length <= 40
          ? stripUrls(saved.desc || '') : `开源项目 · ${saved.name}`)}</h3>
        {saved.note && <p>📝 {saved.note}</p>}
        <div className="meta">
          <img src={saved.avatar} alt={saved.owner} loading="lazy" data-chain={chainAttr(saved.avatar)} onError={(e) => nextImgSrc(e.target as HTMLImageElement)} />
          <span>{saved.owner}</span>
        </div>
      </div>
    </div>
  );
}

// ---------- 我的 ----------
function Me({ toast }: { toast: (m: string) => void }) {
  const [token, setTokenState] = useState(getToken());
  const [canInstall, setCanInstall] = useState(!!deferredInstall);
  const [shareApp, setShareApp] = useState(false);
  const [feedback, setFeedback] = useState(false);
  useStoreTick();
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;

  useEffect(() => {
    const h = () => setCanInstall(true);
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  return (
    <div className="page">
      <div className="me">
        <div className="me-card">
          <img src="./icons/gitlook-logo.png" alt="GitLook" />
          <div>
            <h2>GitLook</h2>
            <p>看效果图和中文导读，发现开源项目<br />收藏 {store.favorites.length} · 喜欢 {store.likes.length} · 关注作者 {store.follows.length}</p>
          </div>
        </div>

        <button className="btn-share-app" onClick={() => setShareApp(true)}>
          🎁 分享 GitLook 给朋友
          <small>发正式版链接，朋友点开就能刷、能装到桌面</small>
        </button>
        {shareApp && <ShareAppSheet onClose={() => setShareApp(false)} toast={toast} />}

        <button className="btn-feedback" onClick={() => setFeedback(true)}>
          💬 反馈问题
          <small>功能建议 / 报错 / 内容问题，作者第一时间收到</small>
        </button>
        {feedback && <FeedbackSheet onClose={() => setFeedback(false)} toast={toast} />}

        <div className="me-sec">我的关注</div>
        <button className="me-row" onClick={() => go('#/fav?tab=follows')}>
          <span>👀 关注作者</span>
          <span style={{ color: 'var(--muted)' }}>{store.follows.length} 人 ›</span>
        </button>

        <div className="me-sec">安装到桌面（当 App 用）</div>
        {standalone ? (
          <p style={{ color: 'var(--muted)', lineHeight: 1.7 }}>✅ 已以 App 形式运行。项目有新版本时，打开会自动检测并提示刷新更新。</p>
        ) : canInstall ? (
          <button className="btn-red" onClick={async () => {
            deferredInstall?.prompt();
            const choice = await deferredInstall?.userChoice.catch(() => null);
            if (choice?.outcome === 'accepted') toast('安装成功，去桌面打开吧');
          }}>📲 安装 GitLook 到桌面</button>
        ) : (
          <p style={{ color: '#555b63', lineHeight: 1.8, margin: 0 }}>
            {installHint()}，桌面就会出现 GitLook 图标，点开像 App 一样用。
            <br />装好后有新版本会自动提示更新，不用重新下载。
          </p>
        )}

        <div className="me-sec">GitHub Token（可选，提高 API 限额）</div>
        <p style={{ color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.7, margin: '0 0 10px' }}>
          不填也能用（每小时约 60 次请求，搜索更少）。填自己的 Token 后限额大幅提高。
          Token 只保存在你这台设备的浏览器里，不会上传到任何服务器。
          在 GitHub 设置 → Developer settings → Personal access tokens 里生成（无需任何权限勾选）。
        </p>
        <input className="token-input" type="password" placeholder="ghp_…（留空表示不用）" value={token}
          onChange={(e) => setTokenState(e.target.value)} />
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
          <button className="btn-red" onClick={() => { setToken(token); toast(token ? 'Token 已保存到本机' : '已清除 Token'); }}>保存</button>
          <button className="btn-ghost" onClick={() => {
            Object.keys(localStorage).filter((k) => k.startsWith('gl-cache:') || k.startsWith('gb-cache:')).forEach((k) => localStorage.removeItem(k));
            toast('缓存已清理');
          }}>清理缓存</button>
        </div>

        <div className="me-sec">关于</div>
        <div className="me-row" style={{ cursor: 'default' }}><span>版本</span><span style={{ color: 'var(--muted)' }}>1.0.0 · PWA</span></div>
        <p style={{ color: 'var(--muted)', fontSize: 13, lineHeight: 1.8, marginTop: 18 }}>
          GitLook 是独立开发的开源项目浏览工具，与 GitHub 无官方关联。
          项目数据来自 GitHub 公开 API，效果图来自各项目 README，版权归原作者所有；
          标注「AI 示意图」的封面为示意生成，非项目真实截图。
        </p>
      </div>
    </div>
  );
}
