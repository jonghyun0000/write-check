import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_CHARS,
  analyze,
  countCharacters,
  countSentences,
  defaultOptions,
} from '../src/lib/analysis.ts';
import type { Options } from '../src/lib/types.ts';

function inspect(text: string, options: Options = defaultOptions()) {
  const report = analyze(text, options);
  const { clear, review, total, excluded, eligible } = report.counts;
  assert.equal(report.sentences.length, total);
  assert.equal(clear + review + excluded, total);
  assert.equal(eligible, total - excluded);
  assert.equal(countSentences(text), total);
  assert.equal(report.chars, countCharacters(text));
  assert.equal(new Set(report.sentences.map((s) => s.id)).size, total);
  let lastEnd = 0;
  for (const s of report.sentences) {
    assert.ok(s.start >= lastEnd && s.end > s.start);
    assert.equal(text.slice(s.start, s.end), s.text);
    lastEnd = s.end;
    for (const f of s.findings) {
      assert.ok(
        f.evidence && s.text.includes(f.evidence),
        'evidence appears verbatim in sentence',
      );
      assert.ok(f.reason && f.suggestion);
    }
    if (s.status === 'excluded') assert.deepEqual(s.findings, []);
    if (s.status === 'review') assert.ok(s.findings.length);
    for (const mask of s.excludedRanges ?? [])
      assert.ok(
        mask.start >= s.start && mask.end <= s.end && mask.end > mask.start,
      );
  }
  return report;
}

test('UTF-16 source offsets survive astral characters, combining marks, CRLF and Unicode line separators', () => {
  const text =
    ' 👩‍🔬 실험은 3.14초였다. 첫 관측이다!\r\n  가 결과를 정리했다。\u2028마지막 줄';
  assert.equal(countCharacters('😀 가'), 3);
  const sentences = inspect(text).sentences;
  assert.deepEqual(
    sentences.map((s) => s.paragraph),
    [0, 0, 1, 2],
  );
  assert.equal(sentences[0].text, '👩‍🔬 실험은 3.14초였다.');
});

test('common abbreviations, URLs, decimal list markers and adjacent sentences', () => {
  const text =
    '1. Dr. Kim은 e.g. 3.14와 U.S. 사례를 비교했다.다음 문장이다.\n가. www.example.org를 참고했다.';
  assert.deepEqual(
    inspect(text).sentences.map((s) => s.text),
    [
      '1. Dr. Kim은 e.g. 3.14와 U.S. 사례를 비교했다.',
      '다음 문장이다.',
      '가. www.example.org를 참고했다.',
    ],
  );
});

test('inline direct quotations retain the host sentence and only mask the quotation', () => {
  const text =
    '그는 “조사 결과 30% 증가했다.”라고 썼다. 관찰한 수치는 11%였다.';
  const { sentences } = inspect(text);
  assert.equal(sentences.length, 2);
  const [mask] = sentences[0].excludedRanges!;
  assert.equal(text.slice(mask.start, mask.end), '“조사 결과 30% 증가했다.”');
  assert.equal(sentences[0].findings.length, 0);
  assert.equal(sentences[1].findings[0].evidence, '11%');
});

test('quotes inside quotes, unmatched quotes, block quotes, quotes spanning sentence boundaries, and opt-out', () => {
  const text =
    '> 조사 결과 90% 늘었다.\n“결과를 봤다. ‘30% 변화’였다.”\n안 닫힌 “인용에도 40%가 있다.';
  const { sentences } = inspect(text);
  assert.deepEqual(
    sentences.map((s) => s.status),
    ['excluded', 'excluded', 'excluded', 'review'],
  );
  const options = defaultOptions();
  options.exclude.quotes = false;
  assert.equal(inspect(text, options).counts.excluded, 0);
});

test('mixed quote never joins words on either side into a repeated trigram or a false citation', () => {
  const text =
    '수업 시간에 “여러 이야기” 친구와 토론했다. 수업 시간에 친구와 글을 썼다. 조사 결과 “출처: 책” 약 23%였다.';
  const { sentences } = inspect(text);
  assert.ok(
    sentences.every((s) => s.findings.every((f) => f.kind !== 'repetition')),
  );
  assert.ok(sentences[2].findings.some((f) => f.kind === 'source'));
});

test('section exclusions, force includes and independent switches', () => {
  const text =
    '표지\n과목명: 실험실습\n서론\n“30% 증가했다.”\n목차\n1. 연구 방법 ··· 3\n본문\n내 관찰을 정리했다.\n참고 문헌\n통계청 (2024).';
  const { sentences } = inspect(text);
  assert.deepEqual(
    sentences.filter((s) => s.status === 'excluded').map((s) => s.paragraph),
    [0, 1, 3, 4, 5, 8, 9],
  );
  const options = defaultOptions();
  options.includeParagraphs = [3, 9];
  options.exclude.cover = false;
  const included = inspect(text, options);
  assert.equal(
    included.sentences.find((s) => s.paragraph === 3)?.status,
    'review',
  );
  assert.equal(
    included.sentences.find((s) => s.paragraph === 9)?.status,
    'clear',
  );
  assert.equal(included.counts.excluded, 3);
});

