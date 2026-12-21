// 内置精选快照：GitHub API 连不上时（如微信内置浏览器）的离线兜底。
// 数据由真实 GitHub API 拉取生成（src/data/snapshot.json），含中文导读对应的精选项目。
import snapshot from '../data/snapshot.json';
import type { Repo } from './github';
import { getCurated } from './showcase';

export interface SnapshotRepo extends Repo {
  cover: string;
  channel: string;
}

export const SNAPSHOT_DATE: string = (snapshot as { generated_at: string }).generated_at;
export const SNAPSHOT_REPOS: SnapshotRepo[] = (snapshot as { repos: SnapshotRepo[] }).repos;

const byFull = new Map(SNAPSHOT_REPOS.map((r) => [r.full_name.toLowerCase(), r]));
export const getSnapshotRepo = (full: string): SnapshotRepo | null =>
  byFull.get(full.toLowerCase()) || null;

/** 首页频道兜底：推荐=全部按 Star；其他频道优先该频道，不足时用热门补齐 */
export function snapshotByChannel(channel: string, latest = false): SnapshotRepo[] {
  const sort = (a: SnapshotRepo, b: SnapshotRepo) =>
    latest ? b.pushed_at.localeCompare(a.pushed_at) : b.stargazers_count - a.stargazers_count;
  if (channel === '推荐') return [...SNAPSHOT_REPOS].sort(sort);
  const inChannel = SNAPSHOT_REPOS.filter((r) => r.channel === channel).sort(sort);
  const rest = SNAPSHOT_REPOS.filter((r) => r.channel !== channel).sort(sort);
  return [...inChannel, ...rest];
}

/** 热榜兜底：快照无涨星数据，统一按 Star 排序 */
export const snapshotHot = (): SnapshotRepo[] =>
  [...SNAPSHOT_REPOS].sort((a, b) => b.stargazers_count - a.stargazers_count);

/** 搜索兜底：在快照里按名称/简介/中文导读/topics/语言匹配 */
export function snapshotSearch(query: string, lang = '全部'): SnapshotRepo[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  return SNAPSHOT_REPOS.filter((r) => {
    if (lang !== '全部' && r.language !== lang) return false;
    if (!words.length) return true;
    const c = getCurated(r.full_name);
    const hay = [r.full_name, r.name, r.description || '', (r.topics || []).join(' '),
      r.language || '', c?.title || '', c?.one || '', c?.channel || '', r.channel]
      .join(' ').toLowerCase();
    return words.some((w) => hay.includes(w)) || hay.includes(q);
  }).sort((a, b) => b.stargazers_count - a.stargazers_count);
}

/** 关注兜底：只留关注作者的快照项目 */
export const snapshotByOwners = (owners: string[]): SnapshotRepo[] =>
  SNAPSHOT_REPOS.filter((r) => owners.includes(r.owner.login));
