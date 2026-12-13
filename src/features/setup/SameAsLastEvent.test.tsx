import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SameAsLastEvent } from './SameAsLastEvent';

describe('same as last event', () => {
  it('reads the previous roster only when tapped and reports what was added', async () => {
    const loadPlayerIds = vi.fn().mockResolvedValue(['a', 'b']);
    const onLoaded = vi.fn().mockReturnValue('Added 2 golfers from Fictional Spring.');
    render(<SameAsLastEvent source={{ name: 'Fictional Spring', loadPlayerIds }} disabled={false} onLoaded={onLoaded} />);
    expect(loadPlayerIds).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(onLoaded).toHaveBeenCalledWith(['a', 'b']);
    expect(screen.getByRole('status')).toHaveTextContent('Added 2 golfers from Fictional Spring.');
  });

  it('explains a failed read and lets the organizer try again', async () => {
    const loadPlayerIds = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
    const onLoaded = vi.fn().mockReturnValue('Everyone from Fictional Spring is already in this event.');
    render(<SameAsLastEvent source={{ name: 'Fictional Spring', loadPlayerIds }} disabled={false} onLoaded={onLoaded} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load the golfers from Fictional Spring.");
    expect(onLoaded).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Same as last event' }));
    expect(screen.getByRole('status')).toHaveTextContent('already in this event');
  });
});