test('repetitions are counted across unique eligible sentences and cite original spelling', () => {
  const text =
    '우리는 현장 자료를 정리했다. 우리는 현장 자료를 점검했다. “우리는 현장 자료를 관찰했다.”';
  const { sentences } = inspect(text);
  for (const s of sentences.slice(0, 2)) {
    const finding = s.findings.find((f) => f.kind === 'repetition')!;
    assert.equal(finding.evidence, '우리는 현장 자료를');
    assert.match(finding.reason, /2개 문장/);
  }
  assert.equal(sentences[2].status, 'excluded');
  assert.ok(
    inspect('한 번 더 한 번 더 한 번 더.').sentences[0].findings.every(
      (f) => f.kind !== 'repetition',
    ),
  );
});

test('source cues require a visible matching marker only in their own sentence', () => {
  const { sentences } = inspect(
    '조사 결과 20% 늘었다[1]. 설문조사 결과 30%였다(김민지, 2024). 40% 줄었다.',
  );
  assert.deepEqual(
    sentences.map((s) => s.findings.some((f) => f.kind === 'source')),
    [false, false, true],
  );
});

test('length threshold varies by genre and excludes quoted words', () => {
  const text = Array(36).fill('자료를').join(' ') + ' 분석했다.';
  const options = defaultOptions();
  options.genre = '자기소개서';
  assert.ok(
    inspect(text, options).sentences[0].findings.some(
      (f) => f.kind === 'length',
    ),
  );
  options.genre = '논문';
  assert.ok(
    inspect(text, options).sentences[0].findings.every(
      (f) => f.kind !== 'length',
    ),
  );
  options.genre = '자기소개서';
  assert.ok(
    inspect(
      '나는 “' + text + '”라고 읽었다.',
      options,
    ).sentences[0].findings.every((f) => f.kind !== 'length'),
  );
});

test('ending feedback requires a consecutive run, and paragraph opener feedback is literal', () => {
  const text =
    '또한 논의한 바가 있다. 현장에 가 본 일이 있다. 기록으로 남긴 바도 있다.\n또한 이 사례는 다르다.';
  const { sentences } = inspect(text);
  assert.equal(
    sentences.filter((s) => s.findings.some((f) => f.kind === 'endings'))
      .length,
    3,
  );
  assert.equal(
    sentences[3].findings.find((f) => f.kind === 'flow')?.evidence,
    '또한',
  );
  assert.ok(
    inspect('결과가 있다. 반응이 있다.\n차이가 있다.').sentences.every((s) =>
      s.findings.every((f) => f.kind !== 'endings'),
    ),
  );
});

test('bounds, blank documents, deterministic independent options, and bounded output', () => {
  assert.deepEqual(inspect('\n \r\t').counts, {
    total: 0,
    review: 0,
    clear: 0,
    excluded: 0,
    eligible: 0,
  });
  const text = '가. '.repeat(Math.floor(MAX_CHARS / 3));
  const result = inspect(text);
  assert.ok(result.sentences.every((s) => s.findings.length <= 5));
  assert.equal(
    analyze('😀'.repeat(MAX_CHARS), defaultOptions()).chars,
    MAX_CHARS,
  );
  assert.throws(
    () => analyze('한'.repeat(MAX_CHARS + 1), defaultOptions()),
    RangeError,
  );
  const options = defaultOptions();
  const report = inspect('글이 있다.', options);
  options.exclude.quotes = false;
  options.includeParagraphs.push(2);
  assert.deepEqual(report.options, defaultOptions());
  assert.deepEqual(analyze('글이 있다.', defaultOptions()), report);
});

test('URL queries, e-mail, and DOI punctuation stay inside identifiers and final stops split', () => {
  const text =
    '통계 결과는 https://data.example.ac.kr/a?b=1.2&c=3에서 확인했다. ' +
    '담당자는 kim.min+lab@dept.ac.kr이다. DOI는 10.1234/vol.1.23이다. ' +
    '연구 결과가 나왔다(doi: 10.1234/ABC.001). 다음 문장이다.';
  const { sentences } = inspect(text);
  assert.equal(sentences.length, 5);
  assert.ok(sentences[0].text.includes('?b=1.2&c=3에서 확인했다.'));
  assert.equal(sentences[1].text, '담당자는 kim.min+lab@dept.ac.kr이다.');
  assert.equal(sentences[3].status, 'clear');
  assert.equal(sentences[4].text, '다음 문장이다.');
  assert.equal(
    inspect('https://host.ac.kr/a?b=1.2. 다음이다.').sentences.length,
    2,
  );
});

test('a citation in a separate contrasting clause does not hide an uncited numerical claim', () => {
  const text =
    '연구 결과 20%가 늘었다[1]. 설문 결과 12%였고[2], 반면 33%는 감소했다. ' +
    '연구 결과 “관찰은 의미 있다”를 확인했다[3]. 연구 “인용” 결과를 확인했다.';
  const { sentences } = inspect(text);
  assert.deepEqual(
    sentences.map((s) => s.findings.find((f) => f.kind === 'source')?.evidence),
    [undefined, '33%', undefined, undefined],
  );
});

