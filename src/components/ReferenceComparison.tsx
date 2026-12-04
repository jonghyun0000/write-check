'use client';

import { useId, useRef, useState } from 'react';
import { BookOpenText, ChevronDown, PencilLine } from 'lucide-react';
import { countCharacters } from '../lib/analysis';
import {
  compareReference,
  countReferenceCharacters,
  REFERENCE_MAX_CHARS,
  REFERENCE_MIN_MATCH,
} from '../lib/referenceCompare';
import styles from './ReferenceComparison.module.css';

type Props = {
  draft: string;
  reference: string;
  onReferenceChange: (value: string) => void;
  standalone?: boolean;
  onInvalidDraft?: () => void;
  onEditPassage?: (start: number, end: number) => void;
};

const format = (value: number) => value.toLocaleString('ko-KR');

const percent = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });

function formatCoverage(result: ReturnType<typeof compareReference>) {
  if (result.matchedCharacters > 0 && result.coveragePercent < 0.1)
    return '0.1% 미만';
  if (
    result.matchedCharacters < result.comparedCharacters &&
    result.coveragePercent > 99.9
  )
    return '99.9% 초과';
  return percent.format(result.coveragePercent) + '%';
}

function Excerpt({
  text,
  start,
  end,
  label,
}: {
  text: string;
  start: number;
  end: number;
  label: string;
}) {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const leading = Array.from(before).slice(-20).join('');
  const trailing = Array.from(after).slice(0, 20).join('');
  const line = before.split(/\r\n|[\n\r\u2028\u2029]/u).length;
  return (
    <div className={styles.excerpt}>
      <h4>
        {label}
        <span>{format(line)}행</span>
      </h4>
      <blockquote tabIndex={end - start > 300 ? 0 : undefined}>
        {before.length > leading.length && '…'}
        {leading}
        <mark>{text.slice(start, end)}</mark>
        {trailing}
        {after.length > trailing.length && '…'}
      </blockquote>
    </div>
  );
}

