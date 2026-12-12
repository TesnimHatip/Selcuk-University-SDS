import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Pre-bundle the lazily loaded chart library so the first visit to the
  // analysis page does not trigger a dev-server re-optimisation and reload.
  optimizeDeps: { include: ['recharts'] },
  server: {
    port: 5173,
    // In development the API is reached through this proxy, so the browser only
    // ever talks to the Vite origin and no backend secret is involved.
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
});
