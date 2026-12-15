import { render, screen, within } from '@testing-library/react';
import { setupUser } from '../../test/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EventsView } from './EventsView';
import type { EventsState } from './EventsView';

const actions = {
  onReload: vi.fn(), onCreate: vi.fn().mockResolvedValue(false),
  view: 'active', onViewChange: vi.fn(), onStatusChange: vi.fn(),
} as const;
describe('EventsView', () => {
  it('shows the loader the app supplies while the directory loads', () => {
    render(<EventsView {...actions} busy={false} notice="" state={{ kind: 'loading' }}
      loadingIndicator={<p role="status">Fictional putt loader</p>} />);
    expect(screen.getByText('Fictional putt loader')).toHaveAttribute('role', 'status');
    expect(screen.queryByText(/All pages must load/)).not.toBeInTheDocument();
  });

  it('falls back to plain loading text when no loader is supplied', () => {
    render(<EventsView {...actions} busy={false} notice="" state={{ kind: 'loading' }} />);
    expect(screen.getByText(/All pages must load before date order is available\./)).toHaveAttribute('role', 'status');
  });

  it('gates optional permanent deletion on organizer authority, explicit API support, ownership and archive status', () => {
    const saved = { id: 'fictional', name: 'Fictional Archived', createdAt: '2026-01-01', role: 'owner', status: 'archived', etag: 'v1' } as const;
    const renderDeletion = vi.fn(() => <button>Fictional permanent deletion</button>);
    const { rerender } = render(<EventsView {...actions} state={{ kind: 'ready',
      page: { events: [saved] }, capabilities: { canCreateEvents: true, canManageCatalog: true } }}
      busy={false} notice="" renderArchivedDeletion={renderDeletion} />);
    expect(renderDeletion).not.toHaveBeenCalled();
    rerender(<EventsView {...actions} state={{ kind: 'ready', page: { events: [saved] },
      capabilities: { canCreateEvents: true, canManageCatalog: true, eventAdministrationSupported: true } }}
      busy={false} notice="" renderArchivedDeletion={renderDeletion} />);
    expect(screen.getByRole('button', { name: 'Fictional permanent deletion' })).toBeVisible();
    rerender(<EventsView {...actions} state={{ kind: 'ready', page: { events: [{ ...saved, role: 'member' }] },
      capabilities: { canCreateEvents: true, canManageCatalog: true, eventAdministrationSupported: true } }}
      busy={false} notice="" renderArchivedDeletion={renderDeletion} />);
    expect(screen.queryByRole('button', { name: 'Fictional permanent deletion' })).not.toBeInTheDocument();
  });
  it('shows a saved event date as calendar text without deriving a date for undated events', () => {
    render(<EventsView {...actions} state={{ kind: 'ready', capabilities: { canCreateEvents: false, canManageCatalog: false },
      page: { events: [{ id: 'fictional', name: 'Fictional Dated', startDate: '2024-02-29', createdAt: '2026-01-01', role: 'owner', status: 'active', etag: 'v1' }] },
    }} busy={false} notice="" />);
    expect(screen.getByText('February 29, 2024')).toHaveAttribute('datetime', '2024-02-29');
    expect(screen.queryByText('January 1, 2026')).not.toBeInTheDocument();
  });
  it('leaves account controls to its hosting controller', () => {
    render(<EventsView {...actions} state={{ kind: 'signed-out' }} busy={false} notice="" />);
    expect(screen.getByText(/Use Sign in above/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Sign (in|out)$/ })).not.toBeInTheDocument();
  });
  it.each([
    { kind: 'unconfigured', message: 'No API configured' },
    { kind: 'loading' },
    { kind: 'error', message: 'Storage unavailable' },
  ] satisfies EventsState[])('shows honest %j state without a create form', (state) => {
    render(<EventsView {...actions} state={state} busy={false} notice="" />);
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument();
    expect(screen.queryByText('Event saved.')).not.toBeInTheDocument();
    if (state.kind === 'error') expect(screen.getByRole('alert')).toHaveTextContent(state.message);
  });
  it('shows empty membership without treating it as invitation or creation authority', () => {
    render(<EventsView {...actions} state={{ kind: 'ready', page: { events: [] }, capabilities: { canCreateEvents: false, canManageCatalog: false } }} busy={false} notice="" />);
    expect(screen.getByText(/No events are available/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Create event' })).not.toBeInTheDocument();
  });
  it('renders authorized saved events and submits a bounded name only through its callback', async () => {
    const user = setupUser();
    render(<EventsView {...actions} state={{
      kind: 'ready', page: { events: [{ id: 'fictional', name: 'Fictional Open', createdAt: '2026-01-01', role: 'owner', status: 'active', etag: 'fictional-v1' }] },
      capabilities: { canCreateEvents: true, canManageCatalog: false },
    }} busy={false} notice="" />);
    expect(screen.getByRole('heading', { name: 'Fictional Open' })).toBeVisible();
    const cardActions = screen.getByRole('group', { name: 'Actions for Fictional Open' });
    expect(cardActions).toHaveClass('event-card-actions');
    expect(within(cardActions).getByRole('link', { name: 'Open Fictional Open' })).toHaveAttribute('href', '#overview?event=fictional');
    expect(within(cardActions).getByRole('button', { name: 'Archive Fictional Open' })).toBeEnabled();
    await user.type(screen.getByLabelText('Event name'), 'Another fictional event');
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(actions.onCreate).toHaveBeenCalledWith('Another fictional event');
    expect(screen.getByLabelText('Event name')).toHaveValue('Another fictional event');
  });

  it('shows the event lists as a segmented control, catalog links as pills and Create event as the main action', () => {
    render(<EventsView {...actions} state={{
      kind: 'ready', page: { events: [{ id: 'fictional', name: 'Fictional Open', createdAt: '2026-01-01', role: 'owner', status: 'active', etag: 'fictional-v1' }] },
      capabilities: { canCreateEvents: true, canManageCatalog: true },
    }} busy={false} notice="" />);
    const lists = screen.getByRole('group', { name: 'Event lists' });
    expect(lists).toHaveClass('segmented');
    expect(within(lists).getByRole('button', { name: 'Active events' })).toHaveAttribute('aria-pressed', 'true');
    const catalogs = within(screen.getByRole('navigation', { name: 'Catalog navigation' })).getAllByRole('link');
    expect(catalogs.map((link) => link.className)).toEqual(['pill-link', 'pill-link']);
    expect(screen.getByRole('link', { name: 'Open Fictional Open' })).toHaveClass('pill-link');
    expect(screen.getByRole('button', { name: 'Create event' })).toHaveClass('button-primary');
    expect(screen.getByRole('button', { name: 'Archive Fictional Open' })).toHaveClass('button-tonal');
  });

  it('clears the submitted name only after the callback confirms a saved event', async () => {
    const user = setupUser();
    const onCreate = vi.fn().mockResolvedValue(true);
    render(<EventsView {...actions} onCreate={onCreate} state={{
      kind: 'ready', page: { events: [] }, capabilities: { canCreateEvents: true, canManageCatalog: false },
    }} busy={false} notice="" />);
    const name = screen.getByLabelText('Event name');
    await user.type(name, 'Fictional Practice');
    await user.click(screen.getByRole('button', { name: 'Create event' }));
    expect(onCreate).toHaveBeenCalledWith('Fictional Practice');
    expect(name).toHaveValue('');
  });

  it('offers archive only for owners and restore only in the owner archived list', async () => {
    const user = setupUser();
    const owned = { id: 'fictional', name: 'Fictional Open', createdAt: '2026-01-01', role: 'owner', status: 'active', etag: 'event-v1' } as const;
    const { rerender } = render(<EventsView {...actions} state={{
      kind: 'ready', page: { events: [owned, { ...owned, id: 'member', name: 'Member Trip', role: 'member' }] }, capabilities: { canCreateEvents: false, canManageCatalog: false },
    }} busy={false} notice="" />);
    await user.click(screen.getByRole('button', { name: 'Archive Fictional Open' }));
    expect(actions.onStatusChange).toHaveBeenCalledWith(owned, 'archived');
    expect(screen.queryByRole('button', { name: 'Archive Member Trip' })).not.toBeInTheDocument();
    const archived = { ...owned, status: 'archived' } as const;
    rerender(<EventsView {...actions} view="archived" state={{
      kind: 'ready', page: { events: [archived] }, capabilities: { canCreateEvents: true, canManageCatalog: false },
    }} busy={false} notice="" />);
    expect(screen.queryByLabelText('Event name')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archived events' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Restore Fictional Open' }));
    expect(actions.onStatusChange).toHaveBeenCalledWith(archived, 'active');
  });
});
