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

export class NotFoundError extends Error {
  constructor(path: string) { super(`GitHub 404: ${path}`); }
}

export class RateLimitError extends Error {
  resetAt: number;
  constructor(resetAt: number) {
    super('GitHub API 限流');
    this.resetAt = resetAt;
  }
}

/** base64（GitHub contents API 返回，含换行）→ UTF-8 文本，中文不乱码 */
export function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

interface ContentsPayload {
  content?: string;
  encoding?: string;
  download_url?: string | null;
  path?: string;
}

/**
 * 把 contents API 的返回归一成文件原文：
 * - 对象且 encoding=base64 → 解码 content
 * - 字符串但其实是 JSON 包装（raw 媒体类型未被服务端 honour 时会返回
 *   {"name":...,"content":"<base64>"}）→ 解析后解码，绝不把 JSON 当正文
 * - 普通文本 → 原样返回
 * 无法识别的 JSON 包装返回 null，交给调用方走下一条兜底链。
 */
export function normalizeFileText(data: unknown): string | null {
  if (data && typeof data === 'object') {
    const d = data as ContentsPayload;
    if (typeof d.content === 'string' && d.content) {
      return d.encoding === 'base64' ? decodeBase64Utf8(d.content) : d.content;
    }
    return null;
  }
  if (typeof data !== 'string') return null;
  const trimmed = data.trimStart();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(data) as ContentsPayload & { message?: string };
      if (parsed && (typeof parsed.content === 'string' || 'download_url' in parsed || 'encoding' in parsed)) {
        return normalizeFileText(parsed);
      }
      // API 错误 JSON（如限流 message）不是正文
      if (parsed && typeof parsed.message === 'string') return null;
    } catch { /* 不是 JSON，是以 { 开头的正常文本（如代码文件），原样返回 */ }
  }
  return data;
}

/** 直接拉 raw 文本（download_url / raw.githubusercontent.com），带超时 */
async function fetchRawText(url: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`raw ${res.status}`);
    const text = await res.text();
    const normalized = normalizeFileText(text);
    if (normalized == null) throw new Error('raw 返回了非正文内容');
    return normalized;
  } finally {
    clearTimeout(timer);
  }
}

async function request<T>(path: string, opts: { raw?: boolean; ttl?: number } = {}): Promise<T> {
  const key = path + (opts.raw ? '|raw' : '');
  const ttl = opts.ttl ?? TTL;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) {
    if (opts.raw) {
      const normalized = normalizeFileText(hit.data);
      if (normalized != null) return normalized as T;
    } else return hit.data as T;
  }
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
    if (saved) {
      if (opts.raw) {
        const normalized = normalizeFileText(saved);
        if (normalized != null) return normalized as T;
      } else return saved as T;
    }
    throw e;
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || res.status === 429) {
      const saved = readLs(lsKey);
      if (saved) {
        if (opts.raw) {
          const normalized = normalizeFileText(saved);
          if (normalized != null) return normalized as T;
        } else return saved as T;
      }
      const reset = Number(res.headers.get('x-ratelimit-reset') || 0) * 1000;
      throw new RateLimitError(reset);
    }
  }
  if (res.status === 404) throw new NotFoundError(path);
  if (!res.ok) throw new Error(`GitHub API ${res.status}`);
  let data: unknown = opts.raw ? await res.text() : await res.json();
  if (opts.raw) {
    // raw 媒体类型未被 honour 时服务端会回 JSON+base64 包装，必须解码后再用/缓存
    const normalized = normalizeFileText(data);
    if (normalized == null) throw new Error('GitHub 返回了非正文内容');
    data = normalized;
  }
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
  const meta = await request<ContentsPayload>(`/repos/${full}/readme`, { ttl: 10 * 60 * 1000 }).catch(() => null);
  if (!meta) {
    // API 限流/连不上时直接猜 raw 地址（main/master + README.md），不整页空白
    for (const branch of ['main', 'master']) {
      const raw = await fetchRawText(`https://raw.githubusercontent.com/${full}/${branch}/README.md`).catch(() => null);
      if (raw) return { text: raw, path: 'README.md', branch };
    }
    throw new Error('README 加载失败');
  }
  let text: string | null = null;
  // 1) 优先 download_url 的 raw 文本
  if (meta.download_url) text = await fetchRawText(meta.download_url).catch(() => null);
  // 2) contents API 的 base64 content 解码（含中文 UTF-8）
  if (text == null) text = normalizeFileText(meta);
  // 3) raw 媒体类型兜底（request 内部同样会解 JSON 包装）
  if (text == null) text = await request<string>(`/repos/${full}/readme`, { raw: true, ttl: 10 * 60 * 1000 });
  const repo = await getRepo(full).catch(() => null);
  return { text: text ?? '', path: meta.path || 'README.md', branch: repo?.default_branch || 'main' };
}

