// 本地存储：收藏 / 喜欢 / 私人笔记 / 关注作者（纯前端版，无服务端）
import { useEffect, useState } from 'react';

export interface SavedRepo {
  full: string;
  name: string;
  owner: string;
  avatar: string;
  desc: string;
  stars: number;
  lang: string | null;
  note?: string;
  at: number;
}

function load<T>(key: string, fallback: T): T {
  try {
    // 改名 GitLook 后新 key 为 gl-*，兼容读取旧 GitBook 时代的 gb-* 数据
    const raw = localStorage.getItem(key) ?? localStorage.getItem(key.replace(/^gl-/, 'gl-'));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

type Listener = () => void;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

export const store = {
  favorites: load<SavedRepo[]>('gl-favorites', []),
  likes: load<SavedRepo[]>('gl-likes', []),
  follows: load<string[]>('gl-follows', []),
  history: load<string[]>('gl-history', []),

  toggle(list: 'favorites' | 'likes', repo: SavedRepo): boolean {
    const arr = store[list];
    const idx = arr.findIndex((r) => r.full === repo.full);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.unshift({ ...repo, at: Date.now() });
    save(`gl-${list}`, arr);
    emit();
    return idx < 0;
  },
  has(list: 'favorites' | 'likes', full: string) {
    return store[list].some((r) => r.full === full);
  },
  setNote(full: string, note: string) {
    for (const list of ['favorites', 'likes'] as const) {
      const item = store[list].find((r) => r.full === full);
      if (item) { item.note = note; save(`gl-${list}`, store[list]); }
    }
    // 笔记单独存一份，未收藏也能记
    const notes = load<Record<string, string>>('gl-notes', {});
    if (note) notes[full] = note; else delete notes[full];
    save('gl-notes', notes);
    emit();
  },
  getNote(full: string): string {
    return load<Record<string, string>>('gl-notes', {})[full] || '';
  },
  toggleFollow(owner: string): boolean {
    const idx = store.follows.indexOf(owner);
    if (idx >= 0) store.follows.splice(idx, 1);
    else store.follows.unshift(owner);
    save('gl-follows', store.follows);
    emit();
    return idx < 0;
  },
  /** 移除失效项目（原仓库已被 GitHub 删除），收藏+喜欢一起清，返回清掉的项目数 */
  removeSaved(fulls: string[]): number {
    const set = new Set(fulls);
    const removed = [...set].filter((f) =>
      store.favorites.some((r) => r.full === f) || store.likes.some((r) => r.full === f)).length;
    for (const list of ['favorites', 'likes'] as const) {
      const before = store[list].length;
      store[list] = store[list].filter((r) => !set.has(r.full));
      if (store[list].length !== before) save(`gl-${list}`, store[list]);
    }
    if (removed) emit();
    return removed;
  },
  /** 仓库改名/转移后同步收藏条目的新名字 */
  renameSaved(oldFull: string, newFull: string) {
    const [owner, name] = newFull.split('/');
    for (const list of ['favorites', 'likes'] as const) {
      let changed = false;
      for (const r of store[list]) {
        if (r.full === oldFull) { r.full = newFull; r.owner = owner; r.name = name; changed = true; }
      }
      if (changed) save(`gl-${list}`, store[list]);
    }
    emit();
  },
  pushHistory(full: string) {
    store.history = [full, ...store.history.filter((h) => h !== full)].slice(0, 50);
    save('gl-history', store.history);
  },
};

export function useStoreTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
}

export function toSaved(repo: {
  full_name: string; name: string;
  owner: { login: string; avatar_url: string };
  description: string | null; stargazers_count: number; language: string | null;
}): SavedRepo {
  return {
    full: repo.full_name, name: repo.name, owner: repo.owner.login,
    avatar: repo.owner.avatar_url, desc: repo.description || '',
    stars: repo.stargazers_count, lang: repo.language, at: Date.now(),
  };
}
