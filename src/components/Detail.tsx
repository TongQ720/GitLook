import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import {
  getRepo, getReadme, getFileText, listDir, listCommits,
  fmtNum, fmtBytes, timeAgo, RateLimitError, NotFoundError,
  type Repo, type TreeItem, type Commit,
} from '../lib/github';
import { buildGuide, buildShowcase, illustratedCover, imgChain, chainAttr, nextImgSrc, resolveImg, resolveLink, resolveSrcset, stripUrls, type Guide, type Showcase } from '../lib/showcase';
import { getSnapshotRepo, getSnapshotDetail, snapshotDate, ensureSnapshot, onSnapshotUpdate } from '../lib/snapshot';
import { store, toSaved, useStoreTick } from '../lib/store';
import ShareSheet from './ShareSheet';
import type { GoPush, GoReplace } from '../App';
import Icon from './icons';

export type DetailTab = 'main' | 'readme' | 'code' | 'activity';

interface Props {
  full: string;
  tab: DetailTab;
  filePath?: string;
  go: (hash: string) => void;
  goPush: GoPush;
  goReplace: GoReplace;
  toast: (msg: string) => void;
}

export default function Detail({ full, tab, filePath, go, goPush, goReplace, toast }: Props) {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [readme, setReadme] = useState('');
  const [readmePath, setReadmePath] = useState('README.md');
  const [branch, setBranch] = useState('main');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [share, setShare] = useState(false);
  const [, setSnapTick] = useState(0);
  // 详情主页滚动位置：进 README/源码/动态前保存，返回主页时恢复到离开处（图一），不回顶部。
  // 深链接/列表首次进详情没有保存值，仍停顶部。
  const savedMainYRef = useRef<number | null>(null);
  const restoreActiveRef = useRef(false);
  const prevTabRef = useRef<DetailTab>(tab);
  const prevFullRef = useRef(full);
  useEffect(() => { ensureSnapshot(); return onSnapshotUpdate(() => setSnapTick((n) => n + 1)); }, []);
  useStoreTick();

  useEffect(() => {
    let alive = true;
    // 深链接直达：先用内置快照渲染详情（导读立即可见），再拉最新数据覆盖；
    // GitHub 连不上时保留快照 + 离线提示，不整页报错。
    const snap = getSnapshotRepo(full);
    setRepo((prev) => snap || prev); setBranch(snap?.default_branch || 'main');
    setReadme(''); setError(''); setOffline(false);
    (async () => {
      // 仓库信息与 README 独立拉取：API 限流时 README 还能走 raw 文本，不整页空白
      const [repoRes, readmeRes] = await Promise.allSettled([getRepo(full), getReadme(full)]);
      if (!alive) return;
      if (readmeRes.status === 'fulfilled' && readmeRes.value.text) {
        setReadme(readmeRes.value.text);
        setReadmePath(readmeRes.value.path);
        setBranch(readmeRes.value.branch);
      }
      if (repoRes.status === 'fulfilled') {
        const r = repoRes.value;
        setRepo(r); setOffline(false);
        if (readmeRes.status !== 'fulfilled') setBranch(r.default_branch);
        store.pushHistory(full);
        return;
      }
      const e = repoRes.reason;
      // GitHub 明确 404：原仓库已删除，提示并同步清理收藏/喜欢（快照也不再顶）
      if (e instanceof NotFoundError) {
        const n = store.removeSaved([full]);
        setRepo(null); setOffline(false);
        setError('这个项目在 GitHub 上已经不存在了，可能已被作者删除。' +
          (n ? '已从你的收藏 / 喜欢里清理。' : ''));
        if (n) toast('已清理失效项目（原仓库已被删除）');
        return;
      }
      if (snap) { setOffline(true); return; }
      setError(e instanceof RateLimitError
        ? `GitHub API 限流了${e.resetAt ? `，约 ${new Date(e.resetAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })} 恢复` : ''}。可在「我的」里填自己的 GitHub Token 提高限额。`
        : '项目加载失败，请检查网络后重试。');
    })();
    window.scrollTo(0, 0);
    return () => { alive = false; };
  }, [full, nonce, toast]);

  // 子页/首次进详情回顶；从子页返回主页且有保存位置时不回顶，交给下面恢复
  useEffect(() => {
    if (repo && !(tab === 'main' && savedMainYRef.current != null)) window.scrollTo(0, 0);
  }, [repo, tab]);

  // tab 切换的滚动处理（layout 阶段，绘制前完成，避免先闪顶部再跳回）
  useLayoutEffect(() => {
    const prevTab = prevTabRef.current;
    const prevFull = prevFullRef.current;
    prevTabRef.current = tab;
    prevFullRef.current = full;
    if (prevFull !== full) { savedMainYRef.current = null; restoreActiveRef.current = false; return; }
    if (prevTab === 'main' && tab !== 'main') {
      // 按钮进入时已在点击瞬间保存精确位置；浏览器前进等路径在此补存
      if (savedMainYRef.current == null) savedMainYRef.current = window.scrollY;
      return;
    }
    if (prevTab === 'main' || tab !== 'main') return;
    // 子页 → 详情主页
    const y = savedMainYRef.current;
    if (y == null) { window.scrollTo(0, 0); return; } // 深链接直达子页再返回：停顶部
    let userScrolled = false;
    restoreActiveRef.current = true;
    const mark = () => { userScrolled = true; restoreActiveRef.current = false; savedMainYRef.current = null; };
    window.addEventListener('touchmove', mark, { passive: true });
    window.addEventListener('wheel', mark, { passive: true });
    window.addEventListener('keydown', mark);
    const apply = () => { if (!userScrolled) window.scrollTo(0, y); };
    apply();
    const raf = requestAnimationFrame(apply);
    // 内容异步加载（效果图/README 导读撑高）后校正几次，用户一滚动就停
    const timers = [150, 400, 900].map((ms) => window.setTimeout(apply, ms));
    const done = window.setTimeout(() => {
      restoreActiveRef.current = false;
      if (savedMainYRef.current === y) savedMainYRef.current = null;
    }, 1000);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(done);
      window.removeEventListener('touchmove', mark);
      window.removeEventListener('wheel', mark);
      window.removeEventListener('keydown', mark);
    };
  }, [tab, full]);

  // 恢复窗口内 repo/README 异步到达撑高页面时，再校正到保存位置
  useEffect(() => {
    if (tab === 'main' && restoreActiveRef.current && savedMainYRef.current != null) {
      window.scrollTo(0, savedMainYRef.current);
    }
  }, [repo, readme, tab]);

  const snapDetail = getSnapshotDetail(full);
  const guide: Guide | null = useMemo(
    () => (repo ? buildGuide(repo, readme || snapDetail?.readme_excerpt || '') : null),
    [repo, readme, snapDetail]);
  const showcase: Showcase | null = useMemo(() => {
    if (!repo) return null;
    if (!readme && snapDetail?.images.length) {
      return { images: snapDetail.images, kind: 'readme', label: '项目效果图 · 来自 README' };
    }
    const s = buildShowcase(repo, readme, branch, readmePath);
    // 离线/无 README 时用快照封面（GitHub 社交预览图）顶上，加载失败由图片 onError 兜底
    const snapCover = (repo as { cover?: string }).cover;
    if (!readme && snapCover) return { images: [snapCover], kind: 'readme', label: '项目预览图' };
    return s;
  }, [repo, readme, branch, readmePath, snapDetail]);

  if (error) return (
    <div className="page">
      <Head name={full.split('/')[1] || full} full={full} tab={tab} filePath={filePath} go={go} goReplace={goReplace} />
      <div className="state"><div className="big">😵</div>{error}<br />
        <button className="btn-red" style={{ marginTop: 14 }} onClick={() => setNonce((n) => n + 1)}>重试</button></div>
    </div>
  );
  if (!repo || !guide || !showcase) return (
    <div className="page">
      <Head name={full.split('/')[1] || full} full={full} tab={tab} filePath={filePath} go={go} goReplace={goReplace} />
      <div className="state"><div className="big">⏳</div>正在加载项目…</div>
    </div>
  );

  const cover = showcase.images[0] || `https://opengraph.githubassets.com/1/${repo.full_name}`;

  return (
    <div className="page">
      <Head name={repo.name} full={full} tab={tab} filePath={filePath} go={go} goReplace={goReplace} ghUrl={repo.html_url} />
      {offline && (
        <div className="offline-tip">
          <span>📡 先看数据快照（{snapshotDate()} 更新），导读和效果图可正常看，连上 GitHub 后自动刷新。</span>
          <button onClick={() => setNonce((n) => n + 1)}>重试刷新</button>
        </div>
      )}
      {tab === 'main' && (
        <MainView repo={repo} guide={guide} showcase={showcase} goPush={goPush} toast={toast} onShare={() => setShare(true)}
          onLeaveMain={() => { savedMainYRef.current = window.scrollY; }} />
      )}
      {tab !== 'main' && (
        <>
          <div className="subtabs">
            {([['readme', 'README'], ['code', '源码'], ['activity', '动态']] as Array<[DetailTab, string]>).map(([t, label]) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => goReplace(`#/repo/${full}/${t}`)}>{label}</button>
            ))}
          </div>
          {tab === 'readme' && (
            <ReadmeView repo={repo} branch={branch} initialText={readme || snapDetail?.readme_excerpt || ''} initialPath={readmePath} filePath={filePath} go={go} toast={toast} offline={offline} excerptOnly={!readme && !!snapDetail?.readme_excerpt} />
          )}
          {tab === 'code' && <CodeView repo={repo} filePath={filePath} goPush={goPush} goReplace={goReplace} toast={toast} />}
          {tab === 'activity' && <ActivityView repo={repo} />}
        </>
      )}
      {share && <ShareSheet repo={repo} guide={guide} cover={cover} onClose={() => setShare(false)} toast={toast} />}
    </div>
  );
}

