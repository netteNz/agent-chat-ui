import React from 'react';
import { Button } from '../../components/core/Button.tsx';
import { PaneHeader } from '../../components/panes/PaneHeader.tsx';

interface Props {
  /** The Benchmarks view is on screen; the fallback must not cover the chat otherwise. */
  active: boolean;
  children: React.ReactNode;
}

/**
 * Keeps a failed chunk load or a render error in the Benchmarks pane from blanking the app.
 * Loaded eagerly, unlike the pane it wraps.
 */
export class BenchmarksBoundary extends React.Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (!this.props.active) return null;
    return (
      <main
        aria-label="Benchmarks"
        className="col-start-3 row-start-1 flex flex-col min-w-0 min-h-0 bg-surface-app"
      >
        <PaneHeader>
          <h1 className="m-0 text-body font-semibold text-fg-1">Benchmarks</h1>
        </PaneHeader>
        <div role="alert" className="p-4 flex flex-col items-start gap-3 text-ui">
          <strong className="font-semibold text-fg-1">Benchmarks couldn’t be shown.</strong>
          <span className="text-fg-3">
            Reload the page to try again. Reloading clears anything you haven’t sent.
          </span>
          {/* A reload, not a retry: React.lazy caches the failure, and a rebuild renames chunks. */}
          <Button icon="rotate-ccw" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        </div>
      </main>
    );
  }
}
