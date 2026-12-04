import type { Report } from '../lib/types.ts';

export const ADVANCED_LIMITS = { dailyCalls: 20, sentences: 12, perSentence: 600, totalCharacters: 4_800 } as const;

export interface AdvancedExcerpt {
  id: string;
  parts: string[];
}

// This pure function is shared by the consent preview and the provider request.
export function advancedScope(report: Report): AdvancedExcerpt[] {
  const excerpts: AdvancedExcerpt[] = [];
  let remaining = Number(ADVANCED_LIMITS.totalCharacters);
  for (const sentence of report.sentences) {
    if (!remaining || excerpts.length === ADVANCED_LIMITS.sentences) break;
    if (sentence.status === 'excluded') continue;
    let position = sentence.start;
    let allowance = Math.min(remaining, ADVANCED_LIMITS.perSentence);
    const parts: string[] = [];
    function addPart(end: number) {
      if (!allowance || position >= end) return;
      const characters = Array.from(report.text.slice(position, end).trim()).slice(0, allowance);
      if (!characters.length) return;
      parts.push(characters.join(''));
      allowance -= characters.length;
      remaining -= characters.length;
    }
    for (const excluded of sentence.excludedRanges ?? []) {
      addPart(excluded.start);
      position = Math.max(position, excluded.end);
    }
    addPart(sentence.end);
    if (parts.length) excerpts.push({ id: sentence.id, parts });
  }
  return excerpts;
}
