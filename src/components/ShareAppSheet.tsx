import { useEffect, useRef, useState } from 'react';
import { SITE_URL } from '../lib/site';

/** 分享出去的正式地址 = Netlify 镜像（国内直连），与项目深链接同一基址 */
export const APP_URL = SITE_URL;
export const APP_SHARE_TEXT =
  '我让小Q做了一个刷 GitHub 开源项目的应用 GitLook，像刷小红书一样逛开源：双列卡片、频道、热榜，点开项目最上面就是效果图，下面有中文通俗导读，README 和源码都能直接看，还能收藏写笔记。点开就能刷，也能添加到手机桌面当 App 用：' +
  APP_URL;

// 二维码矩阵（指向镜像地址 vermillion-muffin-bb5d7d.netlify.app，纠错等级 M，预生成嵌入，无需运行时依赖）
const QR_ROWS = [
  '111111101110001111100101001111111',
  '100000100101000011010110001000001',
  '101110100110010100001101001011101',
  '101110101101001101101110001011101',
  '101110101111111000111101101011101',
  '100000101110110011010010101000001',
  '111111101010101010101010101111111',
  '000000001101100111000111000000000',
  '100010111100001011010110111111001',
  '010100011011010100100001010001110',
  '011110101011100111001111110001010',
  '111000000010101011101111101000001',
  '110101110010111000101001001011000',
  '111010011110100010010101000101000',
  '010101100110010010110101011011110',
  '101101001011100001011111011100000',
  '100010100110111101001110101010010',
  '010110001001000111100101000001110',
  '010100101010110110101001001101000',
  '111100011000100010001010010100000',
  '001100110101001010000010011011001',
  '111001000001110001111101010101110',
  '000010100001100101001111110110010',
  '000101000011011111100101001000010',
  '110010100101110001011110111111000',
  '000000001111110110101001100010110',
  '111111101101111101000110101011010',
  '100000100101010101111100100010011',
  '101110101101111100101000111111001',
  '101110100001110011010111101111110',
  '101110100011000010110000001111000',
  '100000100010101001011101111000000',
  '111111101010100101101111110000001',
];

function drawQr(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const n = QR_ROWS.length;
  const quiet = 2; // 静区模块数
  const cell = size / (n + quiet * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#101828';
  QR_ROWS.forEach((row, r) => {
    [...row].forEach((c, col) => {
      if (c === '1') ctx.fillRect(x + (col + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
    });
  });
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function makeAppCard(): Promise<string> {
  const W = 750, H = 1000;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#2b2f36');
  grad.addColorStop(1, '#000000');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);

  // 图标
  try {
    const icon = await loadImg('./icons/icon-512.png');
    ctx.save();
    roundRect(ctx, W / 2 - 95, 64, 190, 190, 44); ctx.clip();
    ctx.drawImage(icon, W / 2 - 95, 64, 190, 190);
    ctx.restore();
  } catch { /* 图标加载失败留渐变底 */ }

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff'; ctx.font = '800 64px sans-serif';
  ctx.fillText('GitLook', W / 2, 318);
  ctx.font = '400 30px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.88)';
  ctx.fillText('像刷图文一样逛 GitHub 开源项目', W / 2, 376);
  ctx.fillText('效果图 + 中文导读，一眼看懂', W / 2, 424);

  // 二维码白卡
  const qrSize = 340, qrX = W / 2 - qrSize / 2, qrY = 478;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, qrX - 18, qrY - 18, qrSize + 36, qrSize + 36, 28); ctx.fill();
  drawQr(ctx, qrX, qrY, qrSize);

  ctx.fillStyle = '#ffffff'; ctx.font = '700 31px sans-serif';
  ctx.fillText('扫码打开 · 也能添加到桌面当 App 用', W / 2, qrY + qrSize + 72);
  ctx.font = '600 27px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)';
  ctx.fillText('vermillion-muffin-bb5d7d.netlify.app', W / 2, qrY + qrSize + 122);
  return canvas.toDataURL('image/png');
}

interface Props {
  onClose: () => void;
  toast: (msg: string) => void;
}

/** 分享 GitLook 正式版给朋友：系统分享只传 title/text/url 不带图，不支持时复制文案 */
export default function ShareAppSheet({ onClose, toast }: Props) {
  const [card, setCard] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    makeAppCard().then((c) => { if (alive) setCard(c); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const copy = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { toast('复制失败，请长按下方文案手动复制'); }
  };

  const systemShare = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // 只传 title/text/url，不带 files：微信收到图片文件时会只收图片、丢弃链接（用户实测）。
      // text 不重复带网址，链接走 url 字段；复制兜底用含网址的完整文案。
      const text = APP_SHARE_TEXT.slice(0, -APP_URL.length).replace(/：$/, '');
      if (navigator.share) await navigator.share({ title: 'GitLook · 发现开源项目', text, url: APP_URL });
      else await copy(APP_SHARE_TEXT, '分享文案已复制，去粘贴发送给朋友');
    } catch { /* 用户取消 */ }
    busy.current = false;
  };

  const saveCard = () => {
    if (!card) { toast('分享卡生成中，稍等一下'); return; }
    const a = document.createElement('a');
    a.href = card;
    a.download = 'GitLook-分享卡.png';
    a.click();
    toast('分享卡已保存，可长按预览图存相册');
  };

  return (
    <div className="sheet-mask" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>分享 GitLook 给朋友 <button className="x" onClick={onClose}>✕</button></h3>
        <p className="hint">
          发的是<b>正式版地址</b>，朋友点开就能刷，也能添加到手机桌面当 App 用，不用注册。
        </p>
        {card && <img className="share-card-img" src={card} alt="GitLook 分享卡（扫码打开正式版）" />}
        <div className="share-grid">
          <button className="share-opt" onClick={systemShare}>
            <span className="ball" style={{ background: '#f4845f' }}>↗</span>系统分享<small>选微信等 App</small>
          </button>
          <button className="share-opt" onClick={() => copy(APP_URL, '正式版链接已复制')}>
            <span className="ball" style={{ background: '#14161a' }}>🔗</span>复制链接<small>正式版地址</small>
          </button>
          <button className="share-opt" onClick={saveCard}>
            <span className="ball" style={{ background: '#7c3aed' }}>⬇</span>保存分享卡<small>带二维码图片</small>
          </button>
        </div>
        <div className="share-preview">
          <span className="lbl">分享文案预览</span>
          {APP_SHARE_TEXT}
        </div>
      </div>
    </div>
  );
}
