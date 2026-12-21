import { useEffect, useMemo, useRef, useState } from 'react';
import type { Repo } from '../lib/github';
import { fmtNum } from '../lib/github';
import type { Guide } from '../lib/showcase';

interface Props {
  repo: Repo;
  guide: Guide;
  cover: string | null;
  onClose: () => void;
  toast: (msg: string) => void;
}

/** 本平台项目页深链接：当前站点 + hash 路由，微信/抖音里点开直达本平台 */
export function platformLink(full: string): string {
  const base = location.origin + location.pathname;
  return `${base}#/repo/${full}`;
}

/** 剥离文案里一切 URL（含简介里夹带的 Discord/官网等裸域名链接），只保留本平台深链接 */
export function stripUrls(s: string): string {
  return s
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\b(?:discord\.gg|discord\.com\/invite|t\.me|bit\.ly|github\.com)\/\S*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([，。；：、,.!?])/g, '$1')
    .trim();
}

const hasChinese = (s: string) => /[\u4e00-\u9fff]/.test(s);

/**
 * 分享专用中文标题+一句话导读：
 * 精选导读或本身含中文的简介（剥 URL 后）直接用；
 * 纯英文简介不用，改中文兜底句，避免把英文和外部链接发出去。
 */
export function shareGuide(repo: Repo, guide: Guide): { title: string; one: string } {
  const title = stripUrls(guide.title);
  const one = stripUrls(guide.one);
  const topics = (repo.topics || []).slice(0, 2).join('、');
  return {
    title: hasChinese(title) ? title : repo.name,
    one: hasChinese(one)
      ? one
      : `一个${repo.language ? `用 ${repo.language} 写的` : ''}开源项目${topics ? `，方向是 ${topics}` : ''}，已有 ★${fmtNum(repo.stargazers_count)}，点开看效果图和中文导读。`,
  };
}

async function makeShareCard(repo: Repo, guide: Guide, cover: string | null): Promise<string> {
  const W = 750, H = 1000;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);

  // 效果图区
  ctx.fillStyle = '#14161a'; ctx.fillRect(0, 0, W, 430);
  if (cover) {
    try {
      const img = await loadImg(cover);
      drawCover(ctx, img, 0, 0, W, 430);
    } catch { /* 图加载失败留深色底 */ }
  }
  // 红色标签 + Star
  ctx.fillStyle = '#14161a';
  roundRect(ctx, 36, 466, 150, 44, 22); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = '600 24px sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('开源项目', 62, 489);
  ctx.fillStyle = '#16181d'; ctx.font = '700 27px sans-serif'; ctx.textAlign = 'right';
  ctx.fillText(`★ ${fmtNum(repo.stargazers_count)} Star`, W - 36, 489);
  ctx.textAlign = 'left';

  // 标题与导读
  ctx.fillStyle = '#16181d'; ctx.font = '800 42px sans-serif';
  let y = wrapText(ctx, guide.title, 36, 552, W - 72, 56, 2);
  ctx.fillStyle = '#555b63'; ctx.font = '400 29px sans-serif';
  y = wrapText(ctx, guide.one, 36, y + 16, W - 72, 44, 3);

  // 底栏
  ctx.strokeStyle = '#eef0f3'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(36, H - 128); ctx.lineTo(W - 36, H - 128); ctx.stroke();
  ctx.fillStyle = '#33373e'; ctx.font = '600 26px sans-serif';
  ctx.fillText(`${repo.owner.login} · ${repo.language || '开源'} · Fork ${fmtNum(repo.forks_count)}`, 36, H - 88);
  ctx.fillStyle = '#14161a'; ctx.font = '700 25px sans-serif';
  ctx.fillText('GitLook · 看效果图和中文导读，发现开源项目', 36, H - 44);
  return canvas.toDataURL('image/png');
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale, dh = img.height * scale;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number): number {
  const chars = [...text];
  let line = '', lines = 0;
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxW) {
      ctx.fillText(lines === maxLines - 1 ? line + '…' : line, x, y);
      y += lh; lines++; line = ch;
      if (lines >= maxLines) return y;
    } else line += ch;
  }
  if (line && lines < maxLines) { ctx.fillText(line, x, y); y += lh; }
  return y;
}

