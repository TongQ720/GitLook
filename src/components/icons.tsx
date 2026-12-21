// 线条描边图标（与完整版一致的分布，颜色走 currentColor / 品牌蓝）
import type { ReactNode } from 'react';
const P: Record<string, ReactNode> = {
  home: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  flame: <path d="M12 3c1 3-1.5 4.5-2.8 6C7.8 10.6 7 12 7 14a5 5 0 0 0 10 0c0-1.8-.8-3.2-1.8-4.6-.4 1-1 1.7-2 2.2.3-2.9-.2-6-1.2-8.6z" />,
  bookmark: <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z" />,
  user: <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  share: <><circle cx="6" cy="12" r="2.6" /><circle cx="17.5" cy="5.5" r="2.6" /><circle cx="17.5" cy="18.5" r="2.6" /><path d="m8.4 10.8 6.7-4M8.4 13.2l6.7 4" /></>,
  heart: <path d="M12 20.3C6.4 16.6 3.5 13.3 3.5 9.8A4.6 4.6 0 0 1 12 6.6a4.6 4.6 0 0 1 8.5 3.2c0 3.5-2.9 6.8-8.5 10.5z" />,
  comment: <path d="M12 4.5c4.7 0 8.5 3.2 8.5 7.2S16.7 19 12 19c-1 0-2-.2-2.9-.5L5 20l1-3.4C4.7 15.2 3.5 13.6 3.5 11.7c0-4 3.8-7.2 8.5-7.2z" />,
  chevL: <path d="m14.5 5.5-6 6.5 6 6.5" />,
  chevR: <path d="m9.5 5.5 6 6.5-6 6.5" />,
};

export default function Icon({ name, size = 22, filled = false }: { name: string; size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={filled ? 0 : 1.8} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" style={{ display: 'block' }}>
      {P[name]}
    </svg>
  );
}