function Head({ name, full, tab, filePath, go, goReplace, ghUrl }: {
  name: string; full: string; tab: DetailTab; filePath?: string;
  go: (h: string) => void; goReplace: GoReplace; ghUrl?: string;
}) {
  const onBack = () => {
    const depth = (history.state as { glDepth?: number } | null)?.glDepth;
    // 源码文件层：先回上一级目录（保留原逻辑）
    if (tab === 'code' && filePath) {
      if (depth && depth >= 2) history.back();
      else goReplace(`#/repo/${full}/code`, null);
      return;
    }
    // README/源码/动态子页：一次退回详情主页，不逐个页签倒退
    if (tab !== 'main') {
      if (depth && depth >= 1) history.go(-depth);
      else goReplace(`#/repo/${full}`, null); // 深链接直达子页：替换为详情主页
      return;
    }
    if (history.length > 1) history.back();
    else go('#/');
  };
  return (
    <div className="detail-head">
      <button className="back" onClick={onBack}>←</button>
      <span className="name">{name}</span>
      {ghUrl && <a className="gh-pill" href={ghUrl} target="_blank" rel="noreferrer">在 GitHub 打开 ↗</a>}
    </div>
  );
}

function MainView({ repo, guide, showcase, goPush, toast, onShare, onLeaveMain }: {
  repo: Repo; guide: Guide; showcase: Showcase;
  goPush: GoPush; toast: (m: string) => void; onShare: () => void;
  onLeaveMain: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [failedImgs, setFailedImgs] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [note, setNote] = useState(store.getNote(repo.full_name));
  const trackRef = useRef<HTMLDivElement>(null);
  useStoreTick();

  const fav = store.has('favorites', repo.full_name);
  const liked = store.has('likes', repo.full_name);
  const following = store.follows.includes(repo.owner.login);

  const aliveImgs = showcase.images.filter((src) => !failedImgs[src]);
  const fallbackCover = aliveImgs.length === 0 ? illustratedCover(repo) : null;
  const shownImgs = aliveImgs.length ? aliveImgs : (fallbackCover ? [fallbackCover] : []);

  return (
    <>
      {shownImgs.length > 0 && (
        <div className="showcase">
          <div className="track" ref={trackRef} onScroll={() => {
            const el = trackRef.current;
            if (el) setIdx(Math.round(el.scrollLeft / el.clientWidth));
          }}>
            {shownImgs.map((src, i) => (
              <div className="slide" key={src} onClick={() => setLightbox(src)}>
                {/* 同图模糊放大填充背景，前景完整显示不裁切（替代黑边/cover 裁字） */}
                <img className="slide-bg" src={src} alt="" aria-hidden loading={i ? 'lazy' : 'eager'} />
                <img className="slide-fg" src={src} alt="项目效果图" loading={i ? 'lazy' : 'eager'}
                  data-chain={chainAttr(src)}
                  onError={(e) => { if (!nextImgSrc(e.target as HTMLImageElement)) setFailedImgs((f) => ({ ...f, [src]: true })); }} />
              </div>
            ))}
          </div>
          {shownImgs.length > 1 && <span className="dots">{idx + 1} / {shownImgs.length}</span>}
          {shownImgs.length > 1 && (
            <>
              <button className="showcase-arrow prev" aria-label="上一张" disabled={idx <= 0}
                onClick={() => trackRef.current?.scrollTo({ left: (idx - 1) * trackRef.current.clientWidth, behavior: 'smooth' })}>
                <Icon name="chevL" size={22} />
              </button>
              <button className="showcase-arrow next" aria-label="下一张" disabled={idx >= shownImgs.length - 1}
                onClick={() => trackRef.current?.scrollTo({ left: (idx + 1) * trackRef.current.clientWidth, behavior: 'smooth' })}>
                <Icon name="chevR" size={22} />
              </button>
            </>
          )}
        </div>
      )}
      {shownImgs.length > 0 && (
        <div className="showcase-caption">
          <span>{aliveImgs.length ? showcase.label : 'AI 示意图 · 非真实截图'}</span>
        </div>
      )}
      <div className="detail-body">
        <h1>{guide.title}</h1>
        <p className="guide-one">{guide.one}</p>
        {guide.features.length > 0 && (
          <ul className="guide-feats">{guide.features.map((f, i) => <li key={i}>{f}</li>)}</ul>
        )}
        <p className="guide-aud"><b>适合谁：</b>{guide.audience}</p>
        <div className="guide-src">
          {guide.source === 'curated'
            ? '中文导读由 AI 基于 README 精简生成，完整原文不删减：'
            : '中文导读 · 基于 README 整理（精简版，完整内容见下方 README）'}
        </div>
        <button className="readme-link" onClick={() => { onLeaveMain(); goPush(`#/repo/${repo.full_name}/readme`, 1); }}>阅读完整 README <span aria-hidden="true">→</span></button>
        {stripUrls(repo.description || '') && (
          <blockquote className="repo-desc">{stripUrls(repo.description || '')}</blockquote>
        )}

        <div className="tags">
          <span className="hot">开源项目</span>
          {(repo.topics || []).slice(0, 8).map((t) => <span key={t}>{t}</span>)}
        </div>

        <div className="author-row">
          <a href={repo.owner.html_url} target="_blank" rel="noreferrer" title="打开作者 GitHub 主页核对身份">
            <img src={repo.owner.avatar_url} alt={repo.owner.login} data-chain={chainAttr(repo.owner.avatar_url)} onError={(e) => nextImgSrc(e.target as HTMLImageElement)} />
          </a>
          <a href={repo.owner.html_url} target="_blank" rel="noreferrer">{repo.owner.login}</a>
          <span style={{ color: 'var(--muted)' }}>· {timeAgo(repo.pushed_at)}</span>
          <button className={`follow ${following ? 'on' : ''}`} onClick={() => {
            const on = store.toggleFollow(repo.owner.login);
            toast(on ? `已关注 ${repo.owner.login}，新项目会出现在「关注」` : '已取消关注');
          }}>{following ? '已关注' : '关注作者'}</button>
        </div>

        <div className="facts">
          {repo.language && <span>语言 <b>{repo.language}</b></span>}
          {repo.license?.spdx_id && <span>⚖ {repo.license.spdx_id}</span>}
          <span>⑂ Fork {fmtNum(repo.forks_count)}</span>
          <span>Issues {fmtNum(repo.open_issues_count)}</span>
        </div>

        <div className="star-bar"><span>⭐ GitHub Star</span><span>{repo.stargazers_count.toLocaleString()}</span></div>

        <div className="detail-cta">
          <button className="cta-blue" onClick={() => { onLeaveMain(); goPush(`#/repo/${repo.full_name}/code`, 1); }}>浏览源码与动态</button>
          <button className="cta-white" onClick={() => { onLeaveMain(); goPush(`#/repo/${repo.full_name}/readme`, 1); }}>阅读 README</button>
          <button className="cta-ghost" onClick={async () => {
            try { await navigator.clipboard.writeText(`git clone https://github.com/${repo.full_name}.git`); toast('克隆命令已复制'); }
            catch { toast('复制失败'); }
          }}>⧉ 复制 git clone 命令</button>
          <a className="cta-ghost" href={repo.html_url} target="_blank" rel="noreferrer">↗ 跳转 GitHub 原仓库</a>
        </div>
      </div>

      <div className="detail-actions">
        <label className="note-wrap">
          <Icon name="comment" size={19} />
          <input className="note-input" placeholder="写点笔记…" value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => { store.setNote(repo.full_name, note.trim()); if (note.trim()) toast('笔记已保存到本机'); }} />
        </label>
        <button className={`act ${liked ? 'on' : ''}`} onClick={() => {
          const on = store.toggle('likes', toSaved(repo));
          toast(on ? '已喜欢' : '已取消喜欢');
        }}><span className="ic"><Icon name="heart" size={23} filled={liked} /></span>喜欢</button>
        <button className={`act ${fav ? 'on' : ''}`} onClick={() => {
          const on = store.toggle('favorites', toSaved(repo));
          toast(on ? '已收藏' : '已取消收藏');
        }}><span className="ic"><Icon name="bookmark" size={23} filled={fav} /></span>收藏</button>
        <button className="act" onClick={onShare}><span className="ic"><Icon name="share" size={23} /></span>分享</button>
      </div>

      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          <button className="close">✕</button>
          <img src={lightbox} alt="效果图大图" />
        </div>
      )}
    </>
  );
}

