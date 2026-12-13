import { render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CatalogClient } from '../../client/catalog';
import { fakeCatalog, fictionalId } from '../../client/catalog.test-support';
import { PrivateRequestError } from '../../client/private-request';
import type { PlayerProfile } from '../../domain/catalog';
import { setupUser, type TestUser } from '../../test/user-event';
import { PasteGolfers } from './PasteGolfers';

function golfer(number: number, displayName: string, index?: string): PlayerProfile {
  const currentIndex = index === undefined ? null : {
    id: fictionalId(500 + number), value: index, effectiveDate: '2026-01-01', source: 'GHIN',
    recordedAt: '2026-01-01T00:00:00Z', recordedBy: { kind: 'public-player-creation' as const, verified: false as const },
    previousObservationId: null,
  };
  return { id: fictionalId(number), displayName, currentIndex, etag: 'player-v1', createdAt: '2026-01-01T00:00:00Z' };
}

const samOrtiz = golfer(1, 'Sam Ortiz', '8.4');
const jamieChen = golfer(2, 'Jamie Chen', '14.2');
const robertFictional = golfer(3, 'Robert Fictional');
const caseyBrooks = golfer(4, 'Casey Brooks', '11.7');
const drewPatel = golfer(5, 'Drew Patel');

/** Holds the roster like the Players step does: created golfers join the saved list and the selection. */
function Harness({ client, initialSelected, onAddSaved, onBusyChange, onSessionExpired }: {
  readonly client: CatalogClient;
  readonly initialSelected: readonly string[];
  readonly onAddSaved: (ids: readonly string[]) => void;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onSessionExpired: (failure: Error) => void;
}) {
  const [players, setPlayers] = useState<readonly PlayerProfile[]>([samOrtiz, jamieChen, robertFictional]);
  const [selectedIds, setSelectedIds] = useState(initialSelected);
  return <>
    <PasteGolfers client={client} players={players} selectedIds={selectedIds} disabled={false}
      onAddSaved={(ids) => {
        onAddSaved(ids);
        setSelectedIds((previous) => [...previous, ...ids]);
      }}
      onCreated={(player) => {
        setPlayers((previous) => [...previous, player]);
        setSelectedIds((previous) => [...previous, player.id]);
      }}
      onBusyChange={onBusyChange} onSessionExpired={onSessionExpired} />
    <p data-testid="selected">{selectedIds.join(' ')}</p>
  </>;
}

function renderPaste(initialSelected: readonly string[] = []) {
  const catalog = fakeCatalog();
  const onAddSaved = vi.fn();
  const onBusyChange = vi.fn();
  const onSessionExpired = vi.fn();
  render(<Harness client={catalog} initialSelected={initialSelected} onAddSaved={onAddSaved}
    onBusyChange={onBusyChange} onSessionExpired={onSessionExpired} />);
  return { catalog, onAddSaved, onBusyChange, onSessionExpired, user: setupUser() };
}

