'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileText,
  ListFilter,
  PencilLine,
  Printer,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
} from 'lucide-react';
import type { Report, Options } from '../lib/types';
import AiEstimateCard from './AiEstimateCard';
import SentenceRewrites from './SentenceRewrites';
import type { RewriteActions } from '../lib/rewrites';
import ReferenceComparison from './ReferenceComparison';
import styles from './Review.module.css';

type Sentence = Report['sentences'][number];
type Status = Sentence['status'];
type Filter = Status | 'all';
type Props = RewriteActions & {
  revisionTools?: React.ReactNode;
  report: Report;
  reference: string;
  onReferenceChange: (value: string) => void;
  previous: Report | null;
  optionsDraft?: Options;
  supplement?: React.ReactNode;
  requestStatus?: React.ReactNode;
  onEdit: () => void;
  onEditSentence: (id: string) => void;
  onEditPassage: (start: number, end: number) => void;
  onClear: () => void;
  onOptionsChange: (options: Options) => void;
};

const labels: Record<Status, string> = {
  review: '검토할 문장',
  clear: '관찰 신호 없음',
  excluded: '검사 제외',
};
const PAGE_SIZE = 60;
const filters: Filter[] = ['all', 'review', 'clear', 'excluded'];
const genreOptions: Options['genre'][] = [
  '일반 과제',
  '보고서',
  '논문',
  '자기소개서',
  '감상문',
];
const exclusions = {
  quotes: '인용문',
  references: '참고문헌',
  cover: '표지',
  toc: '목차',
} as const;
const exclusionKeys = Object.keys(exclusions) as (keyof typeof exclusions)[];
const number = (value: number) => value.toLocaleString('ko-KR');

function coverage(report: Report) {
  return report.counts.total
    ? Math.round((report.counts.eligible * 100) / report.counts.total)
    : 0;
}

function describeOptions(options: Options) {
  const excluded = exclusionKeys
    .filter((key) => options.exclude[key])
    .map((key) => exclusions[key]);
  const restored = [...options.includeParagraphs]
    .sort((a, b) => a - b)
    .map((p) => p + 1);
  return [
    options.genre,
    excluded.length ? excluded.join('·') + ' 제외' : '자동 제외 끔',
    restored.length ? restored.join('·') + '문단 직접 포함' : '',
  ]
    .filter(Boolean)
    .join(' / ');
}

function changeText(before: number, after: number) {
  const difference = after - before;
  if (!difference) return '변화 없음';
  return (
    number(Math.abs(difference)) + (difference > 0 ? '문장 증가' : '문장 감소')
  );
}

function groupByParagraph(sentences: Sentence[]) {
  const groups: { index: number; sentences: Sentence[] }[] = [];
  for (const sentence of sentences) {
    const last = groups[groups.length - 1];
    if (last?.index === sentence.paragraph) {
      last.sentences.push(sentence);
    } else {
      groups.push({ index: sentence.paragraph, sentences: [sentence] });
    }
  }
  return groups;
}

function markExclusions(sentence: Sentence, source: string) {
  const ranges = sentence.excludedRanges ?? [];
  if (!ranges.length || sentence.status === 'excluded')
    return source.slice(sentence.start, sentence.end);
  const pieces: React.ReactNode[] = [];
  let offset = sentence.start;
  for (const range of ranges) {
    const start = Math.max(offset, range.start);
    const end = Math.min(sentence.end, range.end);
    if (end <= start) continue;
    if (offset < start) pieces.push(source.slice(offset, start));
    pieces.push(
      <span className={styles.masked} title={range.reason} key={start}>
        {source.slice(start, end)}
      </span>,
    );
    offset = end;
  }
  if (offset < sentence.end) pieces.push(source.slice(offset, sentence.end));
  return pieces;
}

