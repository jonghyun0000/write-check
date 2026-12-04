import type {
  Exclusion,
  Finding,
  Genre,
  Options,
  Report,
  Sentence,
} from './types.ts';

export const MAX_CHARS = 20_000;
const VERSION = 'ko-style-1.1.0';
const REASONS: Record<Exclusion, string> = {
  quotes: '인용문',
  references: '참고문헌',
  cover: '표지',
  toc: '목차',
};

type Span = { start: number; end: number };
type Paragraph = Span & { index: number; text: string; section?: Exclusion };
type Word = { key: string; start: number; end: number };
type Features = {
  chunks: Word[][];
  phraseEnding: string;
  endingEvidence: string;
};
type ExcludedRange = NonNullable<Sentence['excludedRanges']>[number];

export function defaultOptions(): Options {
  return {
    genre: '일반 과제',
    exclude: { quotes: true, references: true, cover: true, toc: true },
    includeParagraphs: [],
  };
}

export function countCharacters(text: string): number {
  let length = 0;
  for (const _character of text) length++;
  return length;
}

function paragraphs(text: string): Paragraph[] {
  const lines: Paragraph[] = [];
  let section: Exclusion | undefined;
  let previousLineEnd = 0;
  let tocEntriesSeen = false;
  const bodyHeading =
    /^(?:(?:제\s*\d+\s*장|[IVXivx]+\s*[.)·]|[Ⅰ-Ⅹ]\s*[.)·]?|\d+(?:\.\d+)*[.)]?)\s*)?(?:서론|본문|본론|결론|들어가며|들어가면서|연구\s*(?:방법|결과|배경)|부록(?:\s*[A-Z가-힣0-9])?|감사의\s*말|추가\s*의견|느낀\s*점|토의|고찰|맺음말|작성\s*후기)$/u;
  for (const match of text.matchAll(/[^\r\n\u2028\u2029]+/gu)) {
    const line = match[0];
    const value = line.trim();
    if (!value) continue;
    const start = match.index + line.indexOf(value);
    const gap = text
      .slice(previousLineEnd, match.index)
      .replace(/\r\n|[\r\u2028\u2029]/gu, '\n');
    const afterBlank = /\n[^\S\n]*\n/u.test(gap);
    previousLineEnd = match.index + line.length;
    const heading =
      value.length <= 140
        ? value.replace(/^[#\s[【〈《*]+|[\s\]】〉》*:：]+$/gu, '').trim()
        : '';
    const plainHeading = heading.replace(
      /^(?:(?:\d+(?:\.\d+)*[.)]?|[IVXivx]+[.)]|[Ⅰ-Ⅹ][.)]?)\s+)/u,
      '',
    );
    const tocEntry = /(?:\.{2,}|…+|·{2,})\s*\d+$/u.test(value.slice(-80));
    const numbered =
      /^(?:\d+[\s.)]|[IVXivx]+[.)]|[Ⅰ-Ⅹ]|제\s*\d+\s*장|[-•])/u.test(value);
    const bodyProse = /(?:다|요)[.!?。！？][”’"']?$/u.test(value);
    const structuralHeading = /^#{1,6}\s+\S/u.test(value);
    let current: Exclusion | undefined;
    if (
      /^(?:참고\s*(?:문헌|자료)|인용\s*문헌|자료\s*출처|references|bibliography)$/iu.test(
        plainHeading,
      )
    ) {
      section = 'references';
    } else if (
      /^(?:목\s*차|차\s*례|contents|table of contents)$/iu.test(plainHeading)
    ) {
      section = 'toc';
      tocEntriesSeen = false;
    } else if (/^(?:표\s*지|겉\s*표지)$/u.test(plainHeading)) {
      section = 'cover';
    } else if (section === 'toc') {
      if (
        tocEntry ||
        (numbered &&
          !bodyProse &&
          !(afterBlank && tocEntriesSeen && bodyHeading.test(heading)))
      )
        tocEntriesSeen = true;
      else section = undefined;
    } else if (bodyHeading.test(heading) || structuralHeading) {
      section = undefined;
    } else if (
      section === 'cover' &&
      (value.length > 40 || bodyProse) &&
      !/^(?:제목|주제|과제명)\s*[:：]/u.test(value)
    ) {
      section = undefined;
    } else if (
      section === 'references' &&
      afterBlank &&
      bodyProse &&
      !/^(?:\[?\d+[\].)]|\S{1,20}\s*[(（])/u.test(value) &&
      !/(?:19|20)\d{2}|https?:\/\/|doi\s*:/iu.test(value)
    ) {
      section = undefined;
    }
    if (
      !section &&
      lines.length < 12 &&
      /^(?:과목명?|과제명|담당\s*교수|지도\s*교수|학번|학과|제출일|제출자|성명)\s*[:：]/u.test(
        value,
      )
    )
      current = 'cover';
    if (!section && tocEntry) current = 'toc';
    lines.push({
      index: lines.length,
      start,
      end: start + value.length,
      text: value,
      section: current ?? section,
    });
  }
  return lines;
}

