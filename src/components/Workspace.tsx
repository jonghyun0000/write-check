'use client';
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
import {
  analyze,
  countCharacters,
  defaultOptions,
  MAX_CHARS,
} from '../lib/analysis';
import type { Options, Report } from '../lib/types';
import Editor from './Editor';
import Review from './Review';
import HelpDialog, { type HelpMode } from './HelpDialog';
import PaperIllustration from './PaperIllustration';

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

export default function Workspace() {
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Options>(defaultOptions);
  const [report, setReport] = useState<Report | null>(null);
  const [previous, setPrevious] = useState<Report | null>(null);
  const [view, setView] = useState<'edit' | 'review'>('edit');
  const [help, setHelp] = useState<HelpMode | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const work = useRef<Worker | null>(null);
  const request = useRef(0);
  const top = useRef<HTMLDivElement>(null);
  useEffect(
    () => () => {
      request.current++;
      work.current?.terminate();
    },
    [],
  );
  function cancelAnalysis() {
    request.current++;
    work.current?.terminate();
    work.current = null;
    setBusy(false);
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
    setReport(null);
    setPrevious(null);
    setError('');
    setOptions(defaultOptions());
    setHelp(null);
    setView('edit');
    focusWorkspace();
  }
  function edit() {
    cancelAnalysis();
    setView('edit');
    setError('');
    focusWorkspace();
  }
  function updateText(value: string) {
    cancelAnalysis();
    setText(value);
    setError('');
    if (options.includeParagraphs.length)
      setOptions((o) => ({ ...o, includeParagraphs: [] }));
    if (!value) {
      setReport(null);
      setPrevious(null);
    }
  }
  function submit(nextOptions = options, adjust = false) {
    if (!text.trim() || countCharacters(text) > MAX_CHARS) {
      setError(
        !text.trim()
          ? '점검할 글을 입력해 주세요.'
          : '한 번에 20,000자까지 점검할 수 있습니다.',
      );
      return;
    }
    cancelAnalysis();
    setError('');
    setBusy(true);
    setOptions(nextOptions);
    const id = request.current;
    const finish = (next: Report) => {
      if (id !== request.current) return;
      work.current?.terminate();
      work.current = null;
      if (
        !adjust &&
        report &&
        (report.text !== next.text ||
          JSON.stringify(report.options) !== JSON.stringify(next.options))
      )
        setPrevious(report);
      setReport(next);
      setOptions(next.options);
      setView('review');
      setBusy(false);
      if (!adjust) focusWorkspace();
    };
    const fallback = () => {
      if (id !== request.current) return;
      try {
        finish(analyze(text, nextOptions));
      } catch {
        cancelAnalysis();
        if (adjust && report) setOptions(report.options);
        setError(
          '점검을 마치지 못했습니다. 입력한 글을 유지했으니 다시 시도해 주세요.',
        );
      }
    };
    try {
      const job = new Worker(
        new URL('../lib/analyze.worker.ts', import.meta.url),
        { type: 'module' },
      );
      work.current = job;
      job.onmessage = (event: MessageEvent<{ result?: Report }>) => {
        if (event.data.result) finish(event.data.result);
        else fallback();
      };
      job.onerror = (e) => {
        e.preventDefault();
        fallback();
      };
      job.postMessage({ text, options: nextOptions });
    } catch {
      fallback();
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
            <button className="nav-selected" onClick={edit}>
              문장 점검
            </button>
            <button onClick={() => setHelp('guide')}>점검 기준</button>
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
                제출 전, <em>내 문장 점검하기</em>
              </h1>
              <p>
                과제를 붙여 넣고 반복 표현, 문장 흐름, 출처를 확인하세요.
                <br className="desktop-break" /> 문장마다 근거를 짚어 드립니다.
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
              <Review
                report={report}
                previous={previous}
                optionsDraft={options}
                onEdit={edit}
                onClear={() => setHelp('clear')}
                onOptionsChange={(opts) => submit(opts, true)}
              />
              {error && <p role="alert">{error}</p>}
            </>
          ) : (
            <>
              <Editor
                text={text}
                onTextChange={updateText}
                options={options}
                onOptionsChange={(opts) => {
                  cancelAnalysis();
                  setOptions(opts);
                }}
                onSubmit={() => submit()}
                busy={busy}
                error={error}
                onExample={() => {
                  if (text.trim() || report) setHelp('replace');
                  else clear(example);
                }}
              />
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
                    점검 결과는 표현을 고칠 때 쓰는 참고 자료입니다. AI 작성률은
                    산출하지 않습니다.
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
          <button onClick={() => setHelp('privacy')}>
            <Fingerprint size={15} /> 원문 처리 안내
          </button>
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