export default function ReferenceComparison({
  draft,
  reference,
  onReferenceChange,
  standalone = false,
  onInvalidDraft,
  onEditPassage,
}: Props) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(() => Boolean(reference));
  const [selected, setSelected] = useState(0);
  const [run, setRun] = useState<{
    draft: string;
    reference: string;
    result: ReturnType<typeof compareReference>;
  } | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [oversizedPaste, setOversizedPaste] = useState(false);
  const referenceLength = countCharacters(reference);
  const limit = format(REFERENCE_MAX_CHARS);
  const result =
    run?.draft === draft && run.reference === reference ? run.result : null;
  const match = result?.matches[selected];

  function invalidInput() {
    if (referenceLength > REFERENCE_MAX_CHARS)
      return {
        field: 'reference',
        message: '참고자료를 ' + limit + '자 이내로 줄여 주세요.',
      };
    if (
      draft.length > REFERENCE_MAX_CHARS * 2 ||
      countCharacters(draft) > REFERENCE_MAX_CHARS
    )
      return {
        field: 'draft',
        message: '과제를 ' + limit + '자 이내로 줄여 주세요.',
      };
    if (countReferenceCharacters(draft) < REFERENCE_MIN_MATCH)
      return {
        field: 'draft',
        message:
          '과제에 글자·숫자를 합해 ' +
          REFERENCE_MIN_MATCH +
          '자 이상 입력해 주세요.',
      };
    if (countReferenceCharacters(reference) < REFERENCE_MIN_MATCH)
      return {
        field: 'reference',
        message:
          '참고자료에 글자·숫자를 합해 ' +
          REFERENCE_MIN_MATCH +
          '자 이상 입력해 주세요.',
      };
    return null;
  }

  const issue = oversizedPaste
    ? {
        field: 'reference',
        message:
          '참고자료는 ' +
          limit +
          '자까지 입력할 수 있어 기존 내용을 유지했습니다. 필요한 부분만 붙여넣으세요.',
      }
    : attempted || referenceLength > REFERENCE_MAX_CHARS
      ? invalidInput()
      : null;

  function compare() {
    setOversizedPaste(false);
    setAttempted(true);
    const invalid = invalidInput();
    if (invalid) {
      if (invalid.field === 'reference') input.current?.focus();
      else onInvalidDraft?.();
      return;
    }
    setRun({ draft, reference, result: compareReference(draft, reference) });
    setSelected(0);
    setAttempted(false);
  }

  function updateReference(value: string) {
    if (value.length > 2 * REFERENCE_MAX_CHARS) {
      setOversizedPaste(true);
      setRun(null);
      return;
    }
    setOversizedPaste(false);
    onReferenceChange(value);
    setRun(null);
    setAttempted(false);
  }

  return (
    <section
      className={styles.panel}
      data-standalone={standalone || undefined}
      aria-label="내 자료와 대조하기"
    >
      {!standalone && (
        <h2 className={styles.heading}>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={expanded}
            aria-controls={id + '-body'}
            onClick={() => setExpanded(!expanded)}
          >
            <BookOpenText size={21} aria-hidden="true" />
            내 자료와 대조하기
            <ChevronDown
              size={18}
              className={styles.arrow}
              aria-hidden="true"
            />
          </button>
        </h2>
      )}
      <div
        id={id + '-body'}
        hidden={!standalone && !expanded}
        className={styles.body}
      >
        <div className={styles.labelRow}>
          {standalone ? (
            <h2>
              <BookOpenText size={19} aria-hidden="true" />
              <label htmlFor={id + '-reference'}>비교할 참고자료</label>
            </h2>
          ) : (
            <label htmlFor={id + '-reference'}>비교할 참고자료</label>
          )}
          <span>
            {format(referenceLength)} / {limit}자
          </span>
        </div>
        <textarea
          ref={input}
          id={id + '-reference'}
          value={reference}
          onChange={(event) => updateReference(event.target.value)}
          onPaste={(event) => {
            if (
              event.clipboardData.getData('text/plain').length >
              2 * REFERENCE_MAX_CHARS
            ) {
              event.preventDefault();
              setOversizedPaste(true);
              setRun(null);
            }
          }}
          placeholder="강의자료나 논문에서 과제에 참고한 부분을 붙여넣으세요."
          aria-describedby={
            id + '-privacy' + (issue ? ' ' + id + '-issue' : '')
          }
          aria-invalid={issue?.field === 'reference' || undefined}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          rows={4}
        />
        <p className={styles.note} id={id + '-privacy'}>
          참고자료는 이 탭에서만 대조하며 서버로 보내지 않습니다.
        </p>
        {issue && (
          <p className={styles.error} id={id + '-issue'} role="alert">
            {issue.message}
          </p>
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={compare}>
            일치 구절 찾기
          </button>
          {reference && (
            <button
              type="button"
              className={styles.quiet}
              onClick={() => {
                updateReference('');
                input.current?.focus();
              }}
            >
              참고자료 지우기
            </button>
          )}
        </div>
        {result && (
          <section className={styles.results} aria-label="참고자료 대조 결과">
            <div role="status" aria-atomic="true" className={styles.measure}>
              <h3>내 자료와 겹치는 글자</h3>
              <strong>{formatCoverage(result)}</strong>
              <p>
                과제의 글자·숫자 {format(result.comparedCharacters)}자 중{' '}
                {format(result.matchedCharacters)}자 일치
              </p>
            </div>
            <p className={styles.rule}>
              붙여넣은 자료와 {REFERENCE_MIN_MATCH}자 이상 연속으로 같은 구절을
              찾습니다. 공백·문장부호·기호는 빼고, 인용한 문구는 포함합니다.
            </p>
            {match ? (
              <>
                <div className={styles.matchHead}>
                  {result.matches.length > 1 ? (
                    <label>
                      확인할 일치 구절
                      <select
                        value={selected}
                        onChange={(event) =>
                          setSelected(Number(event.target.value))
                        }
                      >
                        {result.matches.map((item, index) => (
                          <option key={item.draftStart} value={index}>
                            {index + 1}번째 구절 ·{' '}
                            {format(item.matchedCharacters)}자
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <h3>일치한 구절</h3>
                  )}
                  <span>전체 {format(result.matchCount)}곳</span>
                </div>
                {result.truncated && (
                  <p className={styles.note}>
                    앞의 {format(result.matches.length)}곳을 표시합니다. 위
                    비율에는 전체 일치 구간을 반영했습니다.
                  </p>
                )}
                <div className={styles.pair}>
                  <Excerpt
                    label="내 과제"
                    text={draft}
                    start={match.draftStart}
                    end={match.draftEnd}
                  />
                  <Excerpt
                    label="참고자료"
                    text={reference}
                    start={match.referenceStart}
                    end={match.referenceEnd}
                  />
                </div>
                <div className={styles.guidance}>
                  <p>
                    원문 표현을 그대로 썼다면 인용 표시와 출처를 확인하세요.
                  </p>
                  {onEditPassage && (
                    <button
                      type="button"
                      className={styles.edit}
                      onClick={() =>
                        onEditPassage(match.draftStart, match.draftEnd)
                      }
                    >
                      <PencilLine size={15} aria-hidden="true" /> 과제에서 이
                      구절 수정하기
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className={styles.noMatch}>
                이 자료에서 기준을 충족하는 일치 구절을 찾지 못했습니다. 바꾸어
                쓴 내용도 출처를 확인하세요.
              </p>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