const STOP = /[.!?。！？…]/u;
const CLOSER = /["'”’»」』)\]】》〉]/u;
const QUOTE_SUFFIX =
  /^(?:라(?:고|는|며|면서|던)|이(?:라고|라는|라며|라면서|라던)|고|[은는이가을를에도와과의로])/u;

function nonterminalPeriod(line: string, i: number): boolean {
  if (line[i] !== '.') return false;
  const prev = line[i - 1] ?? '',
    next = line[i + 1] ?? '';
  if (/[\da-z]/iu.test(prev) && /[\da-z]/iu.test(next)) return true;
  const prefix = line.slice(Math.max(0, i - 13), i + 1);
  if (
    /(?:^|[^A-Za-z])(?:Dr|Mr|Mrs|Ms|Prof|vs|Fig|No|e\.g|i\.e|et al|[A-Z](?:\.[A-Z])+)\.$/iu.test(
      prefix,
    )
  )
    return true;
  return (
    i <= 5 &&
    /^(?:\d+(?:\.\d+)*|[A-Za-z]|[가나다라마바사아자차카타파하])\.$/u.test(
      line.slice(0, i + 1),
    ) &&
    /\s/u.test(next)
  );
}

function linkSpans(line: string): Span[] {
  const links: Span[] = [];
  // Protect punctuation inside URLs, e-mail and DOI paths; leave terminal prose punctuation outside.
  const identifiers =
    /(?:https?:\/\/|www\.)[^\s<>"“”‘’「」『』]+|(?<![a-z0-9._+-])[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+|(?:doi:\s*)?10\.\d{4,9}\/[a-z0-9._;()/:!?#=%&+-]+/giu;
  // Avoid scanning common plain paragraphs for identifiers.
  if (!/https?:\/\/|www\.|@|10\.\d{4,9}\//iu.test(line)) return links;
  for (const m of line.matchAll(identifiers)) {
    let end = m.index + m[0].length;
    while (end > m.index && /[.!?。！？…)\]】,;:]/u.test(line[end - 1])) end--;
    links.push({ start: m.index, end });
  }
  return links;
}

function sentenceSpans(paragraph: Paragraph): Span[] {
  const line = paragraph.text;
  const spans: Span[] = [];
  const links = linkSpans(line);
  let linkIndex = 0;
  let start = 0;
  function append(end: number) {
    while (start < end && /\s/u.test(line[start])) start++;
    let trimmed = end;
    while (trimmed > start && /\s/u.test(line[trimmed - 1])) trimmed--;
    if (trimmed > start)
      spans.push({
        start: paragraph.start + start,
        end: paragraph.start + trimmed,
      });
    start = end;
  }
  for (let i = 0; i < line.length; i++) {
    if (linkIndex < links.length && i === links[linkIndex].start) {
      i = links[linkIndex++].end - 1;
      continue;
    }
    if (!STOP.test(line[i]) || nonterminalPeriod(line, i)) continue;
    if (
      line[i] === '.' &&
      line[i + 1] === '.' &&
      /\d/u.test(line[i - 1] ?? '') &&
      /\d/u.test(line[i + 2] ?? '')
    )
      continue;
    let end = i + 1;
    while (end < line.length && STOP.test(line[end])) end++;
    const beforeClosers = end;
    while (end < line.length && CLOSER.test(line[end])) end++;
    if (end > beforeClosers && QUOTE_SUFFIX.test(line.slice(end, end + 8))) {
      i = end - 1;
      continue;
    }
    // Keep dotted table-of-contents leaders with their page number.
    if (
      paragraph.section === 'toc' &&
      beforeClosers - i > 1 &&
      /^\s*\d+\s*$/u.test(line.slice(end))
    ) {
      i = end - 1;
      continue;
    }
    while (
      end < line.length &&
      (STOP.test(line[end]) || CLOSER.test(line[end]))
    )
      end++;
    append(end);
    i = end - 1;
  }
  append(line.length);
  return spans;
}

export function countSentences(text: string): number {
  return paragraphs(text).reduce(
    (total, paragraph) => total + sentenceSpans(paragraph).length,
    0,
  );
}

const OPEN_QUOTES: Record<string, string> = {
  '“': '”',
  '‘': '’',
  '「': '」',
  '『': '』',
  '«': '»',
  '"': '"',
  "'": "'",
};

function quotedSpans(text: string): Span[] {
  const stack: { start: number; close: string }[] = [];
  const pairs: Span[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (
      (char === "'" || char === '’') &&
      /[a-z]/iu.test(text[i - 1] ?? '') &&
      /[a-z]/iu.test(text[i + 1] ?? '')
    )
      continue;
    if (stack.length && stack[stack.length - 1].close === char) {
      const open = stack.pop()!;
      pairs.push({ start: open.start, end: i + 1 });
    } else if (char === "'" && /[a-z]/iu.test(text[i - 1] ?? '')) {
      continue;
    } else if (Object.hasOwn(OPEN_QUOTES, char)) {
      stack.push({ start: i, close: OPEN_QUOTES[char] });
    }
  }
  pairs.sort((a, b) => a.start - b.start || b.end - a.end);
  const disjoint: Span[] = [];
  for (const pair of pairs) {
    if (!disjoint.length || pair.start >= disjoint[disjoint.length - 1].end)
      disjoint.push(pair);
  }
  return disjoint;
}

function visibleParts(sentence: Sentence, masks: ExcludedRange[]): Span[] {
  const parts: Span[] = [];
  let cursor = sentence.start;
  for (const mask of masks) {
    if (cursor < mask.start) parts.push({ start: cursor, end: mask.start });
    cursor = mask.end;
  }
  if (cursor < sentence.end) parts.push({ start: cursor, end: sentence.end });
  return parts;
}

function evidenceTokens(text: string, range: Span): Word[] {
  const value = text.slice(range.start, range.end);
  return Array.from(value.matchAll(/[\p{L}\p{M}\p{N}]+/gu), (m) => ({
    key: m[0].normalize('NFC').toLowerCase(),
    start: range.start + m.index,
    end: range.start + m.index + m[0].length,
  }));
}

const SOURCE_SIGNAL =
  /(?:조사|연구|통계|설문)\s*(?:결과|자료|에\s*(?:따르면|의하면))|(?<![\d.,])\d+(?:[.,]\d+)*\s*(?:[%％]|퍼센트|배\s*(?:증가|감소|높|낮))|(?<![\p{L}\p{N}])(?:\d{1,12}|[이삼사오육칠팔구십백천]{1,12})\s*분의\s*(?:\d{1,12}|[일이삼사오육칠팔구십]{1,12})/gu;
const SOURCE_MARK =
  /https?:\/\/|www\.|(?:doi\s*:\s*)?10\.\d{4,9}\/|[(（][^()（）\n\0]{0,65}(?:19|20)\d{2}[a-z]?[^()（）\n\0]{0,16}[)）]|\[\s*\d+(?:[–—~,\s-]+\d+)*\s*\]/iu;
const SOURCE_LABEL =
  /(?:출처|자료(?:\s*출처)?|근거\s*자료|source)\s*[:：]\s*([^\n\0]+)/iu;
const EMPTY_SOURCE =
  /^(?:[.?!…)\]）]+$|미정|미기재|없음|불명|확인\s*(?:중|예정|필요)|추가\s*예정|작성\s*예정|TBD\b)/iu;
