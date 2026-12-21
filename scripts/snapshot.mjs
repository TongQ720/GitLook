#!/usr/bin/env node
// 数据快照生成：频道 / 热榜 / 精选详情+README摘要+效果图 → public/data/snapshot.json
// 用途：国内不开 VPN 时前端同域名读快照秒开，GitHub API 只做增强刷新。
// 运行：node scripts/snapshot.mjs（可选 GITHUB_TOKEN 环境变量提高限额，Actions 里自动有）
// 失败策略：单个请求失败跳过并保留旧快照对应部分；全部失败则保留旧文件不覆盖。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public/data/snapshot.json');
const API = 'https://api.github.com';
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

const CHANNELS = [
  { name: '推荐', q: 'stars:>5000' },
  { name: 'AI', q: 'topic:ai stars:>1000' },
  { name: '效率', q: 'topic:productivity stars:>500' },
  { name: '苹果', q: 'topic:macos stars:>500' },
  { name: '设计', q: 'topic:design stars:>500' },
  { name: '影音', q: 'topic:video stars:>500' },
  { name: '硬件', q: 'topic:iot stars:>300' },
  { name: '开发', q: 'topic:developer-tools stars:>1000' },
];
const hotQuery = (days) => {
  if (days === 'all') return { q: 'stars:>10000', sort: 'stars' };
  if (days === 'new') return { q: 'stars:>100', sort: 'updated' };
  const d = new Date(Date.now() - days * 86400_000).toISOString().slice(0, 10);
  return { q: `created:>${d} stars:>50`, sort: 'stars' };
};

async function api(path) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'gitlook-snapshot' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`API ${res.status} ${path}`);
  return res.json();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function search(q, sort = 'stars', per = 30) {
  // 搜索接口限流紧（未授权 10 次/分）：间隔 + 403 时等一轮重试
  for (let attempt = 0; ; attempt++) {
    try {
      const items = (await api(`/search/repositories?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=${per}`)).items || [];
      await sleep(token ? 300 : 1500);
      return items;
    } catch (e) {
      if (attempt >= 1 || !/403|429/.test(e.message)) throw e;
      await sleep(15000);
    }
  }
}

const slim = (r, channel) => ({
  id: r.id, full_name: r.full_name, name: r.name,
  owner: { login: r.owner.login, avatar_url: r.owner.avatar_url, html_url: r.owner.html_url },
  description: r.description, stargazers_count: r.stargazers_count, forks_count: r.forks_count,
  open_issues_count: r.open_issues_count, language: r.language, topics: r.topics || [],
  license: r.license ? { spdx_id: r.license.spdx_id } : null,
  html_url: r.html_url, homepage: r.homepage || null, default_branch: r.default_branch || 'main',
  updated_at: r.updated_at, pushed_at: r.pushed_at, created_at: r.created_at,
  cover: `https://opengraph.githubassets.com/1/${r.full_name}`,
  ...(channel ? { channel } : {}),
});

// 效果图提取（与前端 showcase 同口径：过滤徽章/logo，按文件名打分取 1-2 张）
const BAD = /(shields\.io|badge|badgen|codecov|coveralls|travis|circleci|star-history|contrib|avatar|logo|icon|favicon|sponsor|opencollective|patreon|discord|gitter|slack|twitter|license|npmjs|pypi|visitor|hits\.|forthebadge|awesome\.re|gitpod)/i;
const GOOD = /(screenshot|screen-shot|demo|preview|showcase|example|ui|interface|app|window|main|hero|banner|cover|gallery|result|output|before|after)/i;
function extractImages(readme, full, branch) {
  const found = [];
  let i = 0;
  const push = (src, alt) => {
    const idx = i++;
    if (!src || src.startsWith('data:')) return;
    if (!/\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i.test(src) && !/user-images|githubusercontent|opengraph/i.test(src)) return;
    if (BAD.test(src) || BAD.test(alt || '')) return;
    let score = Math.max(0, 30 - idx);
    if (GOOD.test(src) || GOOD.test(alt || '')) score += 50;
    if (/screenshot/i.test(src)) score += 30;
    if (/\.gif(\?|$)/i.test(src)) score += 15;
    let url = src;
    const blob = src.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/);
    if (blob) url = `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
    else if (!/^https?:\/\//i.test(src)) {
      const clean = src.replace(/^\.\//, '').replace(/^\//, '');
      url = `https://raw.githubusercontent.com/${full}/${branch}/${clean.split('/').map(encodeURIComponent).join('/')}`;
    }
    found.push({ url, score });
  };
  for (const m of readme.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) push(m[2], m[1]);
  for (const m of readme.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
    const w = /width=["']?(\d+)/i.exec(m[0])?.[1];
    if (w && Number(w) < 200) { i++; continue; }
    push(m[1], /alt=["']([^"']*)["']/i.exec(m[0])?.[1] || '');
  }
  const seen = new Set();
  return found.sort((a, b) => b.score - a.score)
    .filter((f) => (seen.has(f.url) ? false : (seen.add(f.url), true)))
    .slice(0, 2).map((f) => f.url);
}

