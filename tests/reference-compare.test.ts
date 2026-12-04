import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareReference,
  countReferenceCharacters,
  REFERENCE_MAX_CHARS,
  REFERENCE_MIN_MATCH,
} from '../src/lib/referenceCompare.ts';

test('NFC, Hangul Jamo, Latin case, spacing and punctuation preserve both original ranges', () => {
  const draftPassage = '도서관의 Café 자료를 함께 읽었다';
  const sourcePassage = '도서관의 CAFE\u0301, 자료를 함께\n읽었다';
  const draft = '😀 머리⭐' + draftPassage + ' 꼬리';
  const source = '🔖 앞쪽: ' + sourcePassage + ' — 마침';
  const result = compareReference(draft, source);
  assert.equal(result.matches.length, 1);
  const [match] = result.matches;
  assert.equal(draft.slice(match.draftStart, match.draftEnd), draftPassage);
  assert.equal(
    source.slice(match.referenceStart, match.referenceEnd),
    sourcePassage,
  );
  assert.equal(match.matchedCharacters, 16);
  assert.equal(result.matchedCharacters, 16);
  assert.equal(result.comparedCharacters, 20);
  assert.equal(result.coveragePercent, 80);
  assert.equal(result.referenceCharacters, 20);
});

test('only letters and numbers count and the minimum is inclusive', () => {
  const enough = '가나다라마바사아자차카타';
  assert.equal(countReferenceCharacters(enough), REFERENCE_MIN_MATCH);
  assert.equal(countReferenceCharacters('✨“ ! 𐐀1가각한\n글🧑🏿‍🎓'), 6);
  const short = enough.slice(1);
  for (const [a, b] of [
    [short, enough],
    [enough, short],
    ['', enough],
    [enough, '🔎;'],
    ['✨', '🌿'],
  ]) {
    const result = compareReference(a, b);
    assert.equal(result.coveragePercent, 0);
    assert.deepEqual(result.matches, []);
    assert.equal(result.truncated, false);
  }
  assert.equal(
    compareReference('“' + enough + '”', enough).coveragePercent,
    100,
  );
  const mismatch = compareReference(
    enough,
    enough.slice(0, 5) + '헙' + enough.slice(6),
  );
  assert.equal(mismatch.matchCount, 0);
});

test('copy/paste display controls preserve the original offsets and meaningful accents', () => {
  for (const mark of ['\u200c', '\u200d', '\ufe0f']) {
    const source = '도서관 자료를 함께 읽고 토론했다';
    const passage = source.replace('함', '함' + mark);
    const draft = '😀' + passage + '🍇';
    const result = compareReference(draft, source);
    assert.equal(result.coveragePercent, 100);
    assert.equal(result.matchedCharacters, 14);
    const [m] = result.matches;
    assert.equal(draft.slice(m.draftStart, m.draftEnd), passage);
    assert.equal(source.slice(m.referenceStart, m.referenceEnd), source);
    assert.equal(
      compareReference('abcde' + mark + '\u0301fghijkl', 'abcdéfghijkl')
        .coveragePercent,
      100,
    );
    assert.equal(
      compareReference('abcde' + mark + '\u0301fghijkl', 'abcdefghijkl')
        .matchCount,
      0,
    );
  }
});

test('open syllables compose with a final but closed syllables retain a separate final', () => {
  for (const syllable of ['각', '각', '각']) {
    const draft = '𐌰' + syllable + '나다라마바사아자차카타';
    const result = compareReference(draft, '각나다라마바사아자차카타');
    assert.equal(result.matches[0].draftStart, 2);
    assert.equal(result.matches[0].draftEnd, draft.length);
    assert.equal(result.comparedCharacters, 13);
    assert.equal(result.matchedCharacters, 12);
  }
  assert.equal(countReferenceCharacters('각ᆨ'), 2);
  assert.equal(countReferenceCharacters('각ᆨ'), 2);
});

