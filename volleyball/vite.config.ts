import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// GitHub Pages 部署在 /volleyball/ 子路径；换成自定义域名时改这里即可。
export default defineConfig({
  base: '/volleyball/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
