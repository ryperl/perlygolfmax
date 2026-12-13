import { screen, within } from '@testing-library/react';

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** A contest's winner row ("KP · Closest") or its Assassin second row ("KP · 2nd closest · only for Assassin"). */
export function contestRow(label: string, place: '1st' | '2nd'): HTMLElement {
  const rank = place === '1st' ? '(Closest|Longest)$' : '2nd ';
  return screen.getByRole('group', { name: new RegExp(`^${escaped(label)} · ${rank}`, 'u') });
}

/** Whether the contest shows a second-place row at all. */
export function hasSecondRow(label: string): boolean {
  return screen.queryByRole('group', { name: new RegExp(`^${escaped(label)} · 2nd `, 'u') }) !== null;
}

/** A golfer's chip in a contest row; a blocked chip's name also carries its reason ("Avery · Sandy"). */
export function contestChoice(label: string, place: '1st' | '2nd', golferName: string): HTMLElement {
  const name = new RegExp(`^${escaped(golferName)}( · .+)?$`, 'u');
  return within(contestRow(label, place)).getByRole('button', { name });
}

/** The "No one on the green · KP carries" choice for a contest. */
export function noQualifierChoice(label: string): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(`^No one .+ · ${escaped(label)} carries$`, 'u') });
}

/** The result line under a contest's picker. */
export function contestOutcomeText(label: string): string {
  const section = screen.getByRole('region', { name: label });
  return within(section).getByRole('status').textContent;
}
