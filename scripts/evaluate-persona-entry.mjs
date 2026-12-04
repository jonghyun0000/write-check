// Each input line is a batch from evaluate-persona-entry.py. Do not log input text.
import { createInterface } from 'node:readline';
import {
  analyze,
  countSentences,
  defaultOptions,
  MAX_CHARS,
} from '../src/lib/analysis.ts';
import {
  advancedScope,
  ADVANCED_LIMITS,
} from '../src/server/advanced-scope.ts';

import { estimateAi } from '../src/server/ai-estimate.ts';

const options = defaultOptions();
const emptyGroup = () => ({ rows: 0, passed: 0, failed: 0 });
const groups = {
  all: emptyGroup(),
  age19to24: emptyGroup(),
  explicitlyEnrolled: emptyGroup(),
};
const failures = {};
let checkedSentences = 0,
  previewExcerpts = 0;
let minChars = Infinity,
  maxChars = 0;

function validPreview(report, excerpts) {
  if (excerpts.length > ADVANCED_LIMITS.sentences) return false;
  let total = 0;
  let previous = -1;
  for (const excerpt of excerpts) {
    const index = report.sentences.findIndex((s) => s.id === excerpt.id);
    if (index <= previous || !excerpt.parts.length) return false;
    previous = index;
    const sentence = report.sentences[index];
    if (sentence.status === 'excluded') return false;
    // Check each excerpt against its permitted unquoted source intervals in order.
    const visible = [];
    let start = sentence.start;
    for (const mask of sentence.excludedRanges ?? []) {
      visible.push(report.text.slice(start, mask.start));
      start = mask.end;
    }
    visible.push(report.text.slice(start, sentence.end));
    let length = 0;
    let nextInterval = 0;
    for (const part of excerpt.parts) {
      if (!part) return false;
      while (
        nextInterval < visible.length &&
        !visible[nextInterval].includes(part)
      )
        nextInterval++;
      if (nextInterval === visible.length) return false;
      nextInterval++;
      length += [...part].length;
    }
    if (length > ADVANCED_LIMITS.perSentence) return false;
    total += length;
  }
  return (
    total <= ADVANCED_LIMITS.totalCharacters &&
    (report.counts.eligible === 0 || excerpts.length > 0)
  );
}

const modelInput = {
  rowsWithSegments: 0,
  rowsWithoutSegments: 0,
  segments: 0,
  modelCalls: 0,
};

async function check(text, independentLength) {
  if (typeof text !== 'string' || !text.trim() || !/[가-힣]/u.test(text))
    return 'missingKoreanInput';
  if (independentLength > MAX_CHARS) return 'tooLong';
  const report = analyze(text, options);
  const c = report.counts;
  if (report.text !== text || report.chars !== independentLength)
    return 'inputChanged';
  if (
    !c.total ||
    c.total !== countSentences(text) ||
    c.total !== report.sentences.length
  )
    return 'sentenceCount';
  let end = 0;
  const observed = { clear: 0, review: 0, excluded: 0 };
  for (const [i, s] of report.sentences.entries()) {
    if (
      s.id !== 's' + (i + 1) ||
      s.start < end ||
      s.end <= s.start ||
      s.end > text.length ||
      text.slice(end, s.start).trim() ||
      s.text !== text.slice(s.start, s.end)
    )
      return 'sentenceOffsets';
    end = s.end;
    observed[s.status]++;
  }
  if (text.slice(end).trim()) return 'sentenceOffsets';
  if (
    observed.clear !== c.clear ||
    observed.review !== c.review ||
    observed.excluded !== c.excluded ||
    c.eligible !== c.clear + c.review
  )
    return 'statusCounts';
  const excerpts = advancedScope(report);
  if (!validPreview(report, excerpts)) return 'consentPreview';
  // Observe the production preprocessor without loading the classifier or generating a score.
  let selected = [];
  const estimate = await estimateAi(report, async (segments) => {
    selected = segments;
    return segments.map(() => null);
  });
  if (
    estimate.status !== 'insufficient' ||
    selected.length > 16 ||
    selected.some((segment) => {
      const characters = [...segment.replace(/\s/gu, '')].length;
      return characters < 45 || characters > 230 || !text.includes(segment);
    })
  )
    return 'modelInput';
  if (selected.length) modelInput.rowsWithSegments++;
  else modelInput.rowsWithoutSegments++;
  modelInput.segments += selected.length;
  minChars = Math.min(minChars, independentLength);
  maxChars = Math.max(maxChars, independentLength);
  checkedSentences += c.total;
  previewExcerpts += excerpts.length;
  return null;
}

for await (const line of createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})) {
  for (const [text, length, youth, enrolled] of JSON.parse(line)) {
    let error;
    try {
      error = await check(text, length);
    } catch {
      error = 'processingError';
    }
    if (error) failures[error] = (failures[error] ?? 0) + 1;
    const result = error ? 'failed' : 'passed';
    groups.all.rows++;
    groups.all[result]++;
    if (youth) {
      groups.age19to24.rows++;
      groups.age19to24[result]++;
    }
    if (enrolled) {
      groups.explicitlyEnrolled.rows++;
      groups.explicitlyEnrolled[result]++;
    }
  }
}
console.log(
  JSON.stringify({
    groups,
    failures,
    checkedSentences,
    previewExcerpts,
    modelInput,
    passedInputLength: [minChars, maxChars],
  }),
);
