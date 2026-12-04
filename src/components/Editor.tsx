'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  BookOpen,
  ChevronDown,
  Eraser,
  FilePenLine,
  BookOpenText,
  LoaderCircle,
  LockKeyhole,
  ScanText,
  SlidersHorizontal,
} from 'lucide-react';
import { countCharacters, countSentences, MAX_CHARS } from '../lib/analysis';
import type { Exclusion, Genre, Options } from '../lib/types';
import {
  fields,
  purposes,
  type Purpose,
  type Field,
} from '../lib/collection-ui';
import Link from 'next/link';
import { TransferPreview } from './AdvancedPanel';
import { ADVANCED_LIMITS } from '../server/advanced-scope';
import { ArchiveChoice } from './CollectionControls';
import styles from './Editor.module.css';

interface EditorProps {
  fileImport: React.ReactNode;
  onGuide: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  advanced: boolean;
  recovering: boolean;
  purpose: Purpose;
  onPurpose: (purpose: Purpose) => void;
  field: Field;
  onField: (field: Field) => void;
  retain: boolean;
  onRetain: (retain: boolean) => void;
  skipCollection: boolean;
  onReplaceFromClipboard: () => void;
  text: string;
  onTextChange: (value: string) => void;
  options: Options;
  onOptionsChange: (options: Options) => void;
  onSubmit: (accessCode: string) => void;
  busy: boolean;
  error: string;
  onExample: () => void;
}

const genres: Genre[] = ['일반 과제', '보고서', '논문', '자기소개서', '감상문'];
const exclusions: { key: Exclusion; label: string }[] = [
  { key: 'quotes', label: '인용문' },
  { key: 'references', label: '참고문헌' },
  { key: 'cover', label: '표지' },
  { key: 'toc', label: '목차' },
];
const formatCount = new Intl.NumberFormat('ko-KR');