/** 读取仓库内任意文件原文（多语言 README / 文档链接应用内打开） */
export async function getFileText(full: string, path: string): Promise<string> {
  const clean = path.replace(/^\.\//, '').replace(/^\//, '');
  const apiPath = `/repos/${full}/contents/${clean.split('/').map(encodeURIComponent).join('/')}`;
  const meta = await request<ContentsPayload>(apiPath, { ttl: 10 * 60 * 1000 }).catch(() => null);
  if (meta) {
    if (meta.download_url) {
      const raw = await fetchRawText(meta.download_url).catch(() => null);
      if (raw != null) return raw;
    }
    const decoded = normalizeFileText(meta);
    if (decoded != null) return decoded;
  }
  const viaApi = await request<string>(apiPath, { raw: true, ttl: 10 * 60 * 1000 }).catch(() => null);
  if (viaApi != null) return viaApi;
  for (const branch of ['main', 'master']) {
    const raw = await fetchRawText(
      `https://raw.githubusercontent.com/${full}/${branch}/${clean.split('/').map(encodeURIComponent).join('/')}`,
    ).catch(() => null);
    if (raw != null) return raw;
  }
  throw new Error('文件加载失败');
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

/**
 * 智能搜索：普通关键词搜索 + 作者名搜索合并。
 * 输入是单个用户名样式的词（如 torvalds、@yyx990803）时，额外跑 user:限定搜索，
 * 作者项目排前面（精确匹配优先），与普通结果按 id/full_name 去重合并。
 */
export async function searchSmart(rawQuery: string, translated: string, lang: string, page = 1): Promise<Repo[]> {
  const langQ = lang !== '全部' ? ` language:${lang}` : '';
  const author = rawQuery.trim().replace(/^@/, '');
  const isAuthorLike = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(author);
  const normalP = searchRepos(translated + langQ, 'stars', page).then((r) => r.items);
  if (!isAuthorLike) return normalP;
  const authorP = searchRepos(`user:${author}${langQ}`, 'stars', page)
    .then((r) => r.items).catch(() => [] as Repo[]);
  const [authorItems, normalItems] = await Promise.all([authorP, normalP.catch(() => [] as Repo[])]);
  if (!authorItems.length) return normalP;
  const seen = new Set<string>();
  const merged: Repo[] = [];
  for (const r of [...authorItems, ...normalItems]) {
    const k = r.full_name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); merged.push(r);
  }
  return merged;
}

// ---------- 收藏/喜欢失效校验 ----------
// 只有 GitHub 明确 404 才算失效（原仓库已删除/转私有）；网络失败、限流、
// 其他状态一律 unknown，绝不误删。校验通过的结果缓存 6 小时，避免每次
// 打开收藏夹都烧 API 配额（未填 Token 每小时约 60 次）。
export interface RepoCheck {
  status: 'ok' | 'gone' | 'unknown';
  /** 仓库改名/转移后 GitHub 重定向到的新 full_name */
  renamedTo?: string;
}

const VALIDATED_KEY = 'gl-validated';
const VALIDATED_TTL = 6 * 3600_000;

function loadValidated(): Record<string, { at: number; fullName: string }> {
  try { return JSON.parse(localStorage.getItem(VALIDATED_KEY) || '{}'); } catch { return {}; }
}

export async function checkRepo(full: string): Promise<RepoCheck> {
  const validated = loadValidated();
  const hit = validated[full];
  if (hit && Date.now() - hit.at < VALIDATED_TTL) {
    return { status: 'ok', renamedTo: hit.fullName !== full ? hit.fullName : undefined };
  }
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      res = await fetch(`${API}/repos/${full.split('/').map(encodeURIComponent).join('/')}`,
        { headers, signal: ctrl.signal, cache: 'no-store' });
    } finally { clearTimeout(timer); }
  } catch { return { status: 'unknown' }; }
  if (res.status === 404) return { status: 'gone' };
  if (!res.ok) return { status: 'unknown' }; // 403 限流 / 5xx 等不误删
  let fullName = full;
  try {
    const data = await res.json();
    if (typeof data?.full_name === 'string') fullName = data.full_name;
  } catch { /* 拿不到名字就按原名 */ }
  validated[full] = { at: Date.now(), fullName };
  try { localStorage.setItem(VALIDATED_KEY, JSON.stringify(validated)); } catch { /* ignore */ }
  return { status: 'ok', renamedTo: fullName !== full ? fullName : undefined };
}

/** 批量校验（限并发 4），返回失效清单与改名映射 */
export async function validateRepos(fulls: string[]): Promise<{ gone: string[]; renamed: Record<string, string> }> {
  const gone: string[] = [];
  const renamed: Record<string, string> = {};
  const queue = [...new Set(fulls)];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let full = queue.shift(); full; full = queue.shift()) {
      const r = await checkRepo(full);
      if (r.status === 'gone') gone.push(full);
      else if (r.renamedTo) renamed[full] = r.renamedTo;
    }
  });
  await Promise.all(workers);
  return { gone, renamed };
}
