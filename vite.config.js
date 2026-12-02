import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://127.0.0.1:3100' } },
  build: { outDir: 'dist', rolldownOptions: { input: ['index.html', 'jianghu/index.html', 'market/index.html', 'duel/index.html', 'cqb/index.html'] } }
});