test('overlapping source fragments have separate evidence and the coverage counts their union', () => {
  const draft = 'ABCDEFGHIJKLMNOPQR';
  const source = 'ABCDEFGHIJKLM💬거울GHIJKLMNOPQR';
  const result = compareReference(draft, source);
  assert.deepEqual(
    result.matches.map((m) => draft.slice(m.draftStart, m.draftEnd)),
    ['ABCDEFGHIJKLM', 'GHIJKLMNOPQR'],
  );
  for (const m of result.matches) {
    assert.equal(
      draft.slice(m.draftStart, m.draftEnd),
      source.slice(m.referenceStart, m.referenceEnd),
    );
  }
  assert.equal(result.matchedCharacters, 18);
  assert.equal(result.coveragePercent, 100);
  assert.equal(result.matchCount, 2);
});

test('duplicate copies in the source do not multiply the percentage, repeated uses in the draft count separately', () => {
  const phrase = '서로 다른 두 집단의 응답을 비교하였다';
  const draft = phrase + '경계' + phrase;
  const result = compareReference(draft, [phrase, phrase, phrase].join('중간'));
  assert.equal(result.matchCount, 2);
  assert.equal(result.matchedCharacters, 2 * countReferenceCharacters(phrase));
  assert.equal(result.comparedCharacters, result.matchedCharacters + 2);
  assert.equal(result.truncated, false);
});

test('full-length repeated text has bounded evidence and exact complete coverage', () => {
  const draft = '가'.repeat(REFERENCE_MAX_CHARS);
  const result = compareReference(draft, '가'.repeat(REFERENCE_MIN_MATCH));
  assert.equal(result.matches.length, 30);
  assert.equal(
    result.matchCount,
    REFERENCE_MAX_CHARS - REFERENCE_MIN_MATCH + 1,
  );
  assert.equal(result.matchedCharacters, REFERENCE_MAX_CHARS);
  assert.equal(result.truncated, true);
  const identical = compareReference(draft, draft);
  assert.equal(identical.matchCount, 1);
  assert.equal(identical.matches[0].draftEnd, REFERENCE_MAX_CHARS);
  assert.equal(identical.coveragePercent, 100);
  assert.equal(
    compareReference('𐐀'.repeat(REFERENCE_MAX_CHARS), '').comparedCharacters,
    REFERENCE_MAX_CHARS,
  );
  assert.throws(
    () => compareReference('가'.repeat(REFERENCE_MAX_CHARS + 1), draft),
    RangeError,
  );
  assert.throws(
    () => compareReference(draft, '𐐀'.repeat(REFERENCE_MAX_CHARS + 1)),
    RangeError,
  );
});

test('small matches and single-character gaps do not round to zero or full coverage', () => {
  const draft = '가'.repeat(19_988) + '나'.repeat(12);
  assert.equal(compareReference(draft, '나'.repeat(12)).coveragePercent, 0.06);
  assert.equal(
    compareReference(draft, draft.slice(0, -1)).coveragePercent,
    99.995,
  );
});

test('deterministic overlapping and reordered fragments agree with a direct search oracle', () => {
  let seed = 93;
  const random = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  for (let i = 0; i < 150; i++) {
    const source = Array.from(
      { length: 70 },
      () => '가을하늘누리바다'[random(7)],
    ).join('');
    let draft = '';
    for (let j = 0; j < 6; j++) {
      const start = random(50);
      draft += source.slice(start, start + 4 + random(19));
      if (random(5) === 0) draft += '쉼';
    }
    const expected = Array<boolean>(draft.length).fill(false);
    for (let start = 0; start <= draft.length - REFERENCE_MIN_MATCH; start++) {
      if (source.includes(draft.slice(start, start + REFERENCE_MIN_MATCH))) {
        expected.fill(true, start, start + REFERENCE_MIN_MATCH);
      }
    }
    const result = compareReference(draft, source);
    assert.equal(result.matchedCharacters, expected.filter(Boolean).length);
    assert.equal(result.truncated, false);
    const evidenced = Array<boolean>(draft.length).fill(false);
    for (const m of result.matches) {
      assert.equal(
        draft.slice(m.draftStart, m.draftEnd),
        source.slice(m.referenceStart, m.referenceEnd),
      );
      assert.equal(m.draftEnd - m.draftStart, m.matchedCharacters);
      evidenced.fill(true, m.draftStart, m.draftEnd);
    }
    assert.deepEqual(evidenced, expected);
  }
});
