import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LoadingGolfer } from './LoadingGolfer';

describe('LoadingGolfer', () => {
  it('announces only the status text and hides the drawing from assistive technology', () => {
    const { container } = render(<LoadingGolfer label="Loading events…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading events…');
    const art = container.querySelector('svg');
    expect(art).toHaveAttribute('aria-hidden', 'true');
    expect(art).toHaveAttribute('focusable', 'false');
  });

  it('shows whatever wait the page names', () => {
    render(<LoadingGolfer label="Loading your events…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading your events…');
  });
});