async function pasteAndCheck(user: TestUser, text: string) {
  await user.click(screen.getByRole('button', { name: 'Paste a list' }));
  await user.click(screen.getByLabelText('One golfer per line'));
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: 'Check list' }));
}

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('pasting a list of golfers in the Players step', () => {
  it('previews saved, new and unreadable lines, each unreadable one with its reason', async () => {
    const { catalog, user } = renderPaste([jamieChen.id]);
    await pasteAndCheck(user, 'Sam Ortiz, 9.1\nJamie Chen\nCasey Brooks, 11.7\nDrew Patel NH\nMorgan Lee\nSam Ortiz');
    expect(screen.getByRole('heading', { name: 'Check the list' })).toHaveFocus();
    expect(section('Saved golfers')).toHaveTextContent('Sam OrtizHI 8.4Saved HI 8.4 kept; pasted HI 9.1');
    expect(section('Saved golfers')).toHaveTextContent('Jamie ChenHI 14.2Already in this event');
    expect(section('New golfers')).toHaveTextContent('Casey BrooksHI 11.7');
    expect(section('New golfers')).toHaveTextContent('Drew PatelNH');
    expect(section('Not added')).toHaveTextContent('Line 5: Morgan LeeNo saved golfer is named Morgan Lee.');
    expect(section('Not added')).toHaveTextContent('Line 6: Sam OrtizListed twice: also on line 1.');
    expect(screen.getByRole('button', { name: 'Add 3 golfers' })).toBeEnabled();
    expect(catalog.createPlayer).not.toHaveBeenCalled();
  });

  it('adds saved golfers and creates new ones with a manual HI, or none for NH', async () => {
    const { catalog, onAddSaved, user } = renderPaste();
    vi.mocked(catalog.createPlayer).mockResolvedValueOnce(caseyBrooks).mockResolvedValueOnce(drewPatel);
    await pasteAndCheck(user, 'Sam Ortiz\nCasey Brooks, 11.7\nDrew Patel NH');
    await user.click(screen.getByRole('button', { name: 'Add 3 golfers' }));
    expect(onAddSaved).toHaveBeenCalledWith([samOrtiz.id]);
    const [withIndex, noHandicap] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(withIndex?.[0]).toBe('Casey Brooks');
    expect(withIndex?.[3]).toEqual(expect.objectContaining({ value: '11.7', source: 'GHIN' }));
    expect(noHandicap?.[0]).toBe('Drew Patel');
    expect(noHandicap).toHaveLength(3);
    expect(await screen.findByRole('status')).toHaveTextContent('Added 3 golfers. Save event workspace');
    expect(screen.getByTestId('selected')).toHaveTextContent([samOrtiz.id, caseyBrooks.id, drewPatel.id].join(' '));
    expect(screen.getByRole('button', { name: 'Paste a list' })).toHaveFocus();
  });

  it('leaves a name close to a saved golfer out until the organizer chooses', async () => {
    const { catalog, onAddSaved, user } = renderPaste();
    await pasteAndCheck(user, 'Rob Fictional, 20.1');
    const choice = within(section('Close to a saved golfer')).getByRole('group', { name: 'Line 1: Rob Fictional' });
    expect(within(choice).getByRole('radio', { name: 'Leave out' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Add 0 golfers' })).toBeDisabled();
    await user.click(within(choice).getByRole('radio', { name: 'Use saved Robert Fictional (HI unknown)' }));
    await user.click(screen.getByRole('button', { name: 'Add 1 golfer' }));
    expect(onAddSaved).toHaveBeenCalledWith([robertFictional.id]);
    expect(catalog.createPlayer).not.toHaveBeenCalled();
  });

  it('keeps the list after an unconfirmed create and retries with the same request id', async () => {
    const { catalog, user } = renderPaste();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(caseyBrooks).mockResolvedValueOnce(drewPatel);
    await pasteAndCheck(user, 'Casey Brooks, 11.7\nDrew Patel NH');
    await user.click(screen.getByRole('button', { name: 'Add 2 golfers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('the names and HIs stay as sent');
    expect(section('Not confirmed yet')).toHaveTextContent('Casey BrooksHI 11.7May not have been created.');
    // The run stops at the uncertain answer, so Drew Patel waits for the retry.
    expect(catalog.createPlayer).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Edit list' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Finish pasted list' }));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const [first, second, third] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(second?.[1]).toBe(first?.[1]);
    expect(third?.[0]).toBe('Drew Patel');
    expect(await screen.findByRole('status')).toHaveTextContent('Added 2 golfers.');
  });

  it('retries an unconfirmed golfer even after an earlier create makes its name read as close to a saved one', async () => {
    const { catalog, user } = renderPaste();
    const samFictional = golfer(6, 'Sam Fictional');
    vi.mocked(catalog.createPlayer).mockResolvedValueOnce(samFictional).mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(golfer(7, 'Samuel Fictional'));
    await pasteAndCheck(user, 'Sam Fictional NH\nSamuel Fictional NH');
    await user.click(screen.getByRole('button', { name: 'Add 2 golfers' }));
    expect(await screen.findByRole('region', { name: 'Not confirmed yet' })).toHaveTextContent('Samuel Fictional');
    // Sam Fictional now exists, so the live preview reads Samuel as close to him; the retry still sends Samuel.
    expect(section('Close to a saved golfer')).toHaveTextContent('Line 2: Samuel Fictional');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const [, uncertain, retry] = vi.mocked(catalog.createPlayer).mock.calls;
    expect(retry?.[0]).toBe('Samuel Fictional');
    expect(retry?.[1]).toBe(uncertain?.[1]);
    expect(await screen.findByRole('status')).toHaveTextContent('Added 2 golfers.');
  });

  it('keeps an earlier refusal to correct after a retry of an uncertain golfer succeeds', async () => {
    const { catalog, user } = renderPaste();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'))
      .mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(caseyBrooks);
    await pasteAndCheck(user, 'Drew Patel NH\nCasey Brooks, 11.7');
    await user.click(screen.getByRole('button', { name: 'Add 2 golfers' }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('or edit the list');
    expect(section('New golfers')).toHaveTextContent("Drew PatelNHCouldn't add this golfer.");
    expect(screen.queryByRole('region', { name: 'Not confirmed yet' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit list' })).toBeEnabled();
  });

  it('drops a refusal once the organizer picks the saved golfer instead', async () => {
    const { catalog, onAddSaved, user } = renderPaste();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'));
    await pasteAndCheck(user, 'Rob Fictional NH');
    const choice = () => screen.getByRole('group', { name: 'Line 1: Rob Fictional' });
    await user.click(within(choice()).getByRole('radio', { name: 'New golfer Rob Fictional (NH)' }));
    await user.click(screen.getByRole('button', { name: 'Add 1 golfer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not every golfer was added');
    await user.click(within(choice()).getByRole('radio', { name: 'Use saved Robert Fictional (HI unknown)' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add 1 golfer' }));
    expect(onAddSaved).toHaveBeenCalledWith([robertFictional.id]);
    expect(await screen.findByRole('status')).toHaveTextContent('Added 1 golfer.');
  });

  it('goes on past a golfer the catalog refused, and lets the list be edited', async () => {
    const { catalog, user } = renderPaste();
    vi.mocked(catalog.createPlayer).mockRejectedValueOnce(new PrivateRequestError(400, 'invalid'))
      .mockResolvedValueOnce(caseyBrooks);
    await pasteAndCheck(user, 'Drew Patel NH\nCasey Brooks, 11.7');
    await user.click(screen.getByRole('button', { name: 'Add 2 golfers' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('or edit the list');
    expect(section('New golfers')).toHaveTextContent("Drew PatelNHCouldn't add this golfer.");
    expect(section('Saved golfers')).toHaveTextContent('Casey BrooksHI 11.7Already in this event');
    await user.click(screen.getByRole('button', { name: 'Edit list' }));
    expect(screen.getByLabelText('One golfer per line')).toHaveFocus();
  });

  it('hands an expired session to the workspace and reports busy while adding', async () => {
    const { catalog, onBusyChange, onSessionExpired, user } = renderPaste();
    const expired = new PrivateRequestError(401, 'Sign in again.');
    vi.mocked(catalog.createPlayer).mockRejectedValue(expired);
    await pasteAndCheck(user, 'Drew Patel NH');
    await user.click(screen.getByRole('button', { name: 'Add 1 golfer' }));
    expect(onSessionExpired).toHaveBeenCalledWith(expired);
    await waitFor(() => {
      expect(onBusyChange.mock.calls.map(([busy]) => busy as boolean)).toEqual([false, true, false]);
    });
  });
});
