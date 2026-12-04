// Use a historical analysis.ts path to compare the same cases across versions.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const moduleUrl = process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2]))
  : new URL('../src/lib/analysis.ts', import.meta.url);
const { analyze, defaultOptions } = await import(moduleUrl);
const fixture = (path) =>
  fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const cases = JSON.parse(fixture('../tests/fixtures/source-evaluation.json'));
const counts = { tp: 0, tn: 0, fp: 0, fn: 0 };
for (const [expected, text] of cases) {
  const { sentences } = analyze(text, defaultOptions());
  const flagged = sentences.some((s) =>
    s.findings.some((f) => f.kind === 'source'),
  );
  counts[flagged ? (expected ? 'tp' : 'fp') : expected ? 'fn' : 'tn']++;
}
const sourceF1 = (2 * counts.tp) / (2 * counts.tp + counts.fp + counts.fn);
const signal = { 반복: 'repetition', 종결: 'endings', 출처: 'source' };
const historical = fixture('../docs/product-review.ko.md')
  .split('## 한국어 점검 표본')[1]
  .split('## 개선 우선순위')[0];
const rows = historical
  .split('\n')
  .filter((s) => /^\|.*\| (예|아니오) \|$/.test(s));
if (cases.length !== 24 || rows.length !== 12)
  throw Error('Review fixture count changed');
const missed = [];
for (const row of rows) {
  const [, name, text, expected] = row.split('|').map((s) => s.trim());
  const found = analyze(text, defaultOptions()).sentences.flatMap(
    (s) => s.findings,
  );
  const matched =
    expected === '없음'
      ? found.length === 0
      : found.some((f) => f.kind === signal[expected]);
  if (!matched) missed.push(name);
}
console.log(
  JSON.stringify(
    {
      source: { ...counts, f1: sourceF1 },
      historical: {
        correct: rows.length - missed.length,
        total: rows.length,
        missed,
      },
    },
    null,
    2,
  ),
);