// 识别多语言 README 链接簇：当前语言黑胶囊、可切换语言灰下划线，上方加提示胶囊
function markLanguageRow(doc: Document, curPath: string) {
  const isLangLink = (a: Element) => {
    const href = decodeURIComponent(a.getAttribute('href') || '').split('#')[0];
    return /(^|\/)readme([._-][\w-]+)?\.md$/i.test(href);
  };
  let best: Element | null = null;
  doc.querySelectorAll('p, sub, div, li, center').forEach((el) => {
    const links = Array.from(el.querySelectorAll('a[href]')).filter(isLangLink);
    if (links.length < 3) return;
    // 取最内层容器，避免把整页大 div 误判
    const inner = Array.from(el.children).some(
      (c) => Array.from(c.querySelectorAll('a[href]')).filter(isLangLink).length >= 3);
    if (!inner) best = el;
  });
  if (!best) return;
  const row = best as Element;
  row.classList.add('lang-row');
  Array.from(row.querySelectorAll('a[href]')).filter(isLangLink).forEach((a) => {
    const href = decodeURIComponent(a.getAttribute('href') || '').split('#')[0];
    if (href.endsWith('/' + curPath) || href === curPath) {
      const span = doc.createElement('span');
      span.className = 'lang-current';
      span.textContent = a.textContent;
      a.replaceWith(span);
    } else {
      a.classList.add('lang-link');
    }
  });
  // 当前语言常写成加粗纯文本（如 **English**），换成黑胶囊
  row.querySelectorAll('strong, b').forEach((s) => {
    if (s.querySelector('a') || (s.textContent || '').trim().length > 30) return;
    const span = doc.createElement('span');
    span.className = 'lang-current';
    span.textContent = s.textContent;
    s.replaceWith(span);
  });
  const hint = doc.createElement('div');
  hint.className = 'lang-hint';
  hint.textContent = '这里可以更换语言 👇';
  const anchor = row.closest('p') || row;
  anchor.parentNode?.insertBefore(hint, anchor);
}

