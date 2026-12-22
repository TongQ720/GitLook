// 数据快照：同域名 public/data/snapshot.json（Actions 每小时更新），
// 前端快照优先秒开、GitHub API 增强刷新；连不上 GitHub 时无感用快照。
// 打包内置的 src/data/snapshot.json 是最后兜底（快照文件也拉不到时）。
import bundled from '../data/snapshot.json';
import type { Repo } from './github';
import { getCurated } from './showcase';

export interface SnapshotRepo extends Repo {
  cover: string;
  channel?: string;
}
export interface SnapshotDetail {
  images: string[];
  readme_excerpt: string;
  readme_path: string;
  branch: string;
}
interface SnapshotData {
  generated_at: string;
  channels?: Record<string, string[]>;
  hot?: Record<string, string[]>;
  repos: SnapshotRepo[];
  details?: Record<string, SnapshotDetail>;
}

let remote: SnapshotData | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function onSnapshotUpdate(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** 拉同域名快照（只拉一次）；成功后通知订阅者重渲染 */
export function ensureSnapshot(): Promise<void> {
  if (remote) return Promise.resolve();
  if (!loading) {
    loading = fetch(`${import.meta.env.BASE_URL}data/snapshot.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: SnapshotData) => {
        if (d && Array.isArray(d.repos) && d.repos.length) {
          remote = d;
          listeners.forEach((cb) => cb());
        }
      })
      .catch(() => { /* 拉不到就用打包兜底，不报错 */ })
      .finally(() => { loading = null; });
  }
  return loading;
}

const data = (): SnapshotData => remote || (bundled as unknown as SnapshotData);
export const snapshotDate = (): string => {
  const g = data().generated_at || '';
  return g.includes('T') ? g.slice(0, 16).replace('T', ' ') : g;
};
export const SNAPSHOT_DATE: string = (bundled as { generated_at: string }).generated_at;
export const snapshotRepos = (): SnapshotRepo[] => data().repos || [];
export const SNAPSHOT_REPOS: SnapshotRepo[] = (bundled as unknown as SnapshotData).repos;

const byFull = () => new Map(snapshotRepos().map((r) => [r.full_name.toLowerCase(), r]));
export const getSnapshotRepo = (full: string): SnapshotRepo | null =>
  byFull().get(full.toLowerCase()) || null;
export const getSnapshotDetail = (full: string): SnapshotDetail | null =>
  data().details?.[full.toLowerCase()] || null;

const pick = (fulls: string[] | undefined): SnapshotRepo[] => {
  const map = byFull();
  return (fulls || []).map((f) => map.get(f.toLowerCase())).filter(Boolean) as SnapshotRepo[];
};

/** 首页频道：快照有该频道榜单直接用；latest 按更新时间重排；没有则频道过滤+热门补齐 */
export function snapshotByChannel(channel: string, latest = false): SnapshotRepo[] {
  const sort = (a: SnapshotRepo, b: SnapshotRepo) =>
    latest ? b.pushed_at.localeCompare(a.pushed_at) : b.stargazers_count - a.stargazers_count;
  const listed = pick(data().channels?.[channel]);
  if (listed.length >= 10) return latest ? [...listed].sort(sort) : listed;
  const repos = snapshotRepos();
  if (channel === '推荐') return [...repos].sort(sort);
  const inChannel = repos.filter((r) => r.channel === channel).sort(sort);
  const rest = repos.filter((r) => r.channel !== channel).sort(sort);
  return [...inChannel, ...rest];
}

/** 热榜：快照榜单优先，缺档时按 Star 排序兜底 */
export function snapshotHot(range: 'all' | 1 | 3 | 7 | 'new' = 'all'): SnapshotRepo[] {
  const listed = pick(data().hot?.[String(range)]);
  if (listed.length >= 10) return listed;
  const repos = snapshotRepos();
  if (range === 'new') return [...repos].sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));
  return [...repos].sort((a, b) => b.stargazers_count - a.stargazers_count);
}

/** 搜索兜底：在快照里按名称/简介/中文导读/topics/语言匹配 */
export function snapshotSearch(query: string, lang = '全部'): SnapshotRepo[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  return snapshotRepos().filter((r) => {
    if (lang !== '全部' && r.language !== lang) return false;
    if (!words.length) return true;
    const c = getCurated(r.full_name);
    const hay = [r.full_name, r.name, r.description || '', (r.topics || []).join(' '),
      r.language || '', c?.title || '', c?.one || '', c?.channel || '', r.channel || '']
      .join(' ').toLowerCase();
    return words.some((w) => hay.includes(w)) || hay.includes(q);
  }).sort((a, b) => {
    // 作者名精确匹配优先（离线快照搜作者也能出他的项目）
    const ea = a.owner.login.toLowerCase() === q.replace(/^@/, '') ? 0 : 1;
    const eb = b.owner.login.toLowerCase() === q.replace(/^@/, '') ? 0 : 1;
    return ea - eb || b.stargazers_count - a.stargazers_count;
  });
}

/** 关注兜底：只留关注作者的快照项目 */
export const snapshotByOwners = (owners: string[]): SnapshotRepo[] =>
  snapshotRepos().filter((r) => owners.includes(r.owner.login));
