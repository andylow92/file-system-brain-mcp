import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // The markdown renderer (react-markdown + katex + highlight.js) is an
    // intentional, lazy-loaded chunk; keep it out of the warning threshold.
    chunkSizeWarningLimit: 700,
  },
  server: {
    port: 5173,
    proxy: {
      // Keep the browser's Host header (no `changeOrigin`): the API's request
      // guard compares it with Origin to turn away other websites.
      '/api': {
        target: 'http://127.0.0.1:3001',
      },
    },
  },
});
