import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HowThisWorks } from './HowThisWorks';

describe('HowThisWorks', () => {
  it('shows the summary and keeps the explanation folded until opened', async () => {
    render(<HowThisWorks summary="Group 2 is yours.">You can view every group.</HowThisWorks>);
    expect(screen.getByText('Group 2 is yours.')).toBeVisible();
    expect(screen.getByText('You can view every group.')).not.toBeVisible();
    await userEvent.setup().click(screen.getByText('How this works'));
    expect(screen.getByText('You can view every group.')).toBeVisible();
  });

  it('renders only the expander when there is no summary line', () => {
    const { container } = render(<HowThisWorks>Rules text.</HowThisWorks>);
    expect(container.querySelector('.how-this-works-summary')).toBeNull();
    expect(screen.getByText('How this works')).toBeInTheDocument();
  });
});