const NAMED_ATTRIBUTION =
  /(?:통계청|교육부|환경부|보건복지부|고용노동부|국토교통부|문화체육관광부|질병관리청|한국은행|[가-힣]{2,24}(?:연구원|연구소|개발원|진흥원|공단|공사|대학교|위원회|협회|청))[이가의은는]?\s*(?:[가-힣 A-Za-z\d·]{0,32}?(?:조사|통계|보고서|자료))?\s*(?:에\s*(?:따르면|의하면|의한)|에서\s*(?:조사|발표|공개)|에서\s*발표한)/u;
// Only ask for absolute counts in population claims. Counts in an ordinary
// narrative (e.g. measuring three samples) are not a citation cue.
const POPULATION_SCOPE =
  /전국|국내|우리나라|전\s*세계|전\s*국민|전체\s*(?:인구|가구|학생|응답자|조사\s*대상|참여자|대학|사업체|사업장)/u;
const POPULATION_COUNT =
  /(?<![\p{L}\p{N}.,])(?:\d+(?:[,.]\d+)*(?:\s*[백천만억조])?|수[십백천만억조]|(?=[일이삼사오육칠팔구십백천만억조]{0,15}[십백천만억조])[일이삼사오육칠팔구십백천만억조]{1,16})\s*(?:여\s*)?(?:명|가구|건|곳|개소|개교|개사|개국|개\s*(?:학교|대학|기관|업체|사업장|시설))/u;