export default function ShareSheet({ repo, guide, cover, onClose, toast }: Props) {
  const [card, setCard] = useState<string | null>(null);
  const [preview, setPreview] = useState<'wechat' | 'douyin'>('wechat');
  const busy = useRef(false);
  const link = platformLink(repo.full_name);
  const ghLink = repo.html_url;

  const sg = useMemo(() => shareGuide(repo, guide), [repo, guide]);
  const texts = useMemo(() => ({
    wechat: `${sg.title}\n${sg.one}\n在 GitLook 看效果图和中文导读：${link}`,
    douyin: `${sg.title}｜${sg.one} #开源项目 #GitHub #${(repo.topics?.[0] || '开源').replace(/-/g, '')}\n${link}`,
  }), [sg, link, repo]);

  useEffect(() => {
    let alive = true;
    makeShareCard(repo, { ...guide, title: sg.title, one: sg.one }, cover).then((c) => { if (alive) setCard(c); }).catch(() => undefined);
    return () => { alive = false; };
  }, [repo, guide, sg, cover]);

  const copy = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast('复制失败，请长按下方文案手动复制'); }
  };

  const systemShare = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // 只传 title/text/url，不带 files：微信收到图片文件时会只收图片、丢弃链接（用户实测）。
      // 分享卡图片走下方「保存分享卡」单独保存。
      const data: ShareData = { title: sg.title, text: `${sg.title}\n${sg.one}`, url: link };
      if (navigator.share) await navigator.share(data);
      else await copy(texts.wechat, '已复制分享文案（含平台链接）');
    } catch { /* 用户取消 */ }
    busy.current = false;
  };

  const saveCard = () => {
    if (!card) { toast('分享卡生成中，稍等一下'); return; }
    const a = document.createElement('a');
    a.href = card;
    a.download = `${repo.name}-gitlook分享卡.png`;
    a.click();
    toast('分享卡已保存，可长按预览图存相册');
  };

  return (
    <div className="sheet-mask" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>分享这个项目 <button className="x" onClick={onClose}>✕</button></h3>
        <p className="hint">
          微信 / 抖音分享的是<b>本平台项目页链接</b>，朋友点开直接到 GitLook 看效果图和中文导读，不是 GitHub。
          点对应按钮复制文案（含链接），去粘贴发送即可；或用系统分享直接选 App。
        </p>
        {card && <img className="share-card-img" src={card} alt="分享卡" />}
        <div className="share-grid top">
          <button className="share-opt" onClick={() => { setPreview('wechat'); copy(texts.wechat, '微信文案已复制（含平台链接），去微信粘贴发送'); }}>
            <span className="ball" style={{ background: '#07c160' }}>💬</span>微信<small>分享平台链接</small>
          </button>
          <button className="share-opt" onClick={() => { setPreview('douyin'); copy(texts.douyin, '抖音文案已复制（含平台链接），去抖音粘贴'); }}>
            <span className="ball" style={{ background: '#16181d' }}>♪</span>抖音<small>分享平台链接</small>
          </button>
        </div>
        <div className="share-grid">
          <button className="share-opt" onClick={systemShare}>
            <span className="ball" style={{ background: '#f4845f' }}>↗</span>系统分享<small>选微信等 App</small>
          </button>
          <button className="share-opt" onClick={() => copy(ghLink, 'GitHub 链接已复制')}>
            <span className="ball" style={{ background: '#555b63' }}>🔗</span>复制链接<small>GitHub 地址</small>
          </button>
          <button className="share-opt" onClick={saveCard}>
            <span className="ball" style={{ background: '#7c3aed' }}>⬇</span>保存分享卡<small>图片发朋友圈</small>
          </button>
        </div>
        <div className="share-preview">
          <span className="lbl">{preview === 'wechat' ? '微信' : '抖音'}文案预览（链接指向本平台）</span>
          {texts[preview]}
        </div>
      </div>
    </div>
  );
}
