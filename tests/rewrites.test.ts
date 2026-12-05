import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { basicRewrite, validRewrite } from '../src/lib/rewrites.ts';
import { postAdvanced } from '../src/server/advanced.ts';

const sentence = (text: string) => analyze(text, defaultOptions()).sentences[0];

test('basic rewrites give directly usable Korean prose with the original register, quantities and citation', () => {
  const draft = sentence(
    '좌석 부족을 개선하기 위해 응답자 72명의 자료를 활용하여 분석하였다(교내 설문, 2025).',
  );
  const candidate = basicRewrite(draft);
  assert.equal(
    candidate,
    '좌석 부족을 개선하려고 응답자 72명의 자료를 활용해 분석했다(교내 설문, 2025).',
  );
  assert.equal(
    basicRewrite(sentence('학생들은 조사를 실시하였습니다.')),
    '학생들은 조사를 실시했습니다.',
  );
  assert.equal(
    basicRewrite(sentence('다음 장에서 관찰 내용을 살펴보도록 하겠습니다.')),
    '다음 장에서 관찰 내용을 살펴보겠습니다.',
  );
  assert.equal(
    basicRewrite(sentence('연구에는 예상하지 못한 변수가 있다.')),
    undefined,
  );
  assert.equal(basicRewrite(sentence('중도에 검토를 멈췄다.')), undefined);
  assert.equal(basicRewrite(sentence('우리가 좋아하는 작업을 수행했다.')), undefined);
  assert.equal(basicRewrite(sentence('도서관 자료를 분류하는 작업을 수행했다.')), '도서관 자료를 분류했다.');
});

test('quotes and excluded sections are preserved even when the same expressions could be shortened', () => {
  const quoted = sentence('기록자는 “여러 가지 다양한 문제”를 설명하였다.');
  assert.ok(quoted.excludedRanges?.length);
  assert.equal(basicRewrite(quoted), undefined);
  assert.equal(
    validRewrite(quoted, '기록자는 여러 문제를 설명했다.'),
    undefined,
  );
  const options = defaultOptions();
  options.exclude.quotes = false;
  const visibleQuote = analyze(
    '기록자는 “여러 가지 다양한 문제”를 설명하였다.',
    options,
  ).sentences[0];
  assert.equal(basicRewrite(visibleQuote), undefined);
  assert.equal(
    validRewrite(visibleQuote, '기록자는 “여러 가지 다양한 문제”를 설명했다.'),
    '기록자는 “여러 가지 다양한 문제”를 설명했다.',
  );
  const refs = analyze(
    '참고문헌\n조사를 실시했다.',
    defaultOptions(),
  ).sentences;
  assert.ok(refs.every((s) => s.status === 'excluded'));
  assert.ok(refs.every((s) => basicRewrite(s) === undefined));
});

test('a rewrite cannot alter numbers, units, citations, negation or the direction of a comparison', () => {
  const input = sentence(
    '조사팀은 두 곳의 응답자 72명 중 51%가 찬성하지 않았다고 기록하였다(교내 설문, 2025).',
  );
  const shorter = input.text.replace('기록하였다', '기록했다');
  assert.equal(validRewrite(input, shorter), shorter);
  for (const unsafe of [
    shorter.replace('두 곳', '세 곳'),
    shorter.replace('72명', '72개'),
    shorter.replace('51%', '52%'),
    shorter.replace('찬성', '반대'),
    shorter.replace('하지 않았다고', '했다고'),
    shorter.replace('교내 설문', '전국 설문'),
    '문장을 더 명확하게 작성하세요.',
    '조사 결과를 [출처명 입력]과 함께 작성해 보세요.',
  ])
    assert.equal(validRewrite(input, unsafe), undefined);
  const plain = sentence('중앙 도서관에서 자료를 찾았다.');
  assert.equal(validRewrite(plain, '도서관'), undefined);
  assert.equal(validRewrite(plain, '중앙 도서관 자료를 찾았을까?'), undefined);
  assert.equal(
    validRewrite(plain, '서울대학교에 따르면 중앙 도서관에서 자료를 찾았다.'),
    undefined,
  );
  assert.equal(
    validRewrite(plain, '기린은 기온이 높은 곳에서 산다.'),
    undefined,
  );
});

test('GPT upgrades full sentences, retaining usable feedback without an unsafe, withheld or truncated replacement', async () => {
  const complete = '도서관 자료를 이용하여 조사를 진행했다.';
  const numberSource = '학생 37명이 수업에 참석했다.';
  const quoted = '기록자는 “원문 자료”를 검토했다.';
  const long = '아주 긴 원문을 그대로 연결하였다 '.repeat(45).trimEnd() + '.';
  const input = [complete, numberSource, quoted, long].join('\n');
  const report = analyze(input, defaultOptions());
  assert.equal(report.sentences.length, 4);
  const note = (evidence: string, rewrite?: string) => ({
    evidence,
    reason: '표현을 간단하게 정리할 수 있습니다.',
    suggestion: '조사가 수행된 과정을 간결히 표현하세요.',
    rewrite,
  });
  const provider: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.ok(
      body.text.format.schema.properties.reviews.items.properties.notes.items.required.includes(
        'rewrite',
      ),
    );
    assert.ok(!body.input.includes('원문 자료'));
    return Response.json({
      status: 'completed',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                reviews: [
                  {
                    sentenceId: 's1',
                    notes: [
                      note('도서관 자료', '도서관 자료로 조사를 진행했다.'),
                    ],
                  },
                  {
                    sentenceId: 's2',
                    notes: [note('학생', '학생 40명이 수업에 참석했다.')],
                  },
                  {
                    sentenceId: 's3',
                    notes: [note('기록자는', '기록자는 자료를 검토했다.')],
                  },
                  {
                    sentenceId: 's4',
                    notes: [note('아주 긴', '아주 긴 원문을 연결했다.')],
                  },
                ],
              }),
            },
          ],
        },
      ],
    });
  };
  const response = await postAdvanced(
    new Request('https://example.test/api/advanced/', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://example.test',
      },
      body: JSON.stringify({
        text: input,
        options: defaultOptions(),
        consent: true,
        collection: { skip: true },
      }),
    }),
    { apiKey: 'test', quotaReady: true },
    provider,
    async () => true,
  );
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.reviewedIds, ['s1', 's2', 's3', 's4']);
  assert.equal(result.notes[0].rewrite, '도서관 자료로 조사를 진행했다.');
  assert.ok(
    result.notes
      .slice(1)
      .every((n: { rewrite?: string }) => n.rewrite === undefined),
  );
});