// ---------- README（完整原文，多语言/文档链接应用内切换） ----------
function ReadmeView({ repo, branch, initialText, initialPath, filePath, go, toast, offline, excerptOnly }: {
  repo: Repo; branch: string; initialText: string; initialPath: string;
  filePath?: string; go: (h: string) => void; toast: (m: string) => void; offline?: boolean; excerptOnly?: boolean;
}) {
  const [stack, setStack] = useState<Array<{ path: string; text: string }>>(
    () => [{ path: initialPath, text: initialText }]);
  const [loading, setLoading] = useState(false);
  const cur = stack[stack.length - 1];

  useEffect(() => {
    if (initialText && stack.length === 1 && !stack[0].text) {
      setStack([{ path: initialPath, text: initialText }]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialText]);

  useEffect(() => {
    if (!filePath || filePath === cur.path) return;
    let alive = true;
    setLoading(true);
    getFileText(repo.full_name, filePath)
      .then((text) => { if (alive) setStack((s) => [...s, { path: filePath, text }]); })
      .catch(() => toast('该文档加载失败'))
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  const openInternal = useCallback(async (target: string) => {
    const clean = target.split('#')[0];
    if (!clean) return;
    const baseDir = cur.path.includes('/') ? cur.path.slice(0, cur.path.lastIndexOf('/')) : '';
    const joined = clean.startsWith('/') ? clean.slice(1) : (baseDir ? `${baseDir}/${clean}` : clean);
    const parts: string[] = [];
    for (const p of joined.split('/')) {
      if (p === '..') parts.pop();
      else if (p !== '.') parts.push(p);
    }
    const path = parts.join('/');
    setLoading(true);
    try {
      const text = await getFileText(repo.full_name, path);
      setStack((s) => [...s, { path, text }]);
      window.scrollTo(0, 0);
    } catch {
      toast('该文档加载失败，已为你保留当前页');
    } finally { setLoading(false); }
  }, [cur.path, repo.full_name, toast]);

  const mdRef = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    if (!cur.text) return '';
    const baseDir = cur.path.includes('/') ? cur.path.slice(0, cur.path.lastIndexOf('/')) : '';
    const raw = marked.parse(cur.text, { async: false }) as string;
    const clean = DOMPurify.sanitize(raw, {
      ADD_TAGS: ['picture', 'source'],
      ADD_ATTR: ['target', 'srcset', 'media', 'data-chain', 'loading', 'referrerpolicy'],
    });
    // 统一改写相对地址：Markdown img / HTML img / srcset / picture source / 相对链接
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    doc.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('src');
      if (src) {
        const abs = resolveImg(src, repo.full_name, branch, baseDir);
        img.setAttribute('src', abs);
        img.setAttribute('data-chain', imgChain(abs).join('\n'));
      }
      const ss = img.getAttribute('srcset');
      if (ss) img.setAttribute('srcset', resolveSrcset(ss, repo.full_name, branch, baseDir));
      img.setAttribute('loading', 'lazy');
      img.setAttribute('referrerpolicy', 'no-referrer');
    });
    doc.querySelectorAll('source[srcset]').forEach((el) => {
      el.setAttribute('srcset', resolveSrcset(el.getAttribute('srcset') || '', repo.full_name, branch, baseDir));
    });
    doc.querySelectorAll('a[href]').forEach((a) => {
      a.setAttribute('href', resolveLink(a.getAttribute('href') || '', repo.full_name, branch, baseDir));
    });
    markLanguageRow(doc, cur.path);
    return doc.body.innerHTML;
  }, [cur, repo.full_name, branch]);

  // 图片加载失败：自动换备用域名重试一次
  useEffect(() => {
    const root = mdRef.current;
    if (!root) return;
    const onErr = (e: Event) => {
      const img = e.target as HTMLImageElement;
      if (img.tagName === 'IMG' && nextImgSrc(img)) {
        // 已推进兜底链（jsDelivr / ghproxy / github raw）
      } else if (img.tagName === 'IMG' && img.alt && (img.closest('a') || /shields\.io|badge/i.test(img.src))) {
        // 徽章图加载失败：用 alt 文字做成按钮样式，不露破图
        const span = document.createElement('span');
        span.className = 'badge-fallback';
        span.textContent = img.alt;
        img.replaceWith(span);
      }
    };
    root.addEventListener('error', onErr, true);
    return () => root.removeEventListener('error', onErr, true);
  }, [html]);

  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      e.preventDefault();
      const id = decodeURIComponent(href.slice(1));
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    // 仓库内 .md 链接（含多语言 README）应用内打开
    const ghBlob = href.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/[^/]+\/(.+\.md)(#.*)?$/i);
    if (ghBlob && ghBlob[1].toLowerCase() === repo.full_name.toLowerCase()) {
      e.preventDefault(); openInternal('/' + ghBlob[2]); return;
    }
    if (/\.md(#.*)?$/i.test(href) && !/^https?:\/\//i.test(href)) {
      e.preventDefault(); openInternal(href); return;
    }
    if (/^https?:\/\//i.test(href)) {
      e.preventDefault();
      window.open(href, '_blank', 'noopener');
    }
  };

  if (!cur.text && !loading) return (
    <div className="empty-note">{offline
      ? '当前连不上 GitHub，README 暂时加载不了；先看详情页的中文导读，网络恢复后点上方「重试刷新」。'
      : '这个项目没有 README。'}</div>
  );
  return (
    <>
      <div className="readme-meta">
        {stack.length > 1 ? (
          <>当前文件 {cur.path} · <button style={{ color: 'var(--red)', fontWeight: 600 }}
            onClick={() => setStack((s) => s.slice(0, -1))}>返回上一版</button></>
        ) : excerptOnly ? (
          <>README 摘要（快照数据，连上 GitHub 后显示完整原文）</>
        ) : (
          <>README 完整原文 · 共 {cur.text.length.toLocaleString()} 字，未精简</>
        )}
        {loading && ' · 加载中…'}
      </div>
      <div className="markdown" ref={mdRef} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
    </>
  );
}

// ---------- 源码 ----------
function CodeView({ repo, filePath, goPush, goReplace, toast }: {
  repo: Repo; filePath?: string; goPush: GoPush; goReplace: GoReplace; toast: (m: string) => void;
}) {
  const depth = (history.state as { glDepth?: number } | null)?.glDepth;
  const [dir, setDir] = useState('');
  const [items, setItems] = useState<TreeItem[] | null>(null);
  const [fileText, setFileText] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setItems(null); setError('');
    listDir(repo.full_name, dir)
      .then((d) => { if (alive) setItems(d); })
      .catch(() => { if (alive) setError('目录加载失败（可能触发 API 限流）'); });
    return () => { alive = false; };
  }, [repo.full_name, dir]);

  useEffect(() => {
    if (!filePath) { setFileText(null); return; }
    let alive = true;
    getFileText(repo.full_name, filePath)
      .then((t) => { if (alive) setFileText(t.slice(0, 200_000)); })
      .catch(() => toast('文件加载失败'));
    return () => { alive = false; };
  }, [filePath, repo.full_name, toast]);

  if (filePath && fileText != null) {
    const isMd = /\.md$/i.test(filePath);
    return (
      <div className="file-view">
        <div className="readme-meta" style={{ padding: '0 0 10px' }}>
          {filePath} · <button style={{ color: 'var(--red)', fontWeight: 600 }}
            onClick={() => (depth && depth >= 2 ? history.back() : goReplace(`#/repo/${repo.full_name}/code`, null))}>返回目录</button>
          {isMd && <> · <button style={{ color: 'var(--red)', fontWeight: 600 }}
            onClick={() => goPush(`#/repo/${repo.full_name}/readme?path=${encodeURIComponent(filePath)}`, (depth ?? 1) + 1)}>渲染阅读</button></>}
        </div>
        <pre>{fileText}</pre>
      </div>
    );
  }

  return (
    <div style={{ paddingBottom: 110 }}>
      <div className="readme-meta">
        {dir ? (
          <><button style={{ color: 'var(--red)', fontWeight: 600 }}
            onClick={() => setDir(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '')}>← 上一级</button>
            {' '}/ {dir}</>
        ) : `根目录 · ${repo.default_branch} 分支`}
      </div>
      {error && <div className="empty-note">{error}</div>}
      {!items && !error && <div className="state">加载目录中…</div>}
      {items?.map((it) => (
        <button key={it.path} className="file-row" onClick={() => {
          if (it.type === 'dir') setDir(it.path);
          else goPush(`#/repo/${repo.full_name}/code?path=${encodeURIComponent(it.path)}`, (depth ?? 1) + 1);
        }}>
          <span>{it.type === 'dir' ? '📁' : '📄'}</span>
          <span>{it.name}</span>
          <span className="sz">{it.type === 'file' ? fmtBytes(it.size) : '›'}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- 动态 ----------
function ActivityView({ repo }: { repo: Repo }) {
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    listCommits(repo.full_name)
      .then((c) => { if (alive) setCommits(c); })
      .catch(() => { if (alive) setError('动态加载失败（可能触发 API 限流）'); });
    return () => { alive = false; };
  }, [repo.full_name]);
  if (error) return <div className="empty-note">{error}</div>;
  if (!commits) return <div className="state">加载动态中…</div>;
  return (
    <div style={{ paddingBottom: 110 }}>
      <div className="readme-meta">最近提交</div>
      {commits.map((c) => (
        <div className="commit" key={c.sha}>
          <div className="msg">{c.message}</div>
          <div className="sub">{c.author} · {c.date ? new Date(c.date).toLocaleDateString('zh-CN') : ''} · {c.sha}</div>
        </div>
      ))}
    </div>
  );
}
