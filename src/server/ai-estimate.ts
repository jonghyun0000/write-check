import {
  AI_ESTIMATE_VERSION,
  type AiEstimate,
  type EstimateRange,
  type Report,
} from '../lib/types.ts';

const MAX_UNITS = 16;
const MAX_CHARS = 230;
const MIN_CHARS = 45;
const MIN_HANGUL = 25;
const HANGUL_SHARE = 0.4;

type Passage = { start: number; end: number; sentenceEnds: number[] };
type Unit = { text: string; start: number; chars: number };
type Classifier = (segments: string[]) => Promise<(boolean | null)[]>;

// Keep original UTF-16 offsets. An exclusion always ends a passage so the two sides
// of a citation never become a new sentence for the model.
function passages(report: Report): Passage[] {
  const blocks: Passage[] = [];
  let block: Passage | undefined;
  let previousParagraph = -1;

  function append(start: number, end: number) {
    if (start >= end) return;
    if (block) block.end = end;
    else {
      block = { start, end, sentenceEnds: [] };
      blocks.push(block);
    }
  }

  for (const s of report.sentences) {
    if (s.paragraph !== previousParagraph || s.status === 'excluded')
      block = undefined;
    previousParagraph = s.paragraph;
    if (s.status === 'excluded') continue;
    let cursor = s.start;
    for (const range of s.excludedRanges ?? []) {
      append(cursor, range.start);
      block = undefined;
      cursor = range.end;
    }
    append(cursor, s.end);
    block?.sentenceEnds.push(s.end);
  }
  return blocks;
}

// Count non-whitespace code points, retaining original offsets to preserve punctuation,
// spacing, and supplementary-plane characters when reconstructing each model input.
function splitPassage(
  source: string,
  passage: Passage,
  candidates: Unit[],
): number {
  const offsets: number[] = [];
  const sentenceStops = new Set(passage.sentenceEnds);
  const sentenceBreaks = new Set<number>();
  const wordBreaks = new Set<number>();
  let offset = passage.start;
  for (const ch of source.slice(passage.start, passage.end)) {
    if (/\s/u.test(ch)) wordBreaks.add(offsets.length);
    else offsets.push(offset);
    offset += ch.length;
    if (sentenceStops.has(offset)) sentenceBreaks.add(offsets.length);
  }
  const size = offsets.length;
  offsets.push(passage.end);

  let start = 0;
  while (start < size) {
    let end = size;
    if (size - start > MAX_CHARS) {
      // Balance the remaining units to avoid discarding a tiny tail. Prefer an
      // actual sentence or word boundary while retaining room for all other units.
      const unitsLeft = Math.ceil((size - start) / MAX_CHARS);
      const target = start + Math.round((size - start) / unitsLeft);
      const low = Math.max(
        start + MIN_CHARS,
        size - (unitsLeft - 1) * MAX_CHARS,
      );
      const high = Math.min(
        start + MAX_CHARS,
        size - (unitsLeft - 1) * MIN_CHARS,
      );
      end =
        closestBreak(sentenceBreaks, target, low, high) ??
        closestBreak(wordBreaks, target, low, high) ??
        target;
    }
    const text = source.slice(offsets[start], offsets[end]).trimEnd();
    if (end - start >= MIN_CHARS) {
      // Normalization is only for testing the language. Weight and model input
      // retain the original code points even for canonically decomposed Hangul.
      const normalized = text.normalize('NFC').replace(/\s/gu, '');
      const hangul = normalized.match(/[가-힣]/gu)?.length ?? 0;
      if (
        hangul >= MIN_HANGUL &&
        hangul >= HANGUL_SHARE * Array.from(normalized).length
      ) {
        candidates.push({ text, start: offsets[start], chars: end - start });
      }
    }
    start = end;
  }
  return size;
}

function closestBreak(
  breaks: Set<number>,
  target: number,
  low: number,
  high: number,
) {
  for (
    let delta = 0;
    target + delta <= high || target - delta >= low;
    delta++
  ) {
    if (target + delta <= high && breaks.has(target + delta))
      return target + delta;
    if (target - delta >= low && breaks.has(target - delta))
      return target - delta;
  }
  return undefined;
}

function sample(units: Unit[]): Unit[] {
  if (units.length <= MAX_UNITS) return units;
  let chars = 0;
  const midpoints = units.map((unit) => {
    const midpoint = chars + unit.chars / 2;
    chars += unit.chars;
    return midpoint;
  });
  const first = midpoints[0];
  const distance = midpoints.at(-1)! - first;
  const selected = [units[0]];
  let previous = 0;
  for (let slot = 1; slot < MAX_UNITS - 1; slot++) {
    const target = first + (slot / (MAX_UNITS - 1)) * distance;
    const latest = units.length - (MAX_UNITS - slot);
    let index = previous + 1;
    while (
      index < latest &&
      Math.abs(midpoints[index + 1] - target) <
        Math.abs(midpoints[index] - target)
    )
      index++;
    selected.push(units[index]);
    previous = index;
  }
  selected.push(units[units.length - 1]);
  return selected;
}

export async function estimateAi(
  report: Report,
  infer?: Classifier,
): Promise<AiEstimate> {
  const candidates: Unit[] = [];
  let eligibleChars = 0;
  for (const passage of passages(report))
    eligibleChars += splitPassage(report.text, passage, candidates);
  const base = { version: AI_ESTIMATE_VERSION, eligibleChars };
  if (!candidates.length) return { ...base, status: 'insufficient' };
  const selected = sample(candidates);
  try {
    const classify =
      infer ?? (await import('./ai-inference.ts')).classifySegments;
    const flags = await classify(selected.map((unit) => unit.text));
    if (
      !Array.isArray(flags) ||
      flags.length !== selected.length ||
      selected.some(
        (_, i) => flags[i] !== null && typeof flags[i] !== 'boolean',
      )
    ) {
      return { ...base, status: 'unavailable' };
    }
    let analyzedChars = 0;
    let aiChars = 0;
    let aiUnits = 0;
    const ranges: EstimateRange[] = [];
    for (const [i, unit] of selected.entries()) {
      const ai = flags[i];
      if (ai === null) continue;
      ranges.push({
        start: unit.start,
        end: unit.start + unit.text.length,
        chars: unit.chars,
        ai,
      });
      analyzedChars += unit.chars;
      if (ai) {
        aiChars += unit.chars;
        aiUnits++;
      }
    }
    if (!ranges.length) return { ...base, status: 'insufficient' };
    const candidateChars = candidates.reduce(
      (total, unit) => total + unit.chars,
      0,
    );
    const sampledChars = selected.reduce(
      (total, unit) => total + unit.chars,
      0,
    );
    return {
      ...base,
      status: 'ready',
      percent: Math.round((100 * aiChars) / analyzedChars),
      aiChars,
      analyzedChars,
      units: ranges.length,
      aiUnits,
      ranges,
      coverage: {
        shortOrNonKoreanChars: eligibleChars - candidateChars,
        unsampledChars: candidateChars - sampledChars,
        abstainedChars: sampledChars - analyzedChars,
      },
    };
  } catch {
    return { ...base, status: 'unavailable' };
  }
}
