'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CheckCheck, Fingerprint, ShieldCheck } from 'lucide-react';
import { countCharacters, defaultOptions, MAX_CHARS } from '../lib/analysis';
import type { Options, Sentence } from '../lib/types';
import { runCheck } from '../lib/run-check';
import { ReceiptPanel } from './CollectionControls';
import Editor from './Editor';
import AnalysisProgress from './AnalysisProgress';
import RevisionDownload from './RevisionDownload';
import {
  fileMethod,
  readDocumentFile,
  type SourceDocument,
} from '../lib/document-input';
import { revisedBody, draftOffset } from '../lib/review-draft';
import ToolHeader from './ToolHeader';
import Review from './Review';
import HelpDialog, { type HelpMode } from './HelpDialog';
import InstallControl from './InstallControl';
import installStyles from './InstallControl.module.css';
import FileImport from './FileImport';
import AdvancedPanel from './AdvancedPanel';
import { useWorkspaceSession } from './WorkspaceSession';

const example = `대학 도서관의 빈자리 문제를 살펴보기 위해 평일 오후에 열람실을 방문했다. 학생들의 학습 환경을 개선하기 위해 좌석 이용 시간을 기록했다. 학생들의 학습 환경을 개선하기 위해 예약 화면도 함께 살펴보았다.

오후 세 시에는 전체 좌석의 72%가 사용 중이었다. 창가 쪽 좌석에는 가방만 놓인 경우가 있었다. 다음 조사에서는 같은 시간에 여러 층을 관찰해 차이를 비교하려 한다.

참고문헌
현장 관찰 기록, 도서관 좌석 이용 조사 노트.`;
export default function Workspace({
  mode = 'advanced',
}: {
  mode?: 'basic' | 'advanced';
}) {
  const advanced = mode === 'advanced';
  const {
    text,
    setText,
    selectedDocument,
    setSelectedDocument,
    sourceDocument,
    setSourceDocument,
    appliedRewrites,
    setAppliedRewrites,
    reference,
    setReference,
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
  const [previewPending, setPreviewPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    startedAt: number;
    phase: 'file' | 'analysis';
  } | null>(null);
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
    setProgress(null);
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
    setSelectedDocument(null);
    setSourceDocument(null);
    setAppliedRewrites(new Map());
    setReference('');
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
  function edit(sentenceId?: string, passage?: { start: number; end: number }) {
    cancelAnalysis();
    setRetain(false);
    setView('edit');
    setError('');
    const selection =
      passage ?? report?.sentences.find((item) => item.id === sentenceId);
    if (!selection || !report || text !== revisedBody(report, appliedRewrites))
      return focusWorkspace();
    const start = draftOffset(report, appliedRewrites, selection.start);
    const end = draftOffset(report, appliedRewrites, selection.end);
    if (start === null || end === null) return focusWorkspace();
    // A textarea normalizes CRLF from imported documents to a single LF.
    const offset = (end: number) =>
      text.slice(0, end).replace(/\r\n?/g, '\n').length;
    requestAnimationFrame(() => {
      const input = editorInput.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(offset(start), offset(end));
      input.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }
  function updateText(value: string) {
    cancelAnalysis();
    setText(value);
    setAppliedRewrites(new Map());
    setRetain(false);
    if (!value) {
      setInputMethod('paste');
      setReceipt(null);
      setSourceDocument(null);
    }
    setError('');
    if (options.includeParagraphs.length)
      setOptions((o) => ({ ...o, includeParagraphs: [] }));
    if (!value) {
      setReport(null);
      setPrevious(null);
    }
  }
  function adoptFile(document: SourceDocument) {
    updateText(document.text);
    setSourceDocument(document);
    setSelectedDocument(null);
    setReference('');
    setInputMethod(fileMethod(document.file));
    setReceipt(null);
    setReport(null);
    setPrevious(null);
  }

  function applyRewrite(sentence: Sentence, replacement: string) {
    if (!report || busy || appliedRewrites.has(sentence.id)) return;
    const original = report.sentences.find((s) => s.id === sentence.id);
    if (
      !original ||
      original.start !== sentence.start ||
      original.end !== sentence.end ||
      report.text.slice(original.start, original.end) !== sentence.text ||
      revisedBody(report, appliedRewrites) !== text
    ) {
      setError(
        '현재 초안이 검사한 글과 달라졌습니다. 다시 검사한 뒤 제안을 적용해 주세요.',
      );
      return;
    }
    const updated = new Map(appliedRewrites);
    updated.set(sentence.id, replacement);
    const nextText = revisedBody(report, updated);
    if (countCharacters(nextText) > MAX_CHARS) {
      setError(
        '개선 문장을 적용하면 20,000자를 초과합니다. 본문을 조금 줄인 뒤 다시 검사해 주세요.',
      );
      return;
    }
    setAppliedRewrites(updated);
    setText(nextText);
    setRetain(false);
    setError('');
  }

  function undoRewrites() {
    if (!report || revisedBody(report, appliedRewrites) !== text) return;
    setAppliedRewrites(new Map());
    setText(report.text);
    setError('');
  }

  async function submit(
    nextOptions = options,
    adjust = false,
    accessCode = '',
  ) {
    if (!adjust && active.current) return;
    const selected = !adjust ? selectedDocument : null;
    const inputError = (value: string) =>
      !value.trim()
        ? '점검할 글을 입력해 주세요.'
        : countCharacters(value) > MAX_CHARS
          ? '한 번에 20,000자까지 점검할 수 있습니다.'
          : '';
    const warning = selected ? '' : inputError(text);
    if (warning) {
      setError(warning);
      return;
    }
    cancelAnalysis();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    if (adjust) setPendingOptions(nextOptions);
    else
      setProgress({
        startedAt: Date.now(),
        phase: selected ? 'file' : 'analysis',
      });
    try {
      let document: SourceDocument | null = null;
      if (selected) {
        const contents =
          selected.preview ??
          (await readDocumentFile(selected.file, controller.signal));
        if (controller !== active.current) return;
        const warning = inputError(contents.text);
        if (warning)
          throw new Error(
            warning + ' 본문을 미리 보고 필요한 부분을 적용해 주세요.',
          );
        document = { file: selected.file, ...contents };
        nextOptions = { ...nextOptions, includeParagraphs: [] };
        setProgress((current) => current && { ...current, phase: 'analysis' });
      }
      const submitted = document?.text ?? text;
      const method = document ? fileMethod(document.file) : inputMethod;
      const payload = JSON.stringify([
        submitted,
        nextOptions,
        field,
        purpose,
        method,
        retain,
        adjust,
        advanced,
      ]);
      if (attemptId.current?.payload !== payload) {
        // The same consented run keeps control of withdrawal even if its response is lost.
        const archive = retain && !adjust && submitted !== example;
        const deletionToken = archive
          ? btoa(
              String.fromCharCode(
                ...crypto.getRandomValues(new Uint8Array(32)),
              ),
            )
              .replaceAll('+', '-')
              .replaceAll('/', '_')
              .replace(/=+$/, '')
          : undefined;
        attemptId.current = { payload, id: crypto.randomUUID(), deletionToken };
      }
      const { id: requestId, deletionToken } = attemptId.current;
      const collection =
        adjust || submitted === example
          ? { skip: true as const }
          : {
              requestId,
              field,
              purpose,
              inputMethod: method,
              retainContent: retain,
              deletionToken,
            };
      if (deletionToken)
        setReceipt({
          statistics: 'unavailable',
          retention: 'unavailable',
          deletionToken,
        });
      const result = await runCheck(
        submitted,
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
        !document &&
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
      if (document) {
        setText(document.text);
        setSourceDocument(document);
        setSelectedDocument(null);
        setReference('');
        setInputMethod(method);
        setPrevious(null);
      }
      setAppliedRewrites(new Map());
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
        setProgress(null);
        setRecovering(false);
        setPendingOptions(null);
      }
    }
  }
  function cancelFromProgress() {
    cancelAnalysis();
    setError('');
    requestAnimationFrame(() => {
      editorInput.current?.focus({ preventScroll: true });
      top.current?.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
  }

  const reviewing = view === 'review' && !!report;
  return (
    <>
      <a className="skip-link" href="#workspace">
        점검 도구로 건너뛰기
      </a>
      <ToolHeader current={mode}>
        <button className="header-private" onClick={() => setHelp('privacy')}>
          <ShieldCheck size={16} /> 원문 보호
        </button>
      </ToolHeader>
      <main className="wrap stage">
        {!reviewing && !progress && (
          <section className="hero" aria-labelledby="title">
            <div className="hero-copy">
              <p className="hero-context">회원가입 없이 무료</p>
              <h1 id="title">
                과제 <em>AI 사용률</em> 검사
              </h1>
              <p className="hero-description">
                과제를 붙여넣거나 Word·한글·PDF 파일을 올리세요.{' '}
                {advanced
                  ? 'AI 사용률 추정치와 문장별 수정 제안을 확인할 수 있습니다.'
                  : 'AI 사용률 추정치와 문장별 표현·출처를 점검할 수 있습니다.'}
              </p>
            </div>
          </section>
        )}
        <div
          ref={top}
          tabIndex={-1}
          id="workspace"
          className={reviewing ? 'results-anchor' : 'edit-grid'}
        >
          {progress ? (
            <AnalysisProgress
              mode={mode}
              phase={recovering ? 'fallback' : progress.phase}
              startedAt={progress.startedAt}
              onCancel={cancelFromProgress}
            />
          ) : reviewing ? (
            <>
              <ReceiptPanel receipt={receipt} />
              <Review
                report={report}
                onApplyRewrite={applyRewrite}
                appliedRewrites={appliedRewrites}
                revisionTools={
                  <RevisionDownload
                    source={sourceDocument}
                    text={text}
                    appliedCount={appliedRewrites.size}
                    onUndo={undoRewrites}
                  />
                }
                reference={reference}
                onReferenceChange={setReference}
                previous={previous}
                optionsDraft={pendingOptions ?? options}
                supplement={
                  advanced && !busy ? (
                    <AdvancedPanel
                      report={report}
                      onApplyRewrite={applyRewrite}
                      appliedRewrites={appliedRewrites}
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
                onEditPassage={(start, end) => edit(undefined, { start, end })}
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
                  previewPending={previewPending}
                  selectedDocument={selectedDocument}
                  onGuide={() => setHelp('guide')}
                  fileImport={
                    <FileImport
                      hasDraft={!!text.trim()}
                      disabled={busy}
                      selected={selectedDocument}
                      onPreviewPending={setPreviewPending}
                      onSelect={(document) => {
                        if (document?.file !== selectedDocument?.file)
                          setRetain(false);
                        setSelectedDocument(document);
                        setError('');
                      }}
                      onImport={adoptFile}
                    />
                  }
                  advanced={advanced}
                  recovering={recovering}
                  field={field}
                  onField={setField}
                  purpose={purpose}
                  onPurpose={setPurpose}
                  retain={retain}
                  onRetain={setRetain}
                  skipCollection={!selectedDocument && text === example}
                  onReplaceFromClipboard={() => {
                    if (!sourceDocument) setInputMethod('paste');
                  }}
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
                    if (text.trim() || report || selectedDocument)
                      setHelp('replace');
                    else clear(example);
                  }}
                />
                {text.trim() &&
                  (sourceDocument || report) &&
                  !selectedDocument && (
                    <RevisionDownload source={sourceDocument} text={text} />
                  )}
              </div>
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
