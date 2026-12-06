import { AgentChat } from './features/agent-chat/AgentChat.tsx';
import type { AgentRuntime } from './features/agent-chat/runtime/adapter.ts';

export function App({ runtime }: { runtime?: AgentRuntime }) {
  return <AgentChat runtime={runtime} />;
}

export default App;
