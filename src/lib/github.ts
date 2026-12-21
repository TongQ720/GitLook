// GitHub REST 公开 API 浏览器直连：缓存、限流兜底、可选 Token。
export interface Repo {
  id: number;
  full_name: string;
  name: string;
  owner: { login: string; avatar_url: string; html_url: string };
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  language: string | null;
  topics?: string[];
  license?: { spdx_id: string } | null;
  html_url: string;
  homepage?: string | null;
  default_branch: string;
  updated_at: string;
  pushed_at: string;
  created_at: string;
}

const API = 'https://api.github.com';
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 5 * 60 * 1000;

export function getToken(): string {
  return localStorage.getItem('gl-token') || localStorage.getItem('gb-token') || '';
}
export function setToken(t: string) {
  if (t) localStorage.setItem('gl-token', t.trim());
  else localStorage.removeItem('gl-token'); localStorage.removeItem('gb-token');
}

export class RateLimitError extends Error {
  resetAt: number;
  constructor(resetAt: number) {
    super('GitHub API 限流');
    this.resetAt = resetAt;
  }
}

async function request<T>(path: string, opts: { raw?: boolean; ttl?: number } = {}): Promise<T> {
  const key = path + (opts.raw ? '|raw' : '');
  const ttl = opts.ttl ?? TTL;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  // localStorage 二级缓存（限流兜底）
  const lsKey = 'gl-cache:' + key;
  const headers: Record<string, string> = {
    Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    // 9 秒超时：微信内置浏览器等环境连不上 GitHub 时快速走快照兜底，不长时间白屏
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      res = await fetch(API + path, { headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    const saved = readLs(lsKey);
    if (saved) return saved as T;
    throw e;
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || res.status === 429) {
      const saved = readLs(lsKey);
      if (saved) return saved as T;
      const reset = Number(res.headers.get('x-ratelimit-reset') || 0) * 1000;
      throw new RateLimitError(reset);
    }
  }
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  const data = opts.raw ? ((await res.text()) as unknown) : await res.json();
  cache.set(key, { at: Date.now(), data });
  try {
    const s = JSON.stringify(data);
    if (s.length < 400_000) localStorage.setItem(lsKey, JSON.stringify({ at: Date.now(), data }));
  } catch { /* 配额满则忽略 */ }
  return data as T;
}

function readLs(key: string): unknown | null {
  try {
    const raw = localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^gl-cache:/, 'gb-cache:'));
    if (!raw) return null;
    return JSON.parse(raw).data;
  } catch {
    return null;
  }
}

export interface SearchResult { items: Repo[]; total: number }

export async function searchRepos(q: string, sort: 'stars' | 'updated' = 'stars', page = 1, perPage = 30): Promise<SearchResult> {
  const path = `/search/repositories?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=${perPage}&page=${page}`;
  const data = await request<{ items: Repo[]; total_count: number }>(path, { ttl: 3 * 60 * 1000 });
  return { items: data.items || [], total: data.total_count || 0 };
}

export const getRepo = (full: string) => request<Repo>(`/repos/${full}`, { ttl: 10 * 60 * 1000 });

export async function getReadme(full: string): Promise<{ text: string; path: string; branch: string }> {
  const meta = await request<{ path: string; download_url: string }>(`/repos/${full}/readme`, { ttl: 10 * 60 * 1000 });
  const text = await request<string>(`/repos/${full}/readme`, { raw: true, ttl: 10 * 60 * 1000 });
  const repo = await getRepo(full).catch(() => null);
  return { text, path: meta.path || 'README.md', branch: repo?.default_branch || 'main' };
}

