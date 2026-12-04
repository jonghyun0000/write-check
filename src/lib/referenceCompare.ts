export const REFERENCE_MIN_MATCH = 12;
export const REFERENCE_MAX_CHARS = 20_000;
const DISPLAY_LIMIT = 30;

export interface ReferenceMatch {
  draftStart: number;
  draftEnd: number;
  referenceStart: number;
  referenceEnd: number;
  matchedCharacters: number;
}

export interface ReferenceComparison {
  matches: ReferenceMatch[];
  matchCount: number;
  comparedCharacters: number;
  referenceCharacters: number;
  matchedCharacters: number;
  coveragePercent: number;
  truncated: boolean;
}

interface Unit {
  key: string;
  start: number;
  end: number;
}

// NFC composes modern initial + vowel and open syllable + final. An already
// closed syllable followed by another final stays two distinct letters.
function composesHangul(previous: string, next: string): boolean {
  if (previous.length !== 1) return false;
  const left = previous.charCodeAt(0);
  const right = next.charCodeAt(0);
  if (right >= 0x1161 && right <= 0x1175)
    return left >= 0x1100 && left <= 0x1112;
  return (
    right >= 0x11a8 &&
    right <= 0x11c2 &&
    left >= 0xac00 &&
    left <= 0xd7a3 &&
    (left - 0xac00) % 28 === 0
  );
}

function* comparableUnits(text: string): Iterable<Unit> {
  const characters = /[\p{L}\p{N}][\p{M}\p{Default_Ignorable_Code_Point}]*/gu;
  const displayControls = /\p{Default_Ignorable_Code_Point}/gu;
  let previous: Unit | undefined;
  for (const match of text.matchAll(characters)) {
    const key = match[0]
      .replace(displayControls, '')
      .normalize('NFC')
      .toLowerCase();
    if (!key || !/[\p{L}\p{N}]/u.test(key)) continue;
    const end = match.index + match[0].length;
    if (previous?.end === match.index && composesHangul(previous.key, key)) {
      previous.key = (previous.key + key).normalize('NFC');
      previous.end = end;
    } else {
      if (previous) yield previous;
      previous = { key, start: match.index, end };
    }
  }
  if (previous) yield previous;
}

export function countReferenceCharacters(text: string): number {
  let count = 0;
  for (const _ of comparableUnits(text)) count++;
  return count;
}

function checkSize(text: string) {
  if (text.length <= REFERENCE_MAX_CHARS) return;
  if (
    text.length > 2 * REFERENCE_MAX_CHARS ||
    [...text].length > REFERENCE_MAX_CHARS
  ) {
    throw new RangeError(
      '과제와 대조 자료는 각각 20,000자까지 비교할 수 있어요.',
    );
  }
}

interface SuffixState {
  longest: number;
  suffix: number;
  firstEnd: number;
  next: Map<string, number>;
}

// A suffix automaton indexes every substring with at most 2n states. firstEnd
// points back to one real occurrence, even if the same passage occurs thousands of times.
function indexReference(reference: Unit[]): SuffixState[] {
  const states: SuffixState[] = [
    { longest: 0, suffix: -1, firstEnd: -1, next: new Map() },
  ];
  let last = 0;
  for (const [index, { key }] of reference.entries()) {
    const current = states.length;
    states.push({
      longest: states[last].longest + 1,
      suffix: 0,
      firstEnd: index,
      next: new Map(),
    });
    let preceding = last;
    while (preceding >= 0 && !states[preceding].next.has(key)) {
      states[preceding].next.set(key, current);
      preceding = states[preceding].suffix;
    }
    if (preceding >= 0) {
      const target = states[preceding].next.get(key)!;
      if (states[preceding].longest + 1 === states[target].longest) {
        states[current].suffix = target;
      } else {
        const clone = states.length;
        states.push({
          ...states[target],
          longest: states[preceding].longest + 1,
          next: new Map(states[target].next),
        });
        while (preceding >= 0 && states[preceding].next.get(key) === target) {
          states[preceding].next.set(key, clone);
          preceding = states[preceding].suffix;
        }
        states[target].suffix = clone;
        states[current].suffix = clone;
      }
    }
    last = current;
  }
  return states;
}

export function compareReference(
  draft: string,
  reference: string,
): ReferenceComparison {
  checkSize(draft);
  checkSize(reference);
  const body = Array.from(comparableUnits(draft));
  const source = Array.from(comparableUnits(reference));
  const result: ReferenceComparison = {
    matches: [],
    matchCount: 0,
    comparedCharacters: body.length,
    referenceCharacters: source.length,
    matchedCharacters: 0,
    coveragePercent: 0,
    truncated: false,
  };
  if (Math.min(body.length, source.length) < REFERENCE_MIN_MATCH) return result;

  const states = indexReference(source);
  let state = 0;
  let length = 0;
  let coveredEnd = 0;
  let previousStart = -1;
  for (const [index, { key }] of body.entries()) {
    while (state !== 0 && !states[state].next.has(key)) {
      state = states[state].suffix;
      length = states[state].longest;
    }
    const target = states[state].next.get(key);
    if (target === undefined) {
      length = 0;
      continue;
    }
    state = target;
    length++;
    if (length < REFERENCE_MIN_MATCH) continue;

    const end = index + 1;
    const start = end - length;
    // Both ends move forward monotonically. Count only newly covered units,
    // including when two real matches overlap across a break in the reference.
    result.matchedCharacters += end - Math.max(start, coveredEnd);
    coveredEnd = end;
    if (start !== previousStart) {
      previousStart = start;
      result.matchCount++;
    }
    if (result.matchCount <= DISPLAY_LIMIT) {
      const referenceLast = states[state].firstEnd;
      // A longer match with the same start replaces its contained prefix.
      result.matches[result.matchCount - 1] = {
        draftStart: body[start].start,
        draftEnd: body[index].end,
        referenceStart: source[referenceLast - length + 1].start,
        referenceEnd: source[referenceLast].end,
        matchedCharacters: length,
      };
    }
  }
  // At the 20,000-character limit a single character is 0.005 percentage points.
  result.coveragePercent =
    Math.round(
      (100_000 * result.matchedCharacters) / result.comparedCharacters,
    ) / 1000;
  result.truncated = result.matchCount > result.matches.length;
  return result;
}