const ASSIGNED_RATE =
  /^\s*(?:(?:으?로|에|를)\s*)?(?:각각\s*)?(?:(?:설정|고정|조절|조정|유지|제한|배분|배정|가정|희석)(?!되|된|될|돼|됐)|맞추|맞췄|맞춘)/u;
const CLAUSE_BOUNDARY =
  /[;；]|(?<!\s)\s+(?:반면(?:에)?|한편|하지만|그러나|또한)(?=[,\s])|[,，]\s*(?=(?:반면|한편|하지만|그러나|또한|다른\s|별도|다음\s|두\s?번째))/gu;

function explicitSource(value: string): boolean {
  const label = SOURCE_LABEL.exec(value);
  return (
    !!label &&
    !EMPTY_SOURCE.test(label[1].trim()) &&
    /[\p{L}\p{N}]/u.test(label[1])
  );
}

function followingSource(text: string, end: number): boolean {
  // A source line can wrap once, but a new block or a bibliography cannot
  // silently explain an earlier claim. Strip only the one permitted break.
  const next = text
    .slice(end, end + 240)
    .replace(/^[ \t]*(?:(?:\r\n|[\r\n\u2028\u2029])[ \t]*)?/u, '')
    .split(/[\r\n\u2028\u2029]/u, 1)[0];
  if (/^(?:출처|자료(?:\s*출처)?|근거\s*자료|source)\s*[:：]/iu.test(next))
    return explicitSource(next);
  const suffix =
    /^(?:[(（][^()（）\n]{1,80}[)）]|\[[\d\s,–—~-]+\])(?=\s*(?:$|[.!?。！？]))/u.exec(
      next,
    );
  return !!suffix && SOURCE_MARK.test(suffix[0]);
}

function claimCue(clause: string): string | undefined {
  for (const match of clause.matchAll(SOURCE_SIGNAL)) {
    const tail = clause.slice(match.index + match[0].length);
    if (/(?:[%％]|퍼센트)$/u.test(match[0]) && ASSIGNED_RATE.test(tail))
      continue;
    if (
      /(?:결과|자료)$/u.test(match[0]) &&
      /^(?:를|의)?\s*(?:정리|수집|분류|입력|준비|코딩|작성|첨부)/u.test(tail)
    )
      continue;
    return match[0];
  }
  if (POPULATION_SCOPE.test(clause)) return POPULATION_COUNT.exec(clause)?.[0];
  return undefined;
}

function uncitedSignal(
  sentence: Sentence,
  visible: Span[],
  text: string,
): string | undefined {
  // A barrier prevents the two sides of a quotation from forming an invented cue. An outside citation can still qualify the clause.
  const pieces: string[] = [];
  let cursor = sentence.start;
  for (const part of visible) {
    if (part.start > cursor) pieces.push('\u0000');
    pieces.push(text.slice(part.start, part.end));
    cursor = part.end;
  }
  const readable = pieces.join('');
  const clauses = readable.split(CLAUSE_BOUNDARY);
  for (const [index, clause] of clauses.entries()) {
    if (
      SOURCE_MARK.test(clause) ||
      explicitSource(clause) ||
      NAMED_ATTRIBUTION.test(clause)
    )
      continue;
    const cue = claimCue(clause);
    if (
      cue &&
      (index < clauses.length - 1 || !followingSource(text, sentence.end))
    )
      return cue;
  }
  return undefined;
}
const ENDING =
  /(있습니다|없습니다|했습니다|됩니다|합니다|입니다|있었다|없었다|하였다|했다|된다|한다|이다|있다|없다)$/u;
