// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rainDelayTitle, StatusPanel } from './StatusPanel';

describe('StatusPanel', () => {
  it('frames an outage as a rain delay while the real message stays the announced alert', () => {
    render(<StatusPanel art="rain-delay" title={rainDelayTitle} message="We couldn't load events right now.">
      <button type="button">Try again</button>
    </StatusPanel>);
    expect(screen.getByRole('img', { name: 'Rain falling on a flagstick' })).toBeVisible();
    expect(screen.getByRole('heading', { name: "We're in a rain delay" })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/^We couldn't load events right now\.$/);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  it('shows a lost ball for a gone or broken link and works without an action', () => {
    render(<StatusPanel art="lost-ball" title="Lost ball" message="This event is no longer available." />);
    expect(screen.getByRole('img', { name: 'Magnifying glass searching tall grass for a ball' })).toBeVisible();
    expect(screen.queryByRole('img', { name: 'Rain falling on a flagstick' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
