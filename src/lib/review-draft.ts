import type { Report } from './types.ts';

export function revisedBody(
  report: Report,
  changes: ReadonlyMap<string, string>,
) {
  const parts: string[] = [];
  let from = 0;
  for (const sentence of report.sentences) {
    const replacement = changes.get(sentence.id);
    if (replacement === undefined) continue;
    parts.push(report.text.slice(from, sentence.start), replacement);
    from = sentence.end;
  }
  parts.push(report.text.slice(from));
  return parts.join('');
}

// A report selection refers to the original analysis. For a changed sentence
// only its boundaries can be mapped unambiguously into the edited draft.
export function draftOffset(
  report: Report,
  changes: ReadonlyMap<string, string>,
  position: number,
): number | null {
  let delta = 0;
  for (const sentence of report.sentences) {
    if (sentence.start >= position) break;
    const replacement = changes.get(sentence.id);
    if (replacement === undefined) continue;
    if (position < sentence.end) return null;
    delta += replacement.length - (sentence.end - sentence.start);
  }
  return position + delta;
}
