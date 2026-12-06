import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Skip Vitest's parent-dir package lookup probe so sandboxed workspaces without a root package.json don't EPERM.
const nodeProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
if (nodeProcess?.env) {
  nodeProcess.env.VITEST_SKIP_INSTALL_CHECKS ??= '1';
}

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    css: false,
  },
});
