'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  BookOpenText,
  CheckCheck,
  ChevronRight,
  Fingerprint,
  Info,
  Quote,
  Repeat2,
  ScanText,
  ShieldCheck,
} from 'lucide-react';
import { countCharacters, defaultOptions, MAX_CHARS } from '../lib/analysis';
import type { Options } from '../lib/types';
import { runCheck } from '../lib/run-check';
import { ReceiptPanel } from './CollectionControls';
import Editor from './Editor';
import Review from './Review';
import HelpDialog, { type HelpMode } from './HelpDialog';
import PaperIllustration from './PaperIllustration';
import InstallControl from './InstallControl';
import installStyles from './InstallControl.module.css';
import FileImport from './FileImport';
import AdvancedPanel from './AdvancedPanel';
import { useWorkspaceSession } from './WorkspaceSession';

const example = `대학 도서관의 빈자리 문제를 살펴보기 위해 평일 오후에 열람실을 방문했다. 학생들의 학습 환경을 개선하기 위해 좌석 이용 시간을 기록했다. 학생들의 학습 환경을 개선하기 위해 예약 화면도 함께 살펴보았다.

오후 세 시에는 전체 좌석의 72%가 사용 중이었다. 창가 쪽 좌석에는 가방만 놓인 경우가 있었다. 다음 조사에서는 같은 시간에 여러 층을 관찰해 차이를 비교하려 한다.

참고문헌
현장 관찰 기록, 도서관 좌석 이용 조사 노트.`;
const criteria = [
  { icon: Repeat2, title: '반복되는 표현', body: '여러 문장에 되풀이된 구절' },
  { icon: Quote, title: '근거와 출처', body: '수치와 인용을 확인할 문장' },
  {
    icon: AlignLeft,
    title: '문장 길이와 흐름',
    body: '나누어 읽거나 다듬어 볼 대목',
  },
];
function Wordmark() {
  return (
    <span className="wordmark">
      <img alt="" src="/mark.svg" width="33" height="33" />
      <b>
        WRITE<span>CHECK</span>
      </b>
    </span>
  );
}

