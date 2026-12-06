import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

type ResizeCallbackEntry = {
  target: Element;
  callback: ResizeObserverCallback;
  observer: ResizeObserver;
};

const activeObservers: ResizeCallbackEntry[] = [];

class MockResizeObserver implements ResizeObserver {
  private callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element): void {
    activeObservers.push({
      target,
      callback: this.callback,
      observer: this,
    });
  }

  unobserve(target: Element): void {
    for (let i = activeObservers.length - 1; i >= 0; i--) {
      if (activeObservers[i]?.observer === this && activeObservers[i]?.target === target) {
        activeObservers.splice(i, 1);
      }
    }
  }

  disconnect(): void {
    for (let i = activeObservers.length - 1; i >= 0; i--) {
      if (activeObservers[i]?.observer === this) {
        activeObservers.splice(i, 1);
      }
    }
  }
}

export function triggerResizeObserverWidth(width: number): void {
  for (const entry of activeObservers) {
    entry.target.getBoundingClientRect = () =>
      ({
        width,
        height: 900,
        top: 0,
        left: 0,
        bottom: 900,
        right: width,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    entry.callback(
      [
        {
          target: entry.target,
          contentRect: {
            width,
            height: 900,
            top: 0,
            left: 0,
            bottom: 900,
            right: width,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          } as DOMRectReadOnly,
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        },
      ],
      entry.observer,
    );
  }
}

Object.defineProperty(window, 'ResizeObserver', {
  writable: true,
  configurable: true,
  value: MockResizeObserver,
});

if (!navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: {
      writeText: vi.fn().mockResolvedValue(undefined),
    },
  });
}

afterEach(() => {
  cleanup();
  activeObservers.length = 0;
  window.history.replaceState(null, '', '/');
});
