import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Bind IPv4 loopback only; allow Tailscale Serve (*.ts.net) Host headers for tailnet access.
    host: '127.0.0.1',
    allowedHosts: ['.ts.net'],
    // Dev: same-origin /api -> local FastAPI (bound to loopback only).
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
