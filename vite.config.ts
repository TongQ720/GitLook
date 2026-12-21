import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' 让构建产物可部署在 GitHub Pages 的任意子路径下，
// 也可直接解压到本地用静态服务器打开。可用 VITE_BASE 覆盖。
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE || './',
  build: { outDir: 'dist', sourcemap: false },
});
