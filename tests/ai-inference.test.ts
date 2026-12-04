import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { estimateAi } from '../src/server/ai-estimate.ts';

// Synthetic regression fixture for this pinned artifact. These passages test the
// tokenization, label direction and weighted fraction, not real-world accuracy.
const text =
  '화요일 아침, 온도계를 꽂아 둔 자리를 조교님이 바꿔 놓으셨다. 표에 적힌 두 수치를 나란히 보고서야 어제 기록과 그대로 비교할 수 없다는 걸 알았다.\n\n갯벌은 조수 간만의 차이로 인해 주기적으로 물에 잠기거나 드러나는 연안 지역을 의미합니다. 이러한 지역은 다양한 생물에게 서식지를 제공하며, 오염 물질을 정화하는 데 중요한 역할을 합니다.';

test(
  'pinned ONNX classifier produces a percentage from actual eligible characters',
  {
    skip:
      !existsSync('.ai-model/model-int8.onnx') &&
      'Run npm run model:prepare to test the release weights',
  },
  async () => {
    const result = await estimateAi(analyze(text, defaultOptions()));
    assert.equal(result.status, 'ready');
    if (result.status !== 'ready') return;
    assert.equal(result.analyzedChars, 143);
    assert.equal(result.aiChars, 81);
    assert.equal(result.aiUnits, 1);
    assert.equal(result.units, 2);
    assert.equal(result.percent, 57);
    const evaluated = result.ranges?.map(range => ({ text: text.slice(range.start, range.end), ai: range.ai }));
    assert.deepEqual(evaluated, text.split('\n\n').map((paragraph, i) => ({ text: paragraph, ai: i === 1 })));
  },
);
