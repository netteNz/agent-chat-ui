import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Dev: same-origin /api -> local FastAPI (bound to loopback only).
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
