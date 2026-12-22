// 效果图挑选 + 通俗导读（纯前端：无服务端 AI 时的本地实现）
import curated from '../data/curated.json';
import type { Repo } from './github';

export interface Guide { title: string; one: string; features: string[]; audience: string; source: 'curated' | 'readme' }
export interface Showcase { images: string[]; kind: 'readme' | 'illustrated' | 'none'; label: string }

const curatedMap = curated as Record<string, { title: string; one: string; features: string[]; audience: string; channel: string }>;
export const getCurated = (full: string) => curatedMap[full.toLowerCase()] || null;

/** 剥离文本里的外链（Discord/官网等），导读与卡片只留干净文字 */
export const stripUrls = (t: string): string => (t || '')
  .replace(/https?:\/\/\S+/gi, '')
  .replace(/\b(?:discord\.gg|discord\.com|t\.me|bit\.ly)\/\S*/gi, '')
  .replace(/\b(?:discord|telegram|twitter|website)\s*[:：]/gi, '')
  .replace(/\b(?:discord|telegram)\s*$/gi, '')
  .replace(/\s{2,}/g, ' ')
  .replace(/[：:，,、\s]+$/g, '')
  .trim();

const CHANNEL_RULES: Array<[RegExp, string]> = [
  [/ai|llm|gpt|agent|machine-learning|deep-learning|大模型|智能体/i, 'AI'],
  [/macos|ios|iphone|ipad|swift|苹果/i, '苹果'],
  [/design|ui|ux|whiteboard|drawing|设计/i, '设计'],
  [/video|music|audio|player|streaming|影音|播放/i, '影音'],
  [/iot|hardware|raspberry|esp32|arduino|home-automation|硬件/i, '硬件'],
  [/productivity|notes|file|sync|backup|效率/i, '效率'],
];
const KIND_RULES: Array<[RegExp, string]> = [
  [/awesome|list|collection|resources/i, '精选清单'],
  [/book|course|tutorial|roadmap|learn|education|学习/i, '学习资源'],
  [/cli|terminal|command-line|命令行/i, '命令行工具'],
  [/framework|library|sdk/i, '开发框架'],
  [/game|游戏/i, '游戏项目'],
  [/editor|ide/i, '编辑器'],
  [/database|db\b/i, '数据库'],
  [/agent|智能体/i, 'AI 智能体'],
  [/model|llm|大模型/i, '大模型'],
];

/** 无精选导读时的中文兜底标题：频道/类型 + 项目名，不拿英文长句当大标题 */
export function fallbackTitle(repo: Repo): string {
  const desc = stripUrls(repo.description || '');
  if (/[\u4e00-\u9fff]/.test(desc) && desc.length <= 40) return desc;
  const text = `${repo.name} ${repo.description || ''} ${(repo.topics || []).join(' ')}`;
  const channel = CHANNEL_RULES.find(([re]) => re.test(text))?.[1];
  const kind = KIND_RULES.find(([re]) => re.test(text))?.[1];
  const label = [channel, kind].filter(Boolean).join('') || (repo.language ? `${repo.language} 开源项目` : '开源项目');
  return `${label} · ${repo.name}`;
}

const BAD = /(shields\.io|badge|badgen|codecov|coveralls|travis|circleci|appveyor|star-history|contrib|avatar|logo|icon|favicon|sponsor|opencollective|patreon|buymeacoffee|ko-fi|discord|gitter|slack|twitter|license|npmjs|pypi|docker.*pull|download.*count|visitor|hits\.|forthebadge|awesome\.re|gitpod|gitbook\.com.*badge)/i;
const GOOD = /(screenshot|screen-shot|demo|preview|showcase|example|ui|interface|app|window|main|hero|banner|cover|gallery|result|output|before|after)/i;