test('method settings stay clear while separate claims, passive observations and population counts get their own evidence', () => {
  const cases: [string, string | undefined][] = [
    ['장치의 출력을 40%로 고정했다.', undefined],
    ['첫 실험에서는 혼합액을 10%로 희석한 뒤 배관을 씻었다.', undefined],
    ['설문 자료를 정리했다.', undefined],
    ['장치 출력을 40%로 조절했고 응답자의 28%가 소음을 호소했다.', '28%'],
    ['재등록률은 지난 두 학기 동안 70%로 유지됐다.', '70%'],
    ['전국에서 음식점 이천 곳이 문을 닫았다.', '이천 곳'],
    ['국내에서 작년 한 해에 12만 가구가 이사했다.', '12만 가구'],
    ['마을 주변 서점 세 곳에 들러 진열 순서를 기록했다.', undefined],
    ['응답자의 3분의 2가 야간 개장을 원했다.', '3분의 2'],
  ];
  for (const [text, expected] of cases) {
    const found = inspect(text)
      .sentences.flatMap((s) => s.findings)
      .find((f) => f.kind === 'source');
    assert.equal(found?.evidence, expected, text);
  }
});

test('a specifically attributed statistic or immediately appended source qualifies only the corresponding claim', () => {
  const cases: [string, (string | undefined)[]][] = [
    ['한국은행의 보고서에 따르면 응답 비율은 46%였다.', [undefined]],
    ['어떤 연구에 따르면 만족도가 46%에 이른다.', ['연구에 따르면']],
    [
      '통행자의 26%가 이 길을 택했다.\r\n자료 출처: 현장 조사 대장, 표 3.',
      [undefined, undefined],
    ],
    ['참여자의 42%가 응답했다. [2–5].', [undefined, undefined]],
    [
      '선호 비율이 21%였다.\n\n출처: 별개 문단에서 소개할 자료.',
      ['21%', undefined],
    ],
    ['비율은 22%였다. 출처: 확인 예정.', ['22%', undefined]],
    ['비율은 22%였다. “출처: 다른 팀 자료”', ['22%', undefined]],
    [
      '오전은 17%였다; 반면 오후는 32%였다. 출처: 오후 관찰 기록.',
      ['17%', undefined],
    ],
  ];
  for (const [text, expected] of cases) {
    const found = inspect(text).sentences.map(
      (s) => s.findings.find((f) => f.kind === 'source')?.evidence,
    );
    assert.deepEqual(found, expected, text);
  }
});

test('quote particles, outer stops, nested punctuation, and English apostrophes', () => {
  const { sentences } = inspect(
    "그는 “늘었다.”는 설명을 들었다. “끝났다!”. 다음이다. 학생들은 students’ reports와 don’t를 읽었다. 그의 students' notes와 students' books를 비교했다.",
  );
  assert.equal(sentences.length, 5);
  assert.equal(sentences[0].text, '그는 “늘었다.”는 설명을 들었다.');
  assert.equal(sentences[1].status, 'excluded');
  assert.equal(sentences[1].text, '“끝났다!”.');
  assert.ok(
    sentences[3].excludedRanges === undefined &&
      sentences[4].excludedRanges === undefined,
  );
});

test('sections return to body after numbered contents, marked headings and clear trailing prose', () => {
  const options = defaultOptions();
  const text =
    '표지\r\n현장실습 보고서\r\n첫 활동을 설명한다.\r\n목차\r\n1. 서론\r\n2. 본론\r\n\r\n1. 서론\r\n내가 본 현상이다.\r\n3. 참고문헌\r\n김학생 (2022). 도서명.\r\n\r\n## 후속 논의\r\n수치는 35%였다.';
  const r = inspect(text, options);
  for (const pi of [0, 1, 3, 4, 5, 8, 9])
    assert.ok(
      r.sentences
        .filter((s) => s.paragraph === pi)
        .every((s) => s.status === 'excluded'),
    );
  for (const pi of [2, 6, 7, 10, 11])
    assert.ok(
      r.sentences
        .filter((s) => s.paragraph === pi)
        .every((s) => s.status !== 'excluded'),
    );
  const tail = inspect(
    '참고문헌\n김민수 (2021). 연구 방법.\n\n내가 직접 관찰한 결과는 다음과 같다.',
  );
  assert.equal(tail.sentences.at(-1)?.status, 'clear');
  assert.equal(
    inspect(
      '머리글\n목차\n1. 추진 일정 ... 5\n본문\n첫 실험이다.',
    ).sentences.at(-1)?.status,
    'clear',
  );
});

test('blank and punctuation-only inputs report no eligible prose', () => {
  assert.equal(inspect('!? ... 😀\n——').counts.eligible, 0);
  assert.equal(inspect('...').sentences[0].excludedReason, '검사할 단어 없음');
});
