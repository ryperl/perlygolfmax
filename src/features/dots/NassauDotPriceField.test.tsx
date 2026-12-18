import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupUser } from '../../test/user-event';
import { NassauDotPriceField } from './NassauDotPriceField';
import type { NassauDotPriceDraft } from './nassau-dot-price';

function PriceForm({ frontMinor = 500 }: { readonly frontMinor?: number | null }) {
  const [price, setPrice] = useState<NassauDotPriceDraft>({ kind: 'half-front' });
  return <NassauDotPriceField price={price} frontMinor={frontMinor} onChange={setPrice} />;
}

describe('NassauDotPriceField', () => {
  it('starts at half the Front stake and shows what a dot is worth', () => {
    render(<PriceForm />);
    expect(screen.getByRole('radio', { name: '50% of the front stake' })).toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Price per dot' })).toHaveAccessibleDescription('$2.50 a dot');
    expect(screen.queryByLabelText('$ per dot')).not.toBeInTheDocument();
  });

  it('switches to a set price by keyboard and reads back the typed amount', async () => {
    const user = setupUser();
    render(<PriceForm />);
    await user.tab();
    expect(screen.getByRole('radio', { name: '50% of the front stake' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Set price' })).toBeChecked();
    await user.type(screen.getByLabelText('$ per dot'), '1');
    expect(screen.getByLabelText('$ per dot')).toHaveAccessibleDescription('$1.00 a dot');
  });

  it('asks for the Front stake first when it is not a valid amount yet', () => {
    render(<PriceForm frontMinor={null} />);
    expect(screen.getByText('Set the Nassau Front stake first')).toBeVisible();
  });
});
