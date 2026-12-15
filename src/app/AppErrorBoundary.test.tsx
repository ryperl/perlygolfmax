import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '../test/user-event';
import { AppErrorBoundary } from './AppErrorBoundary';

function BrokenScreen(): never {
  throw new Error('Fictional private detail');
}

describe('app error boundary', () => {
  // React reports every caught render error to the console; these failures are deliberate.
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('shows its content untouched while nothing fails', () => {
    render(<AppErrorBoundary><p>Scorecard</p></AppErrorBoundary>);
    expect(screen.getByText('Scorecard')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('explains a failed screen without showing the raw error, and reloads only when asked', async () => {
    const onReload = vi.fn();
    render(<AppErrorBoundary onReload={onReload}><BrokenScreen /></AppErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('This screen could not open');
    expect(screen.getByRole('alert')).not.toHaveTextContent('Fictional private detail');
    expect(onReload).not.toHaveBeenCalled();
    await setupUser().click(screen.getByRole('button', { name: 'Reload' }));
    expect(onReload).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Reloading…' })).toBeDisabled();
  });

  it('keeps the message on the same address and recovers on another', () => {
    const { rerender } = render(<AppErrorBoundary resetKey="#rounds"><BrokenScreen /></AppErrorBoundary>);
    rerender(<AppErrorBoundary resetKey="#rounds"><p>Events</p></AppErrorBoundary>);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(<AppErrorBoundary resetKey="#events"><p>Events</p></AppErrorBoundary>);
    expect(screen.getByText('Events')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the message again when the next screen also fails', () => {
    const { rerender } = render(<AppErrorBoundary resetKey="#rounds"><BrokenScreen /></AppErrorBoundary>);
    rerender(<AppErrorBoundary resetKey="#group"><BrokenScreen /></AppErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('This screen could not open');
  });
});
