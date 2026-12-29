import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

// 独立于应用构建的纯静态官网配置：构建到 website/dist/，不影响应用自己的 npm run build 与首屏预算。
export default defineConfig({
  root,
  base: '/',
  publicDir: 'public',
  server: { port: 5185 },
  preview: { port: 5185 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        download: resolve(root, 'download/index.html'),
        privacy: resolve(root, 'privacy/index.html'),
        changelog: resolve(root, 'changelog/index.html'),
        hfut: resolve(root, 'hfut/index.html'),
        ai4s: resolve(root, 'ai4s/index.html'),
        android: resolve(root, 'android/index.html')
      }
    }
  }
});
