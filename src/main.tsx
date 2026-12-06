import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/index.css';
import { App } from './App.tsx';
import type { AgentRuntime } from './features/agent-chat/runtime/adapter.ts';

async function boot() {
  let runtime: AgentRuntime | undefined;
  // DEV gate: `import.meta.env.DEV` is a compile-time constant, so in production builds the
  // whole branch (and the dynamically imported mock) is dead code and never reaches dist/.
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('mock') === '1') {
    const { createMockRuntime } = await import('./dev/mockRuntime.ts');
    runtime = createMockRuntime();
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App runtime={runtime} />
    </StrictMode>,
  );
}

void boot();
