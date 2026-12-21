// 精致线条图标（颜色走 currentColor，选中态黑色填充/加粗）
import type { ReactNode } from 'react';
const P: Record<string, ReactNode> = {
  home: <><path d="M3.8 10.8 12 3.6l8.2 7.2" /><path d="M5.6 9.4V20a1 1 0 0 0 1 1h3.6v-5.6h3.6V21h3.6a1 1 0 0 0 1-1V9.4" /></>,
  flame: <><path d="M12 2.8c.9 2.9-1.3 4.4-2.7 6C7.9 10.4 7 11.9 7 14.1a5 5 0 0 0 10 0c0-1.9-.8-3.4-1.9-4.8-.4 1-1 1.8-2 2.3.3-3-.1-6.2-1.1-8.8z" /><path d="M12 21a2.7 2.7 0 0 1-2.7-2.8c0-1.5 1-2.4 2.7-3.9 1.7 1.5 2.7 2.4 2.7 3.9A2.7 2.7 0 0 1 12 21z" /></>,
  bookmark: <><path d="M6.8 3.8h10.4a.8.8 0 0 1 .8.8V20.4L12 16l-6 4.4V4.6a.8.8 0 0 1 .8-.8z" /><path d="M9.4 7.6h5.2" /></>,
  user: <><circle cx="12" cy="7.8" r="3.7" /><path d="M4.8 20.4c1.1-3.4 3.8-5.1 7.2-5.1s6.1 1.7 7.2 5.1" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  share: <><circle cx="6" cy="12" r="2.6" /><circle cx="17.5" cy="5.5" r="2.6" /><circle cx="17.5" cy="18.5" r="2.6" /><path d="m8.4 10.8 6.7-4M8.4 13.2l6.7 4" /></>,
  heart: <path d="M12 20.3C6.4 16.6 3.5 13.3 3.5 9.8A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.5 3.2c0 3.5-2.9 6.8-8.5 10.5z" />,
  comment: <path d="M12 4.5c4.7 0 8.5 3.2 8.5 7.2S16.7 19 12 19c-1 0-2-.2-2.9-.5L5 20l1-3.4C4.7 15.2 3.5 13.6 3.5 11.7c0-4 3.8-7.2 8.5-7.2z" />,
  chevL: <path d="m14.5 5.5-6 6.5 6 6.5" />,
  chevR: <path d="m9.5 5.5 6 6.5-6 6.5" />,
};

export default function Icon({ name, size = 22, filled = false, strokeWidth }: {
  name: string; size?: number; filled?: boolean; strokeWidth?: number;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={strokeWidth ?? (filled ? 1.5 : 1.8)}
      strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" style={{ display: 'block' }}>
      {P[name]}
    </svg>
  );
}
