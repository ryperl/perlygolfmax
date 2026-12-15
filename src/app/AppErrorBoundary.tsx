import { Component } from 'react';
import type { ReactNode } from 'react';
import { reloadApp } from './reload-app';

interface AppErrorBoundaryProps {
  readonly children: ReactNode;
  /** The current address. Moving to another screen clears the failure and tries rendering again. */
  readonly resetKey?: string | undefined;
  readonly onReload?: (() => void) | undefined;
}

interface AppErrorBoundaryState {
  readonly failed: boolean;
  readonly reloading: boolean;
}

const working: AppErrorBoundaryState = { failed: false, reloading: false };

/**
 * Keeps a failed screen from blanking the whole app, because React removes everything when nothing catches an error.
 * The usual cause is a tab left open across a deployment: its screen files no longer exist, and only a reload finds
 * the new ones. The reload is always the golfer's choice, never automatic, so it cannot loop.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = working;

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { failed: true, reloading: false };
  }

  override componentDidUpdate(previous: AppErrorBoundaryProps) {
    const moved = previous.resetKey !== this.props.resetKey;
    if (this.state.failed && moved) this.setState(working);
  }

  private readonly reload = () => {
    this.setState({ reloading: true });
    const reload = this.props.onReload ?? (() => { void reloadApp(); });
    reload();
  };

  override render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel app-error" role="alert">
      <h1>This screen could not open</h1>
      <p>The app may have been updated, or the connection dropped. Reload to try again.</p>
      <p>Saved scores are safe. You will need to re-enter anything you had not saved.</p>
      <button type="button" className="button-primary" disabled={this.state.reloading} onClick={this.reload}>
        {this.state.reloading ? 'Reloading…' : 'Reload'}
      </button>
    </section>;
  }
}
