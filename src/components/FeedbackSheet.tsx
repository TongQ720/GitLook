import { useMemo, useRef, useState } from 'react';

const TYPES = ['功能建议', '问题报错', '内容问题', '其他'] as const;
type FeedbackType = (typeof TYPES)[number];

const ISSUE_NEW_URL = 'https://github.com/TongQ720/GitLook/issues/new';

/** 把 UA 简化成一句人话：系统 / 浏览器 / 屏幕 / 语言 / 是否桌面 App 形式 */
function deviceSummary(): string {
  const ua = navigator.userAgent;
  const os =
    /iphone/i.test(ua) ? 'iPhone'
    : /ipad/i.test(ua) ? 'iPad'
    : /android/i.test(ua) ? 'Android'
    : /macintosh|mac os x/i.test(ua) ? 'macOS'
    : /windows/i.test(ua) ? 'Windows'
    : /linux/i.test(ua) ? 'Linux'
    : '未知系统';
  const browser =
    /micromessenger/i.test(ua) ? '微信内置浏览器'
    : /edg\//i.test(ua) ? 'Edge'
    : /crios|chrome\//i.test(ua) ? 'Chrome'
    : /fxios|firefox\//i.test(ua) ? 'Firefox'
    : /safari\//i.test(ua) ? 'Safari'
    : '未知浏览器';
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone
      ? '桌面 App 形式'
      : '浏览器打开';
  return `${os} · ${browser} · 屏幕 ${window.screen.width}×${window.screen.height} · ${navigator.language} · ${standalone}`;
}

interface Props {
  onClose: () => void;
  toast: (msg: string) => void;
}

/**
 * 用户反馈：生成预填 GitHub Issue 链接打开（作者在 GitHub 第一时间收到通知），
 * 无 GitHub 账号可复制反馈内容发给作者。
 */
export default function FeedbackSheet({ onClose, toast }: Props) {
  const [type, setType] = useState<FeedbackType>('问题报错');
  const [desc, setDesc] = useState('');
  // 自动带当前路由，用户可改（比如问题出在别的页面）
  const [page, setPage] = useState(() => location.hash || '#/');
  const [contact, setContact] = useState('');
  const device = useMemo(deviceSummary, []);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const buildText = () => {
    const title = `[反馈][${type}] ${desc.trim().split('\n')[0].slice(0, 60) || '（未填写）'}`;
    const body = [
      `## 反馈类型`,
      type,
      '',
      `## 问题描述`,
      desc.trim() || '（未填写）',
      '',
      `## 所在页面`,
      page.trim() || '（未填写）',
      '',
      `## 联系方式（选填）`,
      contact.trim() || '（未留）',
      '',
      `## 设备信息（自动）`,
      device,
      '',
      `---`,
      `由 GitLook 应用内「反馈问题」提交`,
    ].join('\n');
    return { title, body };
  };

  const validate = () => {
    if (!desc.trim()) {
      toast('先写一下问题描述');
      descRef.current?.focus();
      return false;
    }
    return true;
  };

  const submit = () => {
    if (!validate()) return;
    const { title, body } = buildText();
    const url =
      `${ISSUE_NEW_URL}?title=${encodeURIComponent(title)}` +
      `&body=${encodeURIComponent(body)}&labels=feedback`;
    window.open(url, '_blank', 'noopener');
    toast('已打开 GitHub，确认无误后点提交即可');
  };

  const copyFeedback = async () => {
    if (!validate()) return;
    const { title, body } = buildText();
    try {
      await navigator.clipboard.writeText(`${title}\n\n${body}`);
      toast('反馈内容已复制，可粘贴发给作者');
    } catch {
      toast('复制失败，请长按选中文字手动复制');
    }
  };

  return (
    <div className="sheet-mask" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>反馈问题 <button className="x" onClick={onClose}>✕</button></h3>
        <p className="hint">
          提交后会打开 GitHub 并预填好内容，点提交作者就能第一时间收到。
          没有 GitHub 账号也没关系，用下面的「复制反馈内容」发给作者即可。
        </p>
        <p className="feedback-privacy">
          ⚠️ 隐私提示：通过 GitHub 提交的反馈会<b>公开发布</b>，任何人都能看到，
          请不要填写手机号、密码、Token 等敏感信息；联系方式也建议只留愿意公开的。
        </p>

        <div className="feedback-label">反馈类型</div>
        <div className="feedback-types">
          {TYPES.map((t) => (
            <button
              key={t}
              className={type === t ? 'chip on' : 'chip'}
              onClick={() => setType(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="feedback-label">问题描述 <span className="req">*</span></div>
        <textarea
          ref={descRef}
          className="feedback-textarea"
          placeholder="比如：点开某个项目详情页，效果图一直加载不出来；或者希望增加某个功能…"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          rows={5}
        />

        <div className="feedback-label">所在页面（自动带入，可修改）</div>
        <input
          className="feedback-input"
          value={page}
          onChange={(e) => setPage(e.target.value)}
          placeholder="#/repo/owner/name"
        />

        <div className="feedback-label">联系方式（选填，愿意公开的）</div>
        <input
          className="feedback-input"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="如 GitHub 用户名 / 邮箱，可留空"
        />

        <div className="feedback-label">设备信息（自动）</div>
        <p className="feedback-device">{device}</p>

        <div className="feedback-actions">
          <button className="btn-red" onClick={submit}>去 GitHub 提交</button>
          <button className="btn-ghost" onClick={copyFeedback}>复制反馈内容</button>
        </div>
      </div>
    </div>
  );
}
