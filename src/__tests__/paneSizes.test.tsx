import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentChat } from '../features/agent-chat/AgentChat.tsx';
import { createFakeRuntime } from './fakeRuntime.ts';
import { triggerResizeObserverWidth } from './setup.ts';

const KEY = 'agent-chat:pane-widths';
const handle = (name: string) => screen.getByRole('separator', { name });
const saved = () => JSON.parse(window.localStorage.getItem(KEY) ?? '{}');

async function open(layout: 'split' | 'artifact' | 'chat' = 'split') {
  const { container } = render(<AgentChat runtime={createFakeRuntime().runtime} layout={layout} />);
  await screen.findByRole('heading', { name: 'Test Agent' });
  return container.firstElementChild as HTMLElement;
}

/** jsdom has no layout: hand the hook the columns a browser would report. */
function fakeColumns(root: HTMLElement, columns: string, width: number) {
  Object.defineProperty(root, 'clientWidth', { configurable: true, value: width });
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
    const style = real(el, pseudo);
    if (el !== root) return style;
    return new Proxy(style, {
      get: (t, p) => (p === 'gridTemplateColumns' ? columns : Reflect.get(t, p)),
    });
  });
}

function drag(el: HTMLElement, from: number, to: number) {
  fireEvent.pointerDown(el, { button: 0, clientX: from });
  fireEvent.pointerMove(el, { clientX: to });
}

// jsdom has no PointerEvent, so testing-library would drop button and clientX.
class FakePointerEvent extends MouseEvent {}

beforeEach(() => {
  vi.stubGlobal('PointerEvent', FakePointerEvent);
  window.localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => vi.unstubAllGlobals());

describe('resizable panes', () => {
  it('resizes while dragging, and saves only when the drag ends', async () => {
    const root = await open();
    drag(handle('Resize conversations'), 300, 340);
    expect(root.style.getPropertyValue('--history-w')).toContain('304px');
    expect(root).toHaveAttribute('data-resizing');
    expect(saved()).toEqual({});

    fireEvent.pointerUp(handle('Resize conversations'));
    expect(root).not.toHaveAttribute('data-resizing');
    expect(saved()).toEqual({ history: 304 });
    expect(handle('Resize conversations')).toHaveAttribute('aria-valuenow', '304');
  });

  it('widens the inspector when its handle moves left', async () => {
    const root = await open();
    drag(handle('Resize inspector'), 800, 700);
    fireEvent.pointerUp(handle('Resize inspector'));
    expect(root.style.getPropertyValue('--inspector-w')).toContain('580px');
  });

  it('stops where the thread would get too narrow', async () => {
    const root = await open();
    fakeColumns(root, '56px 264px 500px 480px', 1300);
    drag(handle('Resize inspector'), 800, 0);
    fireEvent.pointerUp(handle('Resize inspector'));
    expect(saved()).toEqual({ inspector: 620 }); // 480 + (500 - 360)
  });

  it('never goes below the minimum', async () => {
    await open();
    drag(handle('Resize conversations'), 300, 0);
    fireEvent.pointerUp(handle('Resize conversations'));
    expect(saved()).toEqual({ history: 200 });
  });

  it('resizes the thread in the artifact layout', async () => {
    const root = await open('artifact');
    expect(screen.queryByRole('separator', { name: 'Resize inspector' })).not.toBeInTheDocument();
    drag(handle('Resize thread'), 500, 550);
    fireEvent.pointerUp(handle('Resize thread'));
    expect(root.style.getPropertyValue('--thread-w-narrow')).toContain('490px');
  });

  it('works from the keyboard', async () => {
    const user = userEvent.setup();
    await open();
    act(() => handle('Resize inspector').focus());
    await user.keyboard('{ArrowLeft}');
    expect(saved()).toEqual({ inspector: 496 });
    await user.keyboard('{Home}');
    expect(saved()).toEqual({ inspector: 320 });
  });

  it('ignores a plain click and resets on double click', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ history: 300, inspector: 600 }));
    const root = await open();
    const user = userEvent.setup();
    await user.click(handle('Resize conversations'));
    expect(saved()).toEqual({ history: 300, inspector: 600 });
    await user.dblClick(handle('Resize conversations'));
    expect(saved()).toEqual({ inspector: 600 });
    expect(root.style.getPropertyValue('--history-w')).toBe('');
  });

  it.each(['not json', 'null', '{"history":"wide","inspector":null}'])(
    'falls back to the defaults when storage holds %s',
    async (raw) => {
      window.localStorage.setItem(KEY, raw);
      const root = await open();
      expect(root.style.getPropertyValue('--history-w')).toBe('');
      expect(handle('Resize inspector')).toHaveAttribute('aria-valuenow', '480');
    },
  );

  it('keeps default widths and hides the handles in the compact layout', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ inspector: 900 }));
    const root = await open();
    act(() => triggerResizeObserverWidth(800));
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(root.style.getPropertyValue('--inspector-w')).toBe('');
  });
});
