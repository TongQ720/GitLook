// 精致线条图标（颜色走 currentColor，选中态黑色填充/加粗）
import type { ReactNode } from 'react';
const P: Record<string, ReactNode> = {
  // 底栏四图标与正式版同款 Lucide 线条路径
  home: <><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>,
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  bookmark: <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />,
  user: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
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
