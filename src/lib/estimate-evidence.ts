import type { EstimateRange } from './types.ts';

interface Totals {
  analyzedChars: number;
  aiChars: number;
  units: number;
  aiUnits: number;
}

// Older reports have only totals. Never reconstruct classifications by guessing
// from the percentage, or attach a saved range to different source text.
export function readEstimateRanges(
  value: unknown,
  source: string,
  totals: Totals,
): EstimateRange[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length !== totals.units ||
    value.length > 16 ||
    !value.length
  )
    return undefined;
  const ranges: EstimateRange[] = [];
  let previousEnd = 0,
    analyzedChars = 0,
    aiChars = 0,
    aiUnits = 0;
  for (const range of value) {
    if (!range || typeof range !== 'object') return undefined;
    const { start, end, chars, ai } = range;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      !Number.isSafeInteger(chars) ||
      start < previousEnd ||
      start >= end ||
      end > source.length ||
      chars < 1 ||
      typeof ai !== 'boolean'
    )
      return undefined;
    // An offset strictly inside a surrogate pair cannot be a boundary from the classifier.
    if (splitsPair(source, start) || splitsPair(source, end)) return undefined;
    if (
      Array.from(source.slice(start, end).replace(/\s/gu, '')).length !== chars
    )
      return undefined;
    ranges.push({ start, end, chars, ai });
    previousEnd = end;
    analyzedChars += chars;
    if (ai) {
      aiChars += chars;
      aiUnits++;
    }
  }
  return analyzedChars === totals.analyzedChars &&
    aiChars === totals.aiChars &&
    aiUnits === totals.aiUnits
    ? ranges
    : undefined;
}

function splitsPair(text: string, index: number): boolean {
  const before = text.charCodeAt(index - 1),
    after = text.charCodeAt(index);
  return (
    before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
  );
}
