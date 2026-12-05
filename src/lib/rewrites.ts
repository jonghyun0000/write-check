import type { Sentence } from './types.ts';

export type ApplyRewrite = (sentence: Sentence, replacement: string) => void;
export interface RewriteActions {
  onApplyRewrite?: ApplyRewrite;
  appliedRewrites?: ReadonlyMap<string, string>;
}

// These spans carry information that a stylistic edit must preserve verbatim.
const protectedSpans =
  /https?:\/\/[^\s<>"”“]+|\([^()\n]*\)|\[[^\]\n]*\]|“[^”\n]*”|‘[^’\n]*’|"[^"\n]*"|'[^'\n]*'|「[^」\n]*」|『[^』\n]*』|《[^》\n]*》|[+−-]?\d+(?:[.,:/~–-]\d+)*(?:[ \t]?(?:퍼센트포인트|퍼센트|%p|％|%|개월|시간|분기|학년|학기|만원|억원|달러|kg|km|cm|mm|명|인|개|건|배|점|등|곳|회|번|년|월|일|시|분|초|원|만|억|천|g|m))?|(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|서른)\s*(?:차례|시간|명|개|건|배|곳|번|달|해|시)|[A-Za-z][A-Za-z\d_-]*/gu;
const institutions =
  /[가-힣·]{1,20}(?:대학교|연구소|연구원|협회|위원회|교육청|통계청|학회)|[가-힣]{2,4}\s*(?:교수|박사|연구진)/gu;
const negative = /않|없|아니|아닌|아닐|아니다|못|(?:^|\s)안\s/gu;
// Reversing the direction of a reported change or opinion is not a style edit.
const direction = /증가|감소|상승|하락|찬성|반대|악화|개선|성공|실패/gu;
const attribution =
  /따르면|밝혔|발표했|조사한 결과|연구에 의하면|연구 결과|논문에|보고서에/gu;
const unsupportedText =
  /[\u0000-\u001f\u007f]|<\/?[A-Za-z][^<>]*>|\[.*?(?:입력|추가|확인|기입|출처명).*?\]|(?:해|써|적어|넣어|바꿔)\s*보세요[.!]?\s*$/u;
const ending = /([.!?。！？…])["'”’」』)\]]*$/u;

function sameTokens(original: string, replacement: string, pattern: RegExp) {
  const before = original.match(pattern) ?? [];
  const after = replacement.match(pattern) ?? [];
  return (
    before.length === after.length &&
    before.every((token, i) => token === after[i])
  );
}

export function validRewrite(
  sentence: Sentence,
  proposed: unknown,
): string | undefined {
  if (
    sentence.status === 'excluded' ||
    sentence.excludedRanges?.length ||
    typeof proposed !== 'string'
  )
    return;
  const original = sentence.text;
  const candidate = proposed.trim();
  if (
    !candidate ||
    candidate === original ||
    candidate.length < original.length * 0.35 ||
    candidate.length > Math.min(1200, original.length * 2 + 24) ||
    !/[가-힣]/u.test(candidate) ||
    unsupportedText.test(candidate) ||
    (/(?:하세요|하십시오|해 보세요|하면 좋겠습니다|필요가 있습니다)[.!]?$/u.test(
      candidate,
    ) &&
      !/(?:하세요|하십시오|해 보세요|하면 좋겠습니다|필요가 있습니다)[.!]?$/u.test(
        original,
      ))
  )
    return;
  const endingMark = original.match(ending)?.[1];
  if (endingMark && candidate.match(ending)?.[1] !== endingMark) return;
  if (
    !sameTokens(original, candidate, protectedSpans) ||
    !sameTokens(original, candidate, negative) ||
    !sameTokens(original, candidate, direction) ||
    !sameTokens(original, candidate, institutions)
  )
    return;
  // A missing source needs the student's evidence. Reject a newly asserted attribution.
  if (
    (candidate.match(attribution) ?? []).some(
      (term) => !original.includes(term),
    )
  )
    return;
  // A complete replacement should still share a content fragment with its source.
  const fragments = original.match(/[가-힣]{2,}/gu) ?? [];
  if (
    fragments.length &&
    !fragments.some((word) =>
      candidate.includes(word.slice(0, Math.min(3, word.length))),
    )
  )
    return;
  return candidate;
}

// Local suggestions only shorten known Korean expressions. The checker never supplies
// a missing source, number or assertion on the student's behalf.
const conciseExpressions: readonly (readonly [RegExp, string])[] = [
  [/하기[ \t]+위(?:하여|해(?:서)?)(?=\s)/gu, '하려고'],
  [/(수집|분류|정리|기록|검수|측정|분석|확인|선별)하는[ \t]+작업을[ \t]+(?:진행|수행)(?:하였다|했다)/gu, '$1했다'],
  [/(살펴보|알아보|검토하|확인하)도록[ \t]+하겠(?=다|습니다)/gu, '$1겠'],
  [/조사를[ \t]+실시(?:하였다|했다)/gu, '조사를 했다'],
  [/(할|될|볼|알|쓸|갈|올|줄|둘|낼|을)[ \t]+수가[ \t]+(있|없)/gu, '$1 수 $2'],
  [/여러[ \t]+가지[ \t]+다양한/gu, '다양한'],
  [/다시[ \t]+(?:한[ \t]*번[ \t]+)?재검토/gu, '재검토'],
  [/기록하는[ \t]+과정을[ \t]+거쳤다/gu, '기록했다'],
  [/통하여(?=\s)/gu, '통해'],
  [/활용하여(?=\s)/gu, '활용해'],
  [/이용하여(?=\s)/gu, '이용해'],
  [/하였습니다/gu, '했습니다'],
  [/하였다/gu, '했다'],
];

export function basicRewrite(sentence: Sentence): string | undefined {
  if (sentence.status === 'excluded' || sentence.excludedRanges?.length) return;
  const candidate = conciseExpressions.reduce(
    (value, [expression, replacement]) =>
      value.replace(expression, replacement),
    sentence.text,
  );
  return validRewrite(sentence, candidate);
}