/** 相对路径 → 仓库内绝对路径（处理 ./ ../ 与根相对 /，保留 ?query/#hash） */
export function repoPath(src: string, baseDir = ''): string {
  const m = src.match(/^([^?#]*)([?#].*)?$/);
  const path = decodeURIComponent(m?.[1] || '');
  const suffix = m?.[2] || '';
  const joined = path.startsWith('/') ? path.slice(1)
    : (baseDir ? baseDir.replace(/\/?$/, '/') : '') + path.replace(/^\.\//, '');
  const parts: string[] = [];
  for (const seg of joined.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.map(encodeURIComponent).join('/') + suffix;
}

export function resolveImg(src: string, full: string, branch: string, baseDir = ''): string {
  if (!src || /^(data:|blob:)/i.test(src)) return src;
  if (/^https?:\/\//i.test(src)) {
    const m = src.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
    return src;
  }
  if (src.startsWith('//')) return 'https:' + src;
  return `https://raw.githubusercontent.com/${full}/${branch}/${repoPath(src, baseDir)}`;
}

/** README 相对链接 → GitHub blob 地址（.md 由点击处理转应用内打开） */
export function resolveLink(href: string, full: string, branch: string, baseDir = ''): string {
  if (!href || /^(https?:|mailto:|tel:|#)/i.test(href)) return href;
  if (href.startsWith('//')) return 'https:' + href;
  return `https://github.com/${full}/blob/${branch}/${repoPath(href, baseDir)}`;
}

/** 图片备用域名：raw.githubusercontent.com ↔ github.com/.../raw/ */
export function imgFallback(src: string): string | null {
  const raw = src.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/);
  if (raw) return `https://github.com/${raw[1]}/raw/${raw[2]}/${raw[3]}`;
  const gh = src.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/raw\/([^/]+)\/(.+)$/);
  if (gh) return `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`;
  return null;
}

/**
 * 图片兜底链（国内不开 VPN）：原图 → jsDelivr CDN → ghproxy → github raw。
 * jsDelivr 只对仓库内文件有效（单文件 ≤20MB）；头像/社交图走 ghproxy。
 */
export function imgChain(src: string): string[] {
  if (!src || /^(data:|blob:)/i.test(src)) return [src];
  const chain = [src];
  const raw = src.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/);
  const gh = src.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/raw\/([^/]+)\/(.+)$/);
  const m = raw || gh;
  if (m) {
    chain.push(`https://cdn.jsdelivr.net/gh/${m[1]}@${m[2]}/${m[3]}`);
    chain.push(`https://gh-proxy.com/https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`);
    chain.push(`https://ghproxy.cn/https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`);
    chain.push(`https://github.com/${m[1]}/raw/${m[2]}/${m[3]}`);
  } else if (/^https:\/\/(avatars|opengraph)\.githubusercontent\.com\//.test(src)
    || /^https:\/\/opengraph\.githubassets\.com\//.test(src)
    || /^https:\/\/github\.com\/[^/]+\/[^/]+\/assets\//.test(src)) {
    chain.push(`https://gh-proxy.com/${src}`);
    chain.push(`https://ghproxy.cn/${src}`);
  }
  return [...new Set(chain)];
}

/** img onError 推进兜底链：还有下一档返回 true 并已换 src */
export function nextImgSrc(img: HTMLImageElement): boolean {
  const chain = (img.dataset.chain || '').split('\n').filter(Boolean);
  const idx = Number(img.dataset.chainIdx || 0);
  if (idx + 1 >= chain.length) return false;
  img.dataset.chainIdx = String(idx + 1);
  img.removeAttribute('srcset');
  img.src = chain[idx + 1];
  return true;
}
export const chainAttr = (src: string) => imgChain(src).join('\n');

/** srcset 逐项解析相对路径 */
export function resolveSrcset(srcset: string, full: string, branch: string, baseDir = ''): string {
  if (/data:/i.test(srcset)) return srcset;
  return srcset.split(',').map((part) => {
    const t = part.trim();
    if (!t) return t;
    const [url, ...desc] = t.split(/\s+/);
    return [resolveImg(url, full, branch, baseDir), ...desc].join(' ');
  }).join(', ');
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
  if (/github|open[- ]?source|discover|explore|browser|开源|浏览|发现项目/.test(text)) { kind = '开源项目浏览'; glyph = '◎'; c1 = '#1d4ed8'; c2 = '#0ea5e9'; }
  else if (/ai|llm|gpt|model|chat|机器学习|大模型/.test(text)) { kind = 'AI 工具'; glyph = '✦'; c1 = '#6d28d9'; c2 = '#db2777'; }
  else if (/game|游戏/.test(text)) { kind = '游戏'; glyph = '▶'; c1 = '#0f766e'; c2 = '#22c55e'; }
  else if (/video|music|audio|player|影音|播放/.test(text)) { kind = '影音工具'; glyph = '♪'; c1 = '#1d4ed8'; c2 = '#06b6d4'; }
  else if (/cli|terminal|command|命令行/.test(text)) { kind = '命令行工具'; glyph = '>_'; c1 = '#111827'; c2 = '#374151'; }
  else if (/figma|whiteboard|drawing|sketch|photo editor|image editor|设计工具|绘图|画板/.test(text)) { kind = '设计工具'; glyph = '✎'; c1 = '#db2777'; c2 = '#f59e0b'; }
  else if (/iot|home|hardware|硬件|智能家居/.test(text)) { kind = '硬件 / 智能家居'; glyph = '⌂'; c1 = '#b45309'; c2 = '#f59e0b'; }
  const rawName = repo.name.length > 34 ? repo.name.slice(0, 33) + '…' : repo.name;
  const name = escapeXml(rawName);
  const nameSize = rawName.length > 24 ? 40 : rawName.length > 16 ? 46 : 54;
  // 描述按显示宽度换行（中文约 1em、英文约 0.5em），最多 2 行，超出省略，绝不溢出白框
  const descText = stripUrls(repo.description || '');
  const descSize = descText.length > 56 ? 26 : 30;
  const maxW = 900 / descSize;
  const lines: string[] = [];
  let cur = '', curW = 0;
  for (const ch of descText) {
    const w = /[\u4e00-\u9fff\u3000-\u30ff\uff00-\uffef]/.test(ch) ? 1 : 0.52;
    if (curW + w > maxW && cur && !/[，。、；：！？,.!?;:]/.test(ch)) { lines.push(cur.trim()); cur = ch === ' ' ? '' : ch; curW = ch === ' ' ? 0 : w; }
    else { cur += ch; curW += w; }
    if (lines.length === 2) break;
  }
  if (lines.length < 2 && cur.trim()) lines.push(cur.trim());
  const consumed = lines.join('').replace(/\s/g, '').length;
  if (descText.replace(/\s/g, '').length > consumed && lines.length) lines[lines.length - 1] = lines[lines.length - 1].replace(/.$/, '…');
  const desc = lines.map((l, i) => `<tspan x="600" dy="${i === 0 ? 0 : descSize + 10}">${escapeXml(l)}</tspan>`).join('');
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
  <text x="600" y="395" font-size="${nameSize}" text-anchor="middle" fill="#111827" font-family="sans-serif" font-weight="700">${name}</text>
  <text x="600" y="448" font-size="${descSize}" text-anchor="middle" fill="#6b7280" font-family="sans-serif">${desc}</text>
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
  const one = stripUrls(repo.description || '') || stripUrls(sentences[0] || '') || '一个值得看看的开源项目，点开看效果图和 README 了解详情。';

  // 功能点：README 里的列表项
  const bullets: string[] = [];
  for (const m of readme.matchAll(/^\s*[-*+]\s+(.{8,90})$/gm)) {
    const t = stripUrls(m[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim());
    if (t && !/https?:|license|contribut|install|npm |pip |docker/i.test(t)) bullets.push(t);
    if (bullets.length >= 3) break;
  }
  const features = (bullets.length ? bullets : sentences.slice(1, 4)).map(stripUrls).filter(Boolean);
  const topics = (repo.topics || []).slice(0, 3).join('、');
  const audience = repo.language
    ? `用 ${repo.language} 的开发者${topics ? `，以及关注 ${topics} 的人` : ''}`
    : '对这个方向感兴趣的人';
  return {
    title: fallbackTitle(repo),
    one,
    features: features.slice(0, 3),
    audience,
    source: 'readme',
  };
}

export const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);