const excerptOf = (readme) => readme
  .replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/[#>*`_~|-]/g, ' ').replace(/https?:\/\/\S+/g, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, 1500);

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let cur = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (cur < items.length) { const k = cur++; out[k] = await fn(items[k]).catch(() => null); }
  }));
  return out;
}

async function main() {
  const curated = JSON.parse(await readFile(join(ROOT, 'src/data/curated.json'), 'utf8'));
  const old = await readFile(OUT, 'utf8').then(JSON.parse).catch(() => null)
    || await readFile(join(ROOT, 'src/data/snapshot.json'), 'utf8').then(JSON.parse).catch(() => null);

  const channels = {}; const hot = {}; const union = new Map();
  const addUnion = (r, channel) => {
    const s = slim(r, channel || curated[r.full_name.toLowerCase()]?.channel);
    const prev = union.get(s.full_name.toLowerCase());
    union.set(s.full_name.toLowerCase(), { ...prev, ...s, channel: s.channel || prev?.channel });
    return union.get(s.full_name.toLowerCase());
  };

  let ok = 0;
  for (const ch of CHANNELS) {
    try {
      const items = await search(ch.q);
      channels[ch.name] = items.map((r) => addUnion(r, ch.name === '推荐' ? undefined : ch.name).full_name);
      ok++;
    } catch (e) { console.warn('频道失败', ch.name, e.message); channels[ch.name] = old?.channels?.[ch.name] || []; }
  }
  for (const range of ['all', 1, 3, 7, 'new']) {
    const { q, sort } = hotQuery(range);
    try {
      const items = await search(q, sort);
      hot[range] = items.map((r) => addUnion(r).full_name);
      ok++;
    } catch (e) { console.warn('热榜失败', range, e.message); hot[range] = old?.hot?.[range] || []; }
  }

  // 精选 58 详情：缺失的仓库信息补拉，README 走 raw 直连（不占 API 限额）
  const details = { ...(old?.details || {}) };
  const curatedFulls = Object.keys(curated);
  await pool(curatedFulls, 6, async (full) => {
    let repo = union.get(full.toLowerCase());
    if (!repo) {
      const r = await api(`/repos/${full}`).catch(() => null);
      if (r) repo = addUnion(r);
    }
    if (!repo) return;
    const branch = repo.default_branch || 'main';
    let readme = '';
    for (const name of ['README.md', 'readme.md', 'Readme.md']) {
      const res = await fetch(`https://raw.githubusercontent.com/${repo.full_name}/${branch}/${name}`,
        { signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (res?.ok) { readme = await res.text(); break; }
    }
    if (readme) {
      details[repo.full_name.toLowerCase()] = {
        images: extractImages(readme, repo.full_name, branch),
        readme_excerpt: excerptOf(readme),
        readme_path: 'README.md', branch,
      };
      ok++;
    }
  });

  if (!ok) { console.error('全部请求失败，保留旧快照不覆盖'); process.exit(1); }
  // 旧快照里有、新一轮没抓到的仓库保留，避免快照越抓越少
  for (const r of old?.repos || []) {
    if (!union.has(r.full_name.toLowerCase())) union.set(r.full_name.toLowerCase(), r);
  }
  const data = {
    generated_at: new Date().toISOString(),
    channels, hot,
    repos: [...union.values()].sort((a, b) => b.stargazers_count - a.stargazers_count),
    details,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data));
  console.log(`快照完成：仓库 ${data.repos.length}，频道 ${Object.keys(channels).length}，详情 ${Object.keys(details).length}，大小 ${(JSON.stringify(data).length / 1024).toFixed(0)}KB`);
}
main().catch((e) => { console.error(e); process.exit(1); });
