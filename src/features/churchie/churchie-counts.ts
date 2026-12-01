export interface ChurchieCountTexts {
  readonly sandyCount: string;
  readonly otherDots: string;
}

export function churchieCount(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

export function validChurchieCounts(counts: ChurchieCountTexts): boolean {
  return churchieCount(counts.sandyCount) !== null && churchieCount(counts.otherDots) !== null;
}