export default function Review({
  report,
  revisionTools,
  onApplyRewrite,
  appliedRewrites,
  reference,
  onReferenceChange,
  previous,
  optionsDraft,
  supplement,
  requestStatus,
  onEdit,
  onEditSentence,
  onEditPassage,
  onClear,
  onOptionsChange,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState('');
  const [printing, setPrinting] = useState(false);
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // The browser captures the print layout before queued React updates finish.
    const beforePrint = () => flushSync(() => setPrinting(true));
    const afterPrint = () => setPrinting(false);
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    return () => {
      window.removeEventListener('beforeprint', beforePrint);
      window.removeEventListener('afterprint', afterPrint);
    };
  }, []);
  const instance = useId();
  const counts = report.counts;
  const options = optionsDraft ?? report.options;
  const visible = useMemo(
    () =>
      filter === 'all'
        ? report.sentences
        : report.sentences.filter((s) => s.status === filter),
    [filter, report],
  );
  const selected =
    visible.find((s) => s.id === selectedId) ??
    visible.slice(0, PAGE_SIZE).find((s) => s.status === 'review') ??
    visible[0];
  const selectedPosition = selected ? visible.indexOf(selected) : -1;
  const pageIndex = Math.max(0, Math.floor(selectedPosition / PAGE_SIZE));
  const totalPages = Math.ceil(visible.length / PAGE_SIZE);
  const groups = useMemo(
    () =>
      groupByParagraph(
        printing
          ? report.sentences
          : visible.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE),
      ),
    [printing, report, visible, pageIndex],
  );
  const restorableParagraphs = useMemo(
    () =>
      new Set(
        report.sentences
          .filter((s) => s.status === 'excluded' || s.excludedRanges?.length)
          .map((s) => s.paragraph),
      ),
    [report],
  );
  const sid = (s: Sentence) => instance + '-sentence-' + s.id;
  const detailId = instance + '-detail';
  const sentenceNumbers = useMemo(
    () => new Map(report.sentences.map((s, i) => [s.id, i + 1])),
    [report],
  );
  const currentConditions = describeOptions(report.options);
  const previousConditions = previous && describeOptions(previous.options);

  function showDetails() {
    detailRef.current?.focus({ preventScroll: true });
    detailRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function selectSentence(sentence: Sentence) {
    setSelectedId(sentence.id);
    if (window.matchMedia('(max-width: 760px)').matches) {
      showDetails();
    }
  }

  function toggleParagraph(index: number) {
    const included = options.includeParagraphs;
    const updated = included.includes(index)
      ? included.filter((p) => p !== index)
      : [...included, index].sort((a, b) => a - b);
    onOptionsChange({ ...options, includeParagraphs: updated });
    setFilter('all');
  }

  function changeFilter(next: Filter) {
    setFilter(next);
    setSelectedId('');
  }

  return (
    <section className={styles.review} aria-label="문서 검사 결과">
      <header className={styles.top}>
        <div>
          <div className={styles.kicker}>
            <ScanLine size={16} aria-hidden="true" /> 문서 검사
          </div>
          <h1>검사 결과</h1>
          <p>
            AI 사용률 추정치를 확인하고, 원하는 개선 문장을 골라 과제 수정본에 반영하세요.
          </p>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => window.print()}
          >
            <Printer size={17} />
            인쇄 · PDF 저장
          </button>
          <button type="button" className={styles.primary} onClick={onEdit}>
            <PencilLine size={17} />글 수정하기
          </button>
        </div>
      </header>

      <AiEstimateCard
        estimate={report.aiEstimate}
        source={report.text}
        printing={printing}
      />
      <ReferenceComparison
        draft={report.text}
        reference={reference}
        onReferenceChange={onReferenceChange}
        onEditPassage={onEditPassage}
      />
      {supplement}
      <SentenceRewrites
        sentences={report.sentences}
        appliedRewrites={appliedRewrites}
        onApplyRewrite={onApplyRewrite}
      />

      {revisionTools}

      <section className={styles.summary} aria-label="검사 요약">
        <div className={styles.summaryTitle}>
          <strong>
            <FileText size={18} />
            문서 요약
          </strong>
          <span>
            {report.options.genre}
            <i />
            {number(report.chars)}자<i />
            엔진 {report.version}
          </span>
        </div>
        <div className={styles.metrics}>
          <div>
            <span>분석한 문장</span>
            <strong>
              {number(counts.eligible)}
              <small> / {number(counts.total)}</small>
            </strong>
            <em>전체 문장 중 점검 대상 {coverage(report)}%</em>
          </div>
          <div>
            <span>
              <i className={styles.reviewDot} />
              검토할 문장
            </span>
            <strong>
              {number(counts.review)}
              <small> 문장</small>
            </strong>
          </div>
          <div>
            <span>
              <i className={styles.clearDot} />
              관찰 신호 없음
            </span>
            <strong>
              {number(counts.clear)}
              <small> 문장</small>
            </strong>
          </div>
          <div>
            <span>
              <i className={styles.excludedDot} />
              검사 제외
            </span>
            <strong>
              {number(counts.excluded)}
              <small> 문장</small>
            </strong>
          </div>
        </div>
      </section>
      <div className={styles.limit}>
        <CircleHelp size={17} aria-hidden="true" />
        <span>
          ‘검토할 문장’을 선택하면 반복 표현과 출처 표시 등 다시 읽어 볼 대목을
          확인할 수 있습니다.
        </span>
      </div>

      {requestStatus && <div className="check-status">{requestStatus}</div>}
      <details className={styles.settings}>
        <summary>
          <SlidersHorizontal size={16} />
          검사 조건
          <ChevronDown size={15} className={styles.down} />
        </summary>
        <p className="check-condition-note">
          검사 조건을 바꾸거나 문단을 다시 포함하면 원문과 설정을 Vercel 서버로
          보내 다시 점검합니다.
        </p>
        <div className={styles.settingFields}>
          <label>
            문서 유형
            <select
              value={options.genre}
              onChange={(e) =>
                onOptionsChange({
                  ...options,
                  genre: e.target.value as Options['genre'],
                })
              }
            >
              {genreOptions.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>자동으로 제외할 내용</legend>
            {exclusionKeys.map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={options.exclude[key]}
                  onChange={(e) =>
                    onOptionsChange({
                      ...options,
                      exclude: { ...options.exclude, [key]: e.target.checked },
                    })
                  }
                />
                {exclusions[key]}
              </label>
            ))}
          </fieldset>
        </div>
      </details>
      <p className={styles.printOnly}>검사 조건 · {currentConditions}</p>

      {!counts.eligible && (
        <div className={styles.emptyNotice} role="status">
          <strong>분석할 본문이 없습니다.</strong>
          <p>
            제외된 부분의 이유를 확인하고 검사에 포함할 문단을 선택하거나 본문을
            추가해 주세요.
          </p>
        </div>
      )}

      <div className={styles.workspace}>
        <section className={styles.paper} aria-label="원문과 문장 표시">
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              <BookOpen size={20} />
              <h2>원문 살펴보기</h2>
            </div>
            <span>{number(counts.total)}문장</span>
          </div>
          <div
            className={styles.filterRow}
            role="group"
            aria-label="문장 상태 필터"
          >
            {filters.map((f) => (
              <button
                type="button"
                key={f}
                aria-pressed={filter === f}
                onClick={() => changeFilter(f)}
              >
                {f === 'all' ? '전체' : labels[f]}{' '}
                <span>{number(f === 'all' ? counts.total : counts[f])}</span>
              </button>
            ))}
          </div>
          {totalPages > 1 && (
            <div className={styles.pagination}>
              <span aria-live="polite">
                {number(pageIndex * PAGE_SIZE + 1)}–
                {number(Math.min((pageIndex + 1) * PAGE_SIZE, visible.length))}{' '}
                / {number(visible.length)}문장
              </span>
              <div>
                <button
                  type="button"
                  aria-label="이전 묶음"
                  disabled={pageIndex === 0}
                  onClick={() =>
                    setSelectedId(visible[(pageIndex - 1) * PAGE_SIZE].id)
                  }
                >
                  <ChevronLeft size={17} />
                </button>
                <label>
                  <select
                    aria-label="문장 묶음 선택"
                    value={pageIndex}
                    onChange={(e) =>
                      setSelectedId(
                        visible[Number(e.target.value) * PAGE_SIZE].id,
                      )
                    }
                  >
                    {Array.from({ length: totalPages }, (_, n) => (
                      <option key={n} value={n}>
                        {n + 1} / {totalPages}쪽
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  aria-label="다음 묶음"
                  disabled={pageIndex + 1 >= totalPages}
                  onClick={() =>
                    setSelectedId(visible[(pageIndex + 1) * PAGE_SIZE].id)
                  }
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>
          )}
          {selected && (
            <button
              type="button"
              className={styles.mobileDetailJump}
              onClick={showDetails}
            >
              선택한 문장 근거 보기 <ChevronDown size={15} />
            </button>
          )}
          <div className={styles.paperBody}>
            {!visible.length && (
              <p className={styles.emptyFilter}>
                <ListFilter size={19} />이 조건에 해당하는 문장이 없습니다.
              </p>
            )}
            {!report.sentences.length && (
              <div className={styles.paragraphText}>{report.text}</div>
            )}
            {groups.map((group) => {
              const restore = options.includeParagraphs.includes(group.index);
              const canRestore =
                restore || restorableParagraphs.has(group.index);
              return (
                <div key={group.index} className={styles.paragraph}>
                  <div className={styles.paragraphHead}>
                    <span>{number(group.index + 1)}문단</span>
                    {canRestore && (
                      <button
                        type="button"
                        aria-pressed={restore}
                        onClick={() => toggleParagraph(group.index)}
                      >
                        {restore ? (
                          <RotateCcw size={13} />
                        ) : (
                          <Check size={13} />
                        )}
                        {restore
                          ? '자동 제외 다시 적용'
                          : '이 문단 검사에 포함'}
                      </button>
                    )}
                  </div>
                  <div className={styles.paragraphText}>
                    {group.sentences.map((sentence) => {
                      const sentenceNumber = sentenceNumbers.get(sentence.id)!;
                      const nextStart =
                        report.sentences[sentenceNumber]?.start ??
                        report.text.length;
                      return (
                        <Fragment key={sentence.id}>
                          {sentenceNumber === 1 &&
                            report.text.slice(0, sentence.start)}
                          <span
                            role="button"
                            tabIndex={0}
                            id={sid(sentence)}
                            className={styles.line}
                            data-status={sentence.status}
                            aria-label={
                              sentenceNumber +
                              '번 문장, ' +
                              labels[sentence.status] +
                              ', ' +
                              sentence.text
                            }
                            aria-pressed={selected?.id === sentence.id}
                            aria-controls={detailId}
                            onClick={() => selectSentence(sentence)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                selectSentence(sentence);
                              }
                            }}
                          >
                            {markExclusions(sentence, report.text)}
                          </span>
                          {report.text.slice(sentence.end, nextStart)}
                        </Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          className={styles.detailsPanel}
          id={detailId}
          ref={detailRef}
          tabIndex={-1}
          aria-label="선택한 문장의 상세 근거"
        >
          <div className={styles.panelHead}>
            <div className={styles.panelTitle}>
              <ScanLine size={20} />
              <h2>문장별 근거</h2>
            </div>
          </div>
          {selected ? (
            <div className={styles.detailBody}>
              <div className={styles.selectInfo}>
                <span className={styles.status} data-status={selected.status}>
                  {labels[selected.status]}
                </span>
                <span>
                  {selected.paragraph + 1}문단 ·{' '}
                  {sentenceNumbers.get(selected.id)}번 문장
                </span>
              </div>
              <blockquote>{selected.text}</blockquote>
              {selected.status === 'excluded' ? (
                <div className={styles.observation}>
                  <h3>제외 사유</h3>
                  <p>
                    {selected.excludedReason ??
                      '현재 검사 조건에 따라 제외된 문장입니다.'}
                  </p>
                </div>
              ) : selected.findings.length > 0 ? (
                selected.findings.map((finding, i) => (
                  <article
                    className={styles.observation}
                    key={finding.kind + i}
                  >
                    <h3>{finding.title}</h3>
                    <p>{finding.reason}</p>
                    {finding.evidence && (
                      <p className={styles.evidence}>
                        관찰 근거 · {finding.evidence}
                      </p>
                    )}
                    {finding.suggestion && (
                      <div className={styles.suggestion}>
                        <ArrowUpRight size={16} />
                        <span>{finding.suggestion}</span>
                      </div>
                    )}
                  </article>
                ))
              ) : (
                <div className={styles.observation}>
                  <h3>관찰 신호 없음</h3>
                  <p>
                    {selected.text.trim().length < 25
                      ? '짧은 문장은 비교할 표현이 적습니다. 앞뒤 문장과 함께 읽어 보세요.'
                      : '이 문장에서 현재 규칙이 표시할 특징을 찾지 못했습니다. 주장이 담긴 문장은 인용한 자료와 대조해 보세요.'}
                  </p>
                </div>
              )}
              {!!selected.excludedRanges?.length &&
                selected.status !== 'excluded' && (
                  <div className={styles.observation}>
                    <h3>일부 구간 제외</h3>
                    <ul>
                      {selected.excludedRanges.map((range, i) => (
                        <li key={i}>
                          {range.reason}
                          <span className={styles.excerpt}>
                            “{report.text.slice(range.start, range.end)}”
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              <button
                type="button"
                className={styles.secondary}
                onClick={() => onEditSentence(selected.id)}
              >
                <PencilLine size={15} aria-hidden /> 이 문장 수정하기
              </button>
              <div className={styles.selectionNav}>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById(sid(selected))?.focus()
                  }
                >
                  <ArrowLeft size={15} />
                  원문으로
                </button>
                <div>
                  <button
                    type="button"
                    aria-label="이전 문장"
                    disabled={selectedPosition <= 0}
                    onClick={() =>
                      setSelectedId(visible[selectedPosition - 1].id)
                    }
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="다음 문장"
                    disabled={selectedPosition >= visible.length - 1}
                    onClick={() =>
                      setSelectedId(visible[selectedPosition + 1].id)
                    }
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className={styles.noSelection}>
              원문에서 문장을 선택하면 이곳에 근거가 표시됩니다.
            </p>
          )}
        </section>
      </div>

      {previous && (
        <section className={styles.comparison}>
          <div className={styles.sectionTitle}>
            <h2>수정 전후 비교</h2>
            <span>직전 검사와 비교</span>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">항목</th>
                <th scope="col">수정 전</th>
                <th scope="col">이번 검사</th>
                <th scope="col">변화</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['분석한 문장', 'eligible'],
                  ['검토할 문장', 'review'],
                  ['관찰 신호 없음', 'clear'],
                  ['검사 제외', 'excluded'],
                ] as const
              ).map(([label, key]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{number(previous.counts[key])}</td>
                  <td>{number(counts[key])}</td>
                  <td>{changeText(previous.counts[key], counts[key])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            수정 전 · {previousConditions} · 엔진 {previous.version}
            <br />
            이번 검사 · {currentConditions} · 엔진 {report.version}
          </p>
          {(previousConditions !== currentConditions ||
            previous.version !== report.version) && (
            <p className={styles.changeNote}>
              검사 조건이나 엔진이 달라 결과 차이에 영향을 줄 수 있습니다.
            </p>
          )}
        </section>
      )}

      {printing && (
        <section className={styles.printDetails}>
          <h2>문장별 관찰 근거</h2>
          {report.sentences.map((s, i) => (
            <article key={s.id}>
              <h3>
                {i + 1}번 문장 · {s.paragraph + 1}문단 · {labels[s.status]}
              </h3>
              <p>{s.text}</p>
              {s.findings.map((f, n) => (
                <p key={n}>
                  <strong>{f.title}</strong> · {f.reason}{' '}
                  {f.evidence && '관찰 근거 · ' + f.evidence + '. '}{' '}
                  {f.suggestion}
                </p>
              ))}
              {s.excludedReason && <p>{s.excludedReason}</p>}
              {s.status !== 'excluded' &&
                s.excludedRanges?.map((r, n) => (
                  <p key={n}>
                    {r.reason} · “{report.text.slice(r.start, r.end)}”
                  </p>
                ))}
            </article>
          ))}
        </section>
      )}
      <footer className={styles.bottom}>
        <p>이 탭을 닫거나 새로고침하면 입력한 글과 결과가 사라집니다.</p>
        <button type="button" className={styles.secondary} onClick={onClear}>
          <RotateCcw size={16} />새 검사 시작
        </button>
      </footer>
    </section>
  );
}