const LENGTH_LIMIT: Record<Genre, number> = {
  '일반 과제': 34,
  보고서: 38,
  논문: 45,
  자기소개서: 30,
  감상문: 32,
};

function localFindings(
  sentence: Sentence,
  visible: Span[],
  chunks: Word[][],
  text: string,
  genre: Genre,
): Features {
  const wordCount = chunks.reduce((n, words) => n + words.length, 0);
  if (wordCount > LENGTH_LIMIT[genre]) {
    const longest = chunks.reduce(
      (a, b) => (a.length >= b.length ? a : b),
      [] as Word[],
    );
    sentence.findings.push({
      kind: 'length',
      title: '긴 문장',
      reason: '인용 제외 후 단어 묶음이 ' + wordCount + '개입니다.',
      suggestion: '한 문장 안에 다른 주장이나 과정이 함께 담겼는지 살펴보세요.',
      evidence: text.slice(
        longest[0].start,
        longest[Math.min(5, longest.length - 1)].end,
      ),
    });
  }
  const source = uncitedSignal(sentence, visible, text);
  if (source)
    sentence.findings.push({
      kind: 'source',
      title: '출처 확인',
      reason:
        '수치나 연구를 가리키는 구절에서 출처를 확인해 보세요. 같은 절의 인용 표식과 바로 뒤의 출처 표기를 살폈습니다.',
      suggestion:
        '직접 조사한 값이면 조사 방법을, 인용한 값이면 참고 자료가 어디에 표시됐는지 확인해 보세요.',
      evidence: source,
    });
  const lastWord = chunks[chunks.length - 1]?.at(-1);
  const endingEvidence = lastWord
    ? (ENDING.exec(text.slice(lastWord.start, lastWord.end))?.[0] ?? '')
    : '';
  return { chunks, phraseEnding: endingEvidence, endingEvidence };
}

function addRepetitions(
  sentences: Sentence[],
  features: Map<Sentence, Features>,
  text: string,
) {
  const owners = new Map<string, { last: string; n: number }>();
  function visit(
    f: Features,
    use: (key: string, first: Word, third: Word) => void,
  ) {
    for (const words of f.chunks) {
      for (let i = 0; i + 2 < words.length; i++) {
        const key = [words[i].key, words[i + 1].key, words[i + 2].key].join(
          ' ',
        );
        use(key, words[i], words[i + 2]);
      }
    }
  }
  for (const sentence of sentences) {
    const f = features.get(sentence);
    if (!f) continue;
    visit(f, (key) => {
      const owner = owners.get(key);
      if (!owner) owners.set(key, { last: sentence.id, n: 1 });
      else if (owner.last !== sentence.id) {
        owner.last = sentence.id;
        owner.n++;
      }
    });
  }
  for (const sentence of sentences) {
    const f = features.get(sentence);
    if (!f) continue;
    let strongest: { n: number; start: number; end: number } | undefined;
    visit(f, (key, first, third) => {
      const n = owners.get(key)!.n;
      if (n > 1 && n > (strongest?.n ?? 0))
        strongest = { n, start: first.start, end: third.end };
    });
    if (strongest)
      sentence.findings.push({
        kind: 'repetition',
        title: '반복된 표현',
        reason: '같은 세 단어가 본문 ' + strongest.n + '개 문장에 나옵니다.',
        suggestion:
          '같은 의미를 되풀이한 곳인지 확인하세요. 용어나 절차를 일관되게 쓴 경우에는 유지해도 좋습니다.',
        evidence: text.slice(strongest.start, strongest.end),
      });
  }
}

function addParagraphOpenings(
  sentences: Sentence[],
  features: Map<Sentence, Features>,
  text: string,
) {
  const connective =
    /^(?:따라서|그러나|그러므로|한편|또한|반면|더불어|결론적으로|마찬가지로)$/u;
  let lastParagraph = -1;
  let lastConnective = '';
  for (const sentence of sentences) {
    if (sentence.paragraph === lastParagraph) continue;
    const first = features.get(sentence)?.chunks[0]?.[0];
    const word =
      first && first.start === sentence.start
        ? text.slice(first.start, first.end)
        : '';
    if (
      connective.test(word) &&
      word === lastConnective &&
      sentence.paragraph === lastParagraph + 1
    ) {
      sentence.findings.push({
        kind: 'flow',
        title: '문단의 연결 표현',
        reason: '이어지는 두 문단이 같은 접속 표현으로 시작합니다.',
        suggestion: '앞 문단과 예시·대조·결론 중 어떤 관계인지 확인해 보세요.',
        evidence: word,
      });
    }
    lastParagraph = sentence.paragraph;
    lastConnective = word;
  }
}