export default function Editor({
  fileImport,
  onGuide,
  inputRef,
  advanced,
  recovering,
  text,
  onTextChange,
  options,
  onOptionsChange,
  onSubmit,
  busy,
  error,
  onExample,
  field,
  onField,
  purpose,
  onPurpose,
  retain,
  onRetain,
  skipCollection,
  onReplaceFromClipboard,
}: EditorProps) {
  const id = useId();
  const submitButton = useRef<HTMLButtonElement>(null);
  const [accessCode, setAccessCode] = useState('');
  const [codeRequired, setCodeRequired] = useState(false);
  useEffect(() => {
    if (!advanced) return;
    const controller = new AbortController();
    void fetch('/api/advanced/', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(
        async (response) =>
          response.ok && (await response.json()).accessRequired === true,
      )
      .then((required) => {
        if (!controller.signal.aborted) setCodeRequired(required);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [advanced]);
  const [showEmptyError, setShowEmptyError] = useState(false);
  const characters = useMemo(() => countCharacters(text), [text]);
  const overLimit = characters > MAX_CHARS;
  const sentences = useMemo(
    () => (overLimit ? null : countSentences(text)),
    [text, overLimit],
  );
  const selectedCount = exclusions.filter(
    ({ key }) => options.exclude[key],
  ).length;
  const empty = !text.trim();
  const problem = overLimit
    ? `한 번에 ${formatCount.format(MAX_CHARS)}자까지 점검할 수 있어요. ${formatCount.format(characters - MAX_CHARS)}자를 줄여 주세요.`
    : showEmptyError && empty
      ? '점검할 글을 한 글자 이상 입력해 주세요.'
      : error;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || overLimit) return;
    if (empty) {
      setShowEmptyError(true);
      inputRef.current?.focus();
      return;
    }
    setShowEmptyError(false);
    onSubmit(advanced && codeRequired ? accessCode : '');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (
      advanced &&
      event.key === 'Enter' &&
      !event.nativeEvent.isComposing &&
      event.target instanceof HTMLInputElement &&
      event.target.type === 'password'
    ) {
      event.preventDefault();
      submitButton.current?.focus();
      return;
    }
    if (
      event.key !== 'Enter' ||
      !(event.ctrlKey || event.metaKey) ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    if (event.repeat || busy || overLimit) return;
    if (advanced) submitButton.current?.focus();
    else event.currentTarget.requestSubmit();
  }

  function clearInput() {
    if (!window.confirm('입력한 글을 모두 지울까요?')) return;
    setShowEmptyError(false);
    onTextChange('');
    inputRef.current?.focus();
  }

  return (
    <form
      className={styles.editor}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      aria-labelledby={`${id}-title`}
    >
      <div className={styles.sheet}>
        <header className={styles.header}>
          <h2 id={`${id}-title`} className={styles.title}>
            <span className={styles.titleIcon}>
              <FilePenLine size={22} aria-hidden />
            </span>
            과제 입력
          </h2>
          <button
            type="button"
            className={styles.example}
            onClick={() => {
              setShowEmptyError(false);
              onExample();
            }}
            disabled={busy}
          >
            <BookOpen size={16} aria-hidden /> 예시 불러오기
          </button>
        </header>

        <div className={styles.content}>
          <div className={styles.textGroup}>
            <div className={styles.inputHeading}>
              <label htmlFor={`${id}-text`} className={styles.fieldLabel}>
                본문
              </label>
              {text.length > 0 && (
                <button
                  type="button"
                  className={styles.clear}
                  disabled={busy}
                  onClick={clearInput}
                >
                  <Eraser size={14} aria-hidden /> 입력 지우기
                </button>
              )}
            </div>
            <div
              className={`${styles.writingArea} ${problem ? styles.invalid : ''}`}
            >
              <textarea
                ref={inputRef}
                id={`${id}-text`}
                value={text}
                readOnly={busy}
                spellCheck={false}
                autoCorrect="off"
                autoComplete="off"
                onPaste={(event) => {
                  const area = event.currentTarget;
                  if (
                    area.selectionStart === 0 &&
                    area.selectionEnd === area.value.length
                  )
                    onReplaceFromClipboard();
                }}
                onChange={(event) => {
                  setShowEmptyError(false);
                  onTextChange(event.target.value);
                }}
                aria-invalid={Boolean(problem)}
                aria-describedby={`${id}-counts${problem ? ' ' + id + '-error' : ''}`}
                placeholder="여기에 과제 본문을 붙여넣으세요."
              />
              <div id={`${id}-counts`} className={styles.counts}>
                <span>
                  공백 포함 <strong>{formatCount.format(characters)}</strong> /{' '}
                  {formatCount.format(MAX_CHARS)}자
                </span>
                <span>
                  {sentences === null
                    ? '문장 수 계산 보류'
                    : `${formatCount.format(sentences)}문장`}
                </span>
              </div>
            </div>
            {problem && (
              <p id={`${id}-error`} className={styles.error} role="alert">
                {problem}
              </p>
            )}
          </div>

          {fileImport}
        </div>
      </div>
      <aside className={styles.settings} aria-label="검사 설정">
        <h2 className={styles.sideTitle}>
          <SlidersHorizontal size={19} aria-hidden /> 검사 설정
        </h2>
        <div className={styles.genreRow}>
          <label htmlFor={`${id}-genre`} className={styles.fieldLabel}>
            문서 유형
          </label>
          <div className={styles.selectWrap}>
            <select
              id={`${id}-genre`}
              value={options.genre}
              disabled={busy}
              onChange={(event) =>
                onOptionsChange({
                  ...options,
                  genre: event.target.value as Genre,
                })
              }
            >
              {genres.map((genre) => (
                <option key={genre}>{genre}</option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden />
          </div>
        </div>

        <details className={styles.details}>
          <summary>
            <span className={styles.summaryTitle}>
              과제 분야와 검사 목적 (선택)
            </span>
            <ChevronDown size={15} aria-hidden />
          </summary>
          <div className={styles.classifications}>
            <div className={styles.genreRow}>
              <label htmlFor={id + '-field'} className={styles.fieldLabel}>
                과제 분야 <small>(선택)</small>
              </label>
              <div className={styles.selectWrap}>
                <select
                  id={id + '-field'}
                  value={field}
                  disabled={busy}
                  onChange={(e) => onField(e.target.value as Field)}
                >
                  {fields.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden />
              </div>
            </div>
            <div className={styles.genreRow}>
              <label htmlFor={id + '-purpose'} className={styles.fieldLabel}>
                검사 목적
              </label>
              <div className={styles.selectWrap}>
                <select
                  id={id + '-purpose'}
                  value={purpose}
                  disabled={busy}
                  onChange={(e) => onPurpose(e.target.value as Purpose)}
                >
                  {purposes.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden />
              </div>
            </div>
          </div>
        </details>
        <details className={styles.details}>
          <summary>
            <span className={styles.summaryTitle}>검사 제외 설정</span>
            <span className={styles.summaryState}>
              {selectedCount}개 선택 <ChevronDown size={16} aria-hidden />
            </span>
          </summary>
          <fieldset className={styles.choices} disabled={busy}>
            <legend className={styles.visuallyHidden}>
              검사에서 제외할 항목
            </legend>
            {exclusions.map(({ key, label }) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={options.exclude[key]}
                  onChange={(event) =>
                    onOptionsChange({
                      ...options,
                      exclude: {
                        ...options.exclude,
                        [key]: event.target.checked,
                      },
                    })
                  }
                />
                {label}
              </label>
            ))}
          </fieldset>
        </details>

        {!skipCollection && (
          <ArchiveChoice
            checked={retain}
            onChange={onRetain}
            disabled={busy}
            advanced={advanced}
          />
        )}
        <button className={styles.guideLink} type="button" onClick={onGuide}>
          <BookOpenText size={16} aria-hidden /> 점검 기준 자세히 보기
        </button>
      </aside>
      <div className={styles.submitPanel}>
        {advanced && (
          <div className={styles.transfer}>
            <p id={id + '-transfer'}>
              GPT 분석에 동의하면 문서 유형과 검사 대상 문장 구간·번호를 미국
              OpenAI에 보냅니다. 제외 설정을 적용한 뒤 앞에서 최대{' '}
              {ADVANCED_LIMITS.sentences}문장, 총{' '}
              {formatCount.format(ADVANCED_LIMITS.totalCharacters)}자까지
              전송합니다.
            </p>
            <TransferPreview text={text} options={options} />
            <p>
              OpenAI는 악용 방지를 위해 요청과 응답을 기본 최대 30일 보관할 수
              있습니다.{' '}
              <a
                href="https://developers.openai.com/api/docs/guides/your-data"
                target="_blank"
                rel="noopener noreferrer"
              >
                OpenAI 데이터 처리 안내
              </a>
            </p>
            <Link href="/basic/" scroll={false}>
              OpenAI 전송 없이 기본 점검만 이용하기
            </Link>
            {codeRequired && (
              <label className={styles.code}>
                접근 코드
                <input
                  type="password"
                  autoComplete="off"
                  disabled={busy}
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value)}
                />
              </label>
            )}
          </div>
        )}
        <div className={styles.actions}>
          <p className={styles.privacy}>
            <LockKeyhole size={15} aria-hidden /> 점검하면 원문과 설정을 Vercel
            서버로 보냅니다.{' '}
            {skipCollection
              ? '예시 과제는 이용 통계에서 제외합니다.'
              : '선택한 분야·목적, 입력 방식과 점검 신호는 원문 없이 이용 통계에 반영됩니다.'}
          </p>
          <button
            type="submit"
            ref={submitButton}
            className={styles.submit}
            aria-describedby={advanced ? id + '-transfer' : undefined}
            disabled={busy || overLimit}
            aria-keyshortcuts={
              advanced ? undefined : 'Control+Enter Meta+Enter'
            }
          >
            {busy ? (
              <LoaderCircle className={styles.loader} size={19} aria-hidden />
            ) : (
              <ScanText size={19} aria-hidden />
            )}
            {busy
              ? advanced && !recovering
                ? 'GPT 분석 중'
                : '기본 점검 중'
              : advanced
                ? '동의하고 GPT 분석하기'
                : '문장 점검하기'}
          </button>
        </div>
      </div>
    </form>
  );
}
