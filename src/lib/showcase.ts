// 效果图挑选 + 通俗导读（纯前端：无服务端 AI 时的本地实现）
import curated from '../data/curated.json';
import type { Repo } from './github';

export interface Guide { title: string; one: string; features: string[]; audience: string; source: 'curated' | 'readme' }
export interface Showcase { images: string[]; kind: 'readme' | 'illustrated' | 'none'; label: string }

const curatedMap = curated as Record<string, { title: string; one: string; features: string[]; audience: string; channel: string }>;
export const getCurated = (full: string) => curatedMap[full.toLowerCase()] || null;

const BAD = /(shields\.io|badge|badgen|codecov|coveralls|travis|circleci|appveyor|star-history|contrib|avatar|logo|icon|favicon|sponsor|opencollective|patreon|buymeacoffee|ko-fi|discord|gitter|slack|twitter|license|npmjs|pypi|docker.*pull|download.*count|visitor|hits\.|forthebadge|awesome\.re|gitpod|gitbook\.com.*badge)/i;
const GOOD = /(screenshot|screen-shot|demo|preview|showcase|example|ui|interface|app|window|main|hero|banner|cover|gallery|result|output|before|after)/i;

export function resolveImg(src: string, full: string, branch: string, baseDir = ''): string {
  if (/^https?:\/\//i.test(src)) {
    // github.com/.../blob/... 转 raw
    const m = src.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([^/]+)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
    return src;
  }
  if (src.startsWith('//')) return 'https:' + src;
  const clean = (baseDir ? baseDir.replace(/\/?$/, '/') : '') + src.replace(/^\.\//, '').replace(/^\//, '');
  // 处理 ../
  const parts: string[] = [];
  for (const p of clean.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return `https://raw.githubusercontent.com/${full}/${branch}/${parts.join('/')}`;
}

/** 从 README 提取效果图：过滤徽章/logo，按文件名与位置打分，取最明显的 1-2 张 */
export function extractShowcaseImages(readme: string, full: string, branch: string, readmePath = 'README.md'): string[] {
  const baseDir = readmePath.includes('/') ? readmePath.slice(0, readmePath.lastIndexOf('/')) : '';
  const found: Array<{ url: string; score: number; idx: number }> = [];
  const push = (src: string, alt: string, idx: number) => {
    if (!src || src.startsWith('data:')) return;
    if (!/\.(png|jpe?g|gif|webp|avif)(\?|#|$)/i.test(src) && !/user-images|githubusercontent|opengraph/i.test(src)) return;
    if (BAD.test(src) || BAD.test(alt)) return;
    let score = 0;
    if (GOOD.test(src) || GOOD.test(alt)) score += 50;
    if (/screenshot/i.test(src)) score += 30;
    if (/\.gif(\?|$)/i.test(src)) score += 15;
    score += Math.max(0, 30 - idx); // 越靠前越优先
    if (/width=["']?(\d+)/i.test(alt)) score += 5;
    found.push({ url: resolveImg(src, full, branch, baseDir), score, idx });
  };
  let i = 0;
  for (const m of readme.matchAll(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) push(m[2], m[1], i++);
  for (const m of readme.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
    const alt = /alt=["']([^"']*)["']/i.exec(m[0])?.[1] || '';
    const w = /width=["']?(\d+)/i.exec(m[0])?.[1];
    if (w && Number(w) < 200) continue; // 小图标跳过
    push(m[1], alt, i++);
  }
  const seen = new Set<string>();
  return found
    .sort((a, b) => b.score - a.score)
    .filter((f) => (seen.has(f.url) ? false : (seen.add(f.url), true)))
    .slice(0, 2)
    .map((f) => f.url);
}

const LIST_LIKE = /(awesome|list|book|books|course|tutorial|interview|cheatsheet|roadmap|dataset|collection|resources|学习|清单|书籍)/i;

export function isListLike(repo: Repo): boolean {
  return LIST_LIKE.test(repo.name) || (repo.topics || []).some((t) => /awesome|list|book/.test(t));
}

/** 无真实截图时按项目类型自绘示意封面（SVG），标注非真实截图；清单类不加 */
export function illustratedCover(repo: Repo): string | null {
  if (isListLike(repo)) return null;
  const text = `${repo.name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`.toLowerCase();
  let kind = '工具', glyph = '◆', c1 = '#1d4ed8', c2 = '#38bdf8';
  if (/ai|llm|gpt|model|chat|机器学习|大模型/.test(text)) { kind = 'AI 工具'; glyph = '✦'; c1 = '#6d28d9'; c2 = '#db2777'; }
  else if (/game|游戏/.test(text)) { kind = '游戏'; glyph = '▶'; c1 = '#0f766e'; c2 = '#22c55e'; }
  else if (/video|music|audio|player|影音|播放/.test(text)) { kind = '影音工具'; glyph = '♪'; c1 = '#1d4ed8'; c2 = '#06b6d4'; }
  else if (/cli|terminal|command|命令行/.test(text)) { kind = '命令行工具'; glyph = '>_'; c1 = '#111827'; c2 = '#374151'; }
  else if (/design|ui|画|图/.test(text)) { kind = '设计工具'; glyph = '✎'; c1 = '#db2777'; c2 = '#f59e0b'; }
  else if (/iot|home|hardware|硬件|智能家居/.test(text)) { kind = '硬件 / 智能家居'; glyph = '⌂'; c1 = '#b45309'; c2 = '#f59e0b'; }
  const name = escapeXml(repo.name);
  const desc = escapeXml((repo.description || '').slice(0, 60));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <circle cx="1020" cy="110" r="190" fill="rgba(255,255,255,0.14)"/>
  <circle cx="120" cy="540" r="150" fill="rgba(255,255,255,0.10)"/>
  <rect x="90" y="120" rx="28" width="1020" height="390" fill="rgba(255,255,255,0.96)"/>
  <circle cx="90" cy="120" r="10" fill="#f87171" transform="translate(46,42)"/>
  <circle cx="90" cy="120" r="10" fill="#fbbf24" transform="translate(82,42)"/>
  <circle cx="90" cy="120" r="10" fill="#34d399" transform="translate(118,42)"/>
  <text x="600" y="300" font-size="110" text-anchor="middle" fill="${c1}" font-family="sans-serif" font-weight="700">${glyph}</text>
  <text x="600" y="395" font-size="54" text-anchor="middle" fill="#111827" font-family="sans-serif" font-weight="700">${name}</text>
  <text x="600" y="452" font-size="30" text-anchor="middle" fill="#6b7280" font-family="sans-serif">${desc}</text>
  <text x="90" y="580" font-size="30" fill="rgba(255,255,255,0.95)" font-family="sans-serif">${kind} · AI 示意图 · 非真实截图</text>
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));

export function buildShowcase(repo: Repo, readme: string, branch: string, readmePath: string): Showcase {
  const imgs = extractShowcaseImages(readme, repo.full_name, branch, readmePath);
  if (imgs.length) return { images: imgs, kind: 'readme', label: '项目效果图 · 来自 README' };
  const cover = illustratedCover(repo);
  if (cover) return { images: [cover], kind: 'illustrated', label: 'AI 示意图 · 非真实截图' };
  return { images: [], kind: 'none', label: '' };
}

/** 通俗导读：精选库优先；否则基于 README 提取结构化介绍 */
export function buildGuide(repo: Repo, readme: string): Guide {
  const c = getCurated(repo.full_name);
  if (c) return { title: c.title, one: c.one, features: c.features, audience: c.audience, source: 'curated' };

  const plain = readme
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = plain.split(/(?<=[。！？.!?])\s+/).filter((s) => s.length > 25 && s.length < 220);
  const one = repo.description || sentences[0] || '一个值得看看的开源项目。';

  // 功能点：README 里的列表项
  const bullets: string[] = [];
  for (const m of readme.matchAll(/^\s*[-*+]\s+(.{8,90})$/gm)) {
    const t = m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim();
    if (t && !/https?:|license|contribut|install|npm |pip |docker/i.test(t)) bullets.push(t);
    if (bullets.length >= 3) break;
  }
  const features = bullets.length ? bullets : sentences.slice(1, 4);
  const topics = (repo.topics || []).slice(0, 3).join('、');
  const audience = repo.language
    ? `用 ${repo.language} 的开发者${topics ? `，以及关注 ${topics} 的人` : ''}`
    : '对这个方向感兴趣的人';
  return {
    title: repo.description ? truncate(repo.description, 36) : repo.name,
    one,
    features: features.slice(0, 3),
    audience,
    source: 'readme',
  };
}

export const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);