export default function Workspace({
  mode = 'advanced',
}: {
  mode?: 'basic' | 'advanced';
}) {
  const advanced = mode === 'advanced';
  const {
    text,
    setText,
    options,
    setOptions,
    report,
    setReport,
    previous,
    setPrevious,
    view,
    setView,
    advancedMemory,
    purpose,
    setPurpose,
    field,
    setField,
    inputMethod,
    setInputMethod,
    receipt,
    setReceipt,
  } = useWorkspaceSession();
  const [retain, setRetain] = useState(false);
  const attemptId = useRef<{
    payload: string;
    id: string;
    deletionToken?: string;
  } | null>(null);
  const [help, setHelp] = useState<HelpMode | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [pendingOptions, setPendingOptions] = useState<Options | null>(null);
  const [retryOptions, setRetryOptions] = useState<Options | null>(null);
  const active = useRef<AbortController | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const editorInput = useRef<HTMLTextAreaElement>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );

  function cancelAnalysis() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setRecovering(false);
    setPendingOptions(null);
    setRetryOptions(null);
  }
  function focusWorkspace() {
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      top.current?.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
  }
  function clear(exampleText = '') {
    cancelAnalysis();
    setText(exampleText);
    setField('미선택');
    setPurpose('미선택');
    setInputMethod('paste');
    setReceipt(null);
    setRetain(false);
    attemptId.current = null;
    setReport(null);
    setPrevious(null);
    setError('');
    setOptions(defaultOptions());
    setHelp(null);
    setView('edit');
    focusWorkspace();
  }
  function edit(sentenceId?: string) {
    cancelAnalysis();
    setRetain(false);
    setView('edit');
    setError('');
    const sentence = report?.sentences.find((item) => item.id === sentenceId);
    if (!sentence || !report || text !== report.text) return focusWorkspace();
    // A textarea normalizes CRLF from imported documents to a single LF.
    const offset = (end: number) =>
      text.slice(0, end).replace(/\r\n?/g, '\n').length;
    requestAnimationFrame(() => {
      const input = editorInput.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(offset(sentence.start), offset(sentence.end));
      input.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
  function updateText(value: string) {
    cancelAnalysis();
    setText(value);
    setRetain(false);
    if (!value) {
      setInputMethod('paste');
      setReceipt(null);
    }
    setError('');
    if (options.includeParagraphs.length)
      setOptions((o) => ({ ...o, includeParagraphs: [] }));
    if (!value) {
      setReport(null);
      setPrevious(null);
    }
  }
  async function submit(
    nextOptions = options,
    adjust = false,
    accessCode = '',
  ) {
    if (!adjust && active.current) return;
    if (!text.trim() || countCharacters(text) > MAX_CHARS) {
      setError(
        !text.trim()
          ? '점검할 글을 입력해 주세요.'
          : '한 번에 20,000자까지 점검할 수 있습니다.',
      );
      return;
    }
    cancelAnalysis();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    if (adjust) setPendingOptions(nextOptions);
    const payload = JSON.stringify([
      text,
      nextOptions,
      field,
      purpose,
      inputMethod,
      retain,
      adjust,
      advanced,
    ]);
    if (attemptId.current?.payload !== payload) {
      // The same consented run keeps control of withdrawal even if its response is lost.
      const archive = retain && !adjust && text !== example;
      const deletionToken = archive
        ? btoa(
            String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
          )
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replace(/=+$/, '')
        : undefined;
      attemptId.current = { payload, id: crypto.randomUUID(), deletionToken };
    }
    const { id: requestId, deletionToken } = attemptId.current;
    const collection =
      adjust || text === example
        ? { skip: true as const }
        : {
            requestId,
            field,
            purpose,
            inputMethod,
            retainContent: retain,
            deletionToken,
          };
    if (deletionToken)
      setReceipt({
        statistics: 'unavailable',
        retention: 'unavailable',
        deletionToken,
      });
    try {
      const result = await runCheck(
        text,
        nextOptions,
        collection,
        controller.signal,
        advanced && !adjust,
        accessCode,
        () => {
          if (controller === active.current) setRecovering(true);
        },
      );
      if (controller !== active.current) return;
      const next = result.report;
      if (result.outcome) advancedMemory.set(next, result.outcome);
      if (
        !adjust &&
        report &&
        (report.text !== next.text ||
          JSON.stringify(report.options) !== JSON.stringify(next.options))
      )
        setPrevious(report);
      if (!adjust) {
        setReceipt(
          deletionToken && result.collection?.retention !== 'not_requested'
            ? {
                statistics: 'unavailable',
                retention: 'unavailable',
                ...result.collection,
                deletionToken:
                  result.collection?.deletionToken ?? deletionToken,
              }
            : (result.collection ?? null),
        );
        setRetain(false);
      }
      attemptId.current = null;
      setReport(next);
      setOptions(next.options);
      setView('review');
      if (!adjust) focusWorkspace();
    } catch (cause) {
      if (controller !== active.current) return;
      if (adjust) setRetryOptions(nextOptions);
      setError(
        controller.signal.aborted
          ? '서버 응답 시간이 길어 점검을 멈췄습니다. 다시 시도해 주세요.'
          : cause instanceof TypeError
            ? '서버에 연결할 수 없습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.'
            : cause instanceof Error
              ? cause.message
              : '점검을 마치지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      if (controller === active.current) {
        active.current = null;
        setBusy(false);
        setRecovering(false);
        setPendingOptions(null);
      }
    }
  }
  const reviewing = view === 'review' && !!report;
  return (
    <>
      <a className="skip-link" href="#workspace">
        점검 도구로 건너뛰기
      </a>
      <header className="site-header">
        <div className="wrap header-inner">
          <a
            className="brand-link"
            href="#workspace"
            aria-label="WRITE CHECK 문장 점검"
            onClick={(e) => {
              e.preventDefault();
              edit();
            }}
          >
            <Wordmark />
          </a>
          <nav aria-label="주 메뉴">
            <Link
              href="/"
              scroll={false}
              className={advanced ? 'nav-selected' : undefined}
              aria-current={advanced ? 'page' : undefined}
            >
              GPT 고급 분석
            </Link>
            <Link
              href="/basic/"
              scroll={false}
              className={!advanced ? 'nav-selected' : undefined}
              aria-current={!advanced ? 'page' : undefined}
            >
              기본 점검
            </Link>
          </nav>
          <button className="header-private" onClick={() => setHelp('privacy')}>
            <ShieldCheck size={16} /> 원문 보호
          </button>
        </div>
      </header>
      <main className="wrap stage">
        {!reviewing && (
          <section className="hero" aria-labelledby="title">
            <div className="hero-copy">
              <div className="hero-kicker">
                <span className="kicker-line" /> 대학생을 위한 무료 글쓰기 도구
              </div>
              <h1 id="title">
                {advanced ? (
                  <>
                    한 문장씩, <em>GPT 고급 분석</em>
                  </>
                ) : (
                  <>
                    제출 전, <em>내 문장 점검하기</em>
                  </>
                )}
              </h1>
              <p>
                {advanced ? (
                  <>
                    과제를 붙여 넣거나 파일을 올려 문장별 GPT 설명을 확인하세요.
                    <br className="desktop-break" /> GPT 연결이 어려우면 같은
                    글로 기본 점검을 진행합니다.
                  </>
                ) : (
                  <>
                    과제를 붙여 넣거나 파일에서 본문을 가져오세요.
                    <br className="desktop-break" /> 반복 표현, 문장 흐름,
                    출처를 문장별로 짚어 드립니다.
                  </>
                )}
              </p>
            </div>
            <PaperIllustration />
          </section>
        )}
        <div
          ref={top}
          tabIndex={-1}
          id="workspace"
          className={reviewing ? 'results-anchor' : 'edit-grid'}
        >
          {reviewing ? (
            <>
              <ReceiptPanel receipt={receipt} />
              <Review
                report={report}
                previous={previous}
                optionsDraft={pendingOptions ?? options}
                supplement={
                  advanced && !busy ? (
                    <AdvancedPanel
                      report={report}
                      outcome={advancedMemory.get(report)}
                      onEdit={() => edit()}
                      onEditSentence={edit}
                    />
                  ) : null
                }
                requestStatus={
                  busy ? (
                    <p role="status">변경한 조건으로 기본 점검 중입니다.</p>
                  ) : error ? (
                    <div role="alert" className="check-retry">
                      <span>{error}</span>
                      {retryOptions && (
                        <button
                          type="button"
                          onClick={() => submit(retryOptions, true)}
                        >
                          다시 시도
                        </button>
                      )}
                    </div>
                  ) : undefined
                }
                onEdit={() => edit()}
                onEditSentence={edit}
                onClear={() => setHelp('clear')}
                onOptionsChange={(opts) => submit(opts, true)}
              />
            </>
          ) : (
            <>
              <div className="entry-stack">
                {receipt?.retention === 'unavailable' &&
                  receipt.deletionToken &&
                  !busy && <ReceiptPanel receipt={receipt} />}
                <Editor
                  inputRef={editorInput}
                  advanced={advanced}
                  recovering={recovering}
                  field={field}
                  onField={setField}
                  purpose={purpose}
                  onPurpose={setPurpose}
                  retain={retain}
                  onRetain={setRetain}
                  skipCollection={text === example}
                  onReplaceFromClipboard={() => setInputMethod('paste')}
                  text={text}
                  onTextChange={updateText}
                  options={options}
                  onOptionsChange={(opts) => {
                    cancelAnalysis();
                    setOptions(opts);
                  }}
                  onSubmit={(accessCode) => submit(options, false, accessCode)}
                  busy={busy}
                  error={error}
                  onExample={() => {
                    if (text.trim() || report) setHelp('replace');
                    else clear(example);
                  }}
                />
                <FileImport
                  hasDraft={!!text.trim()}
                  disabled={busy}
                  onImport={(value, method) => {
                    updateText(value);
                    setInputMethod(method);
                    setReceipt(null);
                    setReport(null);
                    setPrevious(null);
                  }}
                />
              </div>
              <aside className="guide-side" aria-label="점검 도움말">
                <div className="guide-intro">
                  <span className="guide-emblem">
                    <ScanText size={22} />
                  </span>
                  <h2>어디를 점검하나요?</h2>
                </div>
                <div className="criteria-list">
                  {criteria.map(({ icon: Icon, title, body }) => (
                    <div className="criterion" key={title}>
                      <span>
                        <Icon size={19} />
                      </span>
                      <div>
                        <h3>{title}</h3>
                        <p>{body}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <button className="guide-more" onClick={() => setHelp('guide')}>
                  <BookOpenText size={16} /> 점검 기준 자세히 보기{' '}
                  <ChevronRight size={16} />
                </button>
                <div className="side-privacy">
                  <Info size={17} />
                  <p>
                    결과에서 AI 생성으로 분류된 글자의 비율과 분석 범위를
                    확인하세요. 실제 AI 사용 여부는 작성 과정까지 살펴야 알 수
                    있습니다.
                  </p>
                </div>
              </aside>
            </>
          )}
        </div>
      </main>
      <footer className="site-footer">
        <div className="wrap footer-inner">
          <div>
            <CheckCheck size={19} />
            <strong>WRITE CHECK</strong>
          </div>
          <div className={installStyles.actions}>
            <InstallControl />
            <Link href="/admin/" className="operator-link" prefetch={false}>
              관리자
            </Link>
            <button onClick={() => setHelp('privacy')}>
              <Fingerprint size={15} /> 원문 처리 안내
            </button>
          </div>
        </div>
      </footer>
      {help && (
        <HelpDialog
          mode={help}
          onClose={() => setHelp(null)}
          onConfirm={() => clear(help === 'replace' ? example : '')}
        />
      )}
    </>
  );
}