/** 读取仓库内任意文件原文（多语言 README / 文档链接应用内打开） */
export async function getFileText(full: string, path: string): Promise<string> {
  const clean = path.replace(/^\.\//, '').replace(/^\//, '');
  return request<string>(`/repos/${full}/contents/${clean.split('/').map(encodeURIComponent).join('/')}`, { raw: true, ttl: 10 * 60 * 1000 });
}

export interface TreeItem { name: string; path: string; type: 'file' | 'dir'; size?: number }
export async function listDir(full: string, path = ''): Promise<TreeItem[]> {
  const data = await request<Array<{ name: string; path: string; type: string; size?: number }>>(
    `/repos/${full}/contents/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`,
    { ttl: 10 * 60 * 1000 },
  );
  const items = (Array.isArray(data) ? data : []).map((d) => ({
    name: d.name, path: d.path, type: (d.type === 'dir' ? 'dir' : 'file') as 'file' | 'dir', size: d.size,
  }));
  return items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
}

export interface Commit { sha: string; message: string; author: string; date: string; url: string }
export async function listCommits(full: string): Promise<Commit[]> {
  const data = await request<Array<any>>(`/repos/${full}/commits?per_page=20`, { ttl: 5 * 60 * 1000 });
  return (data || []).map((c) => ({
    sha: (c.sha || '').slice(0, 7),
    message: (c.commit?.message || '').split('\n')[0],
    author: c.author?.login || c.commit?.author?.name || '未知',
    date: c.commit?.author?.date || '',
    url: c.html_url || '',
  }));
}

// ---------- 频道与热榜查询 ----------
export const CHANNELS: Array<{ name: string; q: string }> = [
  { name: '推荐', q: 'stars:>5000' },
  { name: 'AI', q: 'topic:ai stars:>1000' },
  { name: '效率', q: 'topic:productivity stars:>500' },
  { name: '苹果', q: 'topic:macos stars:>500' },
  { name: '设计', q: 'topic:design stars:>500' },
  { name: '影音', q: 'topic:video stars:>500' },
  { name: '硬件', q: 'topic:iot stars:>300' },
  { name: '开发', q: 'topic:developer-tools stars:>1000' },
];

export function trendingQuery(days: number | 'all' | 'new'): { q: string; sort: 'stars' | 'updated' } {
  if (days === 'all') return { q: 'stars:>10000', sort: 'stars' };
  if (days === 'new') return { q: 'stars:>100', sort: 'updated' };
  const d = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  return { q: `created:>${d} stars:>50`, sort: 'stars' };
}

// 中文关键词 → 英文检索词（无服务端翻译时的本地词典）
const ZH_MAP: Record<string, string> = {
  传文件: 'file transfer', 文件传输: 'file transfer', 下载: 'downloader', 视频下载: 'video downloader',
  相册: 'photo gallery backup', 照片: 'photos', 笔记: 'notes', 画图: 'drawing whiteboard', 白板: 'whiteboard',
  聊天: 'chat', 机器人: 'bot', 翻译: 'translation', 音乐: 'music player', 播放器: 'player',
  博客: 'blog', 记账: 'finance accounting', 密码: 'password manager', 截图: 'screenshot',
  录屏: 'screen recorder', 直播: 'streaming obs', 游戏: 'game engine', 智能家居: 'home automation',
  天气: 'weather', 地图: 'maps', 浏览器: 'browser', 编辑器: 'editor', 终端: 'terminal',
  数据库: 'database', 爬虫: 'crawler scraper', 大模型: 'llm', 语音: 'speech recognition',
  识别: 'recognition ocr', 二维码: 'qrcode', 压缩: 'compression', 备份: 'backup',
};

export function translateQuery(input: string): string {
  let q = input.trim();
  for (const [zh, en] of Object.entries(ZH_MAP)) {
    if (q.includes(zh)) q = q.replaceAll(zh, en);
  }
  // 残余中文去掉，避免 GitHub 搜索无结果
  q = q.replace(/[一-鿿]+/g, ' ').replace(/\s+/g, ' ').trim();
  return q || input.trim();
}

export const fmtNum = (n: number): string =>
  n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n);

export const fmtBytes = (n?: number): string => {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

export const timeAgo = (iso: string): string => {
  const diff = Date.now() - new Date(iso).getTime();
  const d = Math.floor(diff / 86400_000);
  if (d <= 0) return '今天更新';
  if (d === 1) return '昨天更新';
  if (d < 30) return `${d} 天前更新`;
  if (d < 365) return `${Math.floor(d / 30)} 个月前更新`;
  return `${Math.floor(d / 365)} 年前更新`;
};