function addEndings(sentences: Sentence[], features: Map<Sentence, Features>) {
  let start = 0;
  while (start < sentences.length) {
    const first = sentences[start];
    const ending = features.get(first)?.phraseEnding;
    let end = start + 1;
    if (ending) {
      while (
        end < sentences.length &&
        sentences[end].paragraph === first.paragraph &&
        features.get(sentences[end])?.phraseEnding === ending
      )
        end++;
      if (end - start >= 3) {
        for (let i = start; i < end; i++)
          sentences[i].findings.push({
            kind: 'endings',
            title: '반복된 문장 끝',
            reason:
              '같은 문단의 연속된 ' +
              (end - start) +
              '개 문장이 같은 표현으로 끝납니다.',
            suggestion:
              '각 문장이 서로 다른 관찰을 설명하는지 살펴보세요. 의도적으로 문체를 맞췄다면 그대로 두어도 좋습니다.',
            evidence: features.get(sentences[i])!.endingEvidence,
          });
      }
    }
    start = end;
  }
}

export function analyze(text: string, options: Options): Report {
  const chars = countCharacters(text);
  if (chars > MAX_CHARS)
    throw new RangeError(
      '최대 ' +
        MAX_CHARS.toLocaleString('ko-KR') +
        '자까지 분석할 수 있습니다.',
    );
  const sentences: Sentence[] = [];
  const features = new Map<Sentence, Features>();
  const forceInclude = new Set(options.includeParagraphs);
  const quotes = options.exclude.quotes ? quotedSpans(text) : [];
  let quoteIndex = 0;

  for (const p of paragraphs(text)) {
    const include = forceInclude.has(p.index);
    const excluded =
      !include && p.section && options.exclude[p.section]
        ? p.section
        : !include && options.exclude.quotes && /^>/u.test(p.text)
          ? 'quotes'
          : undefined;
    for (const span of sentenceSpans(p)) {
      const sentence: Sentence = {
        id: 's' + (sentences.length + 1),
        paragraph: p.index,
        ...span,
        text: text.slice(span.start, span.end),
        status: 'clear',
        findings: [],
      };
      sentences.push(sentence);
      if (excluded) {
        sentence.status = 'excluded';
        sentence.excludedReason = REASONS[excluded];
        continue;
      }
      while (quoteIndex < quotes.length && quotes[quoteIndex].end <= span.start)
        quoteIndex++;
      const masks: ExcludedRange[] = [];
      if (!include) {
        for (
          let j = quoteIndex;
          j < quotes.length && quotes[j].start < span.end;
          j++
        ) {
          masks.push({
            start: Math.max(span.start, quotes[j].start),
            end: Math.min(span.end, quotes[j].end),
            reason: REASONS.quotes,
          });
        }
      }
      if (masks.length) sentence.excludedRanges = masks;
      const visible = visibleParts(sentence, masks);
      const chunks = visible
        .map((part) => evidenceTokens(text, part))
        .filter((words) => words.length);
      if (!chunks.length) {
        sentence.status = 'excluded';
        sentence.excludedReason = masks.length
          ? REASONS.quotes
          : '검사할 단어 없음';
        continue;
      }
      features.set(
        sentence,
        localFindings(sentence, visible, chunks, text, options.genre),
      );
    }
  }

  addRepetitions(sentences, features, text);
  addEndings(sentences, features);
  addParagraphOpenings(sentences, features, text);
  const counts = {
    total: sentences.length,
    review: 0,
    clear: 0,
    excluded: 0,
    eligible: 0,
  };
  for (const sentence of sentences) {
    if (sentence.findings.length) sentence.status = 'review';
    counts[sentence.status]++;
  }
  counts.eligible = counts.total - counts.excluded;
  return {
    text,
    options: {
      ...options,
      exclude: { ...options.exclude },
      includeParagraphs: [...options.includeParagraphs],
    },
    sentences,
    counts,
    chars,
    version: VERSION,
  };
}
