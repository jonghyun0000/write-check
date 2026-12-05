import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { revisedBody, draftOffset } from '../src/lib/review-draft.ts';

test('동일한 문장도 선택한 위치에만 반영하고 역순 선택·문단 경계·이모지를 보존한다', () => {
  const line = '측정한 값을 다시 확인했다.';
  const text = line + '\r\n\r\n' + line + '  📖 비교한 결과를 표에 기록했다.';
  const report = analyze(text, defaultOptions());
  const [first, second, third] = report.sentences;
  assert.equal(first.text, second.text);
  assert.equal(revisedBody(report, new Map()), text);
  const changes = new Map([
    [third.id, '📖 결과를 적었다.'],
    [second.id, '측정값을 재확인했다.'],
  ]);
  const updated = revisedBody(report, changes);
  assert.equal(
    updated,
    line + '\r\n\r\n측정값을 재확인했다.  📖 결과를 적었다.',
  );
  assert.equal(draftOffset(report, changes, second.start), second.start);
  assert.equal(draftOffset(report, changes, second.start + 1), null);
  assert.equal(
    draftOffset(report, changes, third.start),
    updated.indexOf('📖'),
  );
  assert.equal(draftOffset(report, changes, third.end), updated.length);
});
