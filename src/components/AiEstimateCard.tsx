'use client';

import { useId, useState } from 'react';
import { ChevronDown, ScanText } from 'lucide-react';
import {
  AI_ESTIMATE_VERSION,
  type EstimateRange,
  type Report,
} from '../lib/types';
import { readEstimateRanges } from '../lib/estimate-evidence';
import styles from './AiEstimateCard.module.css';

const number = new Intl.NumberFormat('ko-KR');
const unavailable = {
  insufficient: {
    title: '분석할 한국어 부족',
    detail:
      '본문 문단을 조금 더 넣어 보세요. 한 구간에 공백 제외 45자 이상, 한글 25음절 이상이 필요합니다. 한글 비중이 낮거나 모델이 읽기 어려운 구간은 계산에서 빠집니다.',
  },
  unavailable: {
    title: '추정 결과 없음',
    detail:
      '이번 검사에서 모델이 응답하지 못했습니다. 잠시 후 다시 점검할 수 있습니다.',
  },
  unmeasured: {
    title: '미측정',
    detail: '이 결과에는 AI 생성 특징을 측정한 기록이 없습니다.',
  },
};

function PassageList({
  ranges,
  source,
}: {
  ranges: EstimateRange[];
  source: string;
}) {
  // Screen positions count Unicode code points from one, including whitespace.
  // The stored offsets are the exact UTF-16 slice consumed by the tokenizer.
  let previousEnd = 0;
  let characters = 0;
  return (
    <ol className={styles.passages} aria-label="계산에 반영한 원문 구간">
      {ranges.map((range) => {
        characters += Array.from(source.slice(previousEnd, range.start)).length;
        const start = characters + 1;
        const excerpt = source.slice(range.start, range.end);
        characters += Array.from(excerpt).length;
        previousEnd = range.end;
        return (
          <li key={range.start}>
            <div className={styles.rangeLabel}>
              <strong className={range.ai ? styles.flagged : undefined}>
                {range.ai ? 'AI 특징 표시' : 'AI 특징 미표시'}
              </strong>
              <span>
                원문 {number.format(start)}~{number.format(characters)}번째 글자
                · 공백 제외 {number.format(range.chars)}자
              </span>
            </div>
            <blockquote>{excerpt}</blockquote>
          </li>
        );
      })}
    </ol>
  );
}

export default function AiEstimateCard({
  estimate,
  source,
  printing = false,
}: {
  estimate: Report['aiEstimate'];
  source: string;
  printing?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const ready = estimate?.status === 'ready' ? estimate : undefined;
  const pending =
    estimate && estimate.status !== 'ready'
      ? unavailable[estimate.status]
      : unavailable.unmeasured;
  const ranges = ready && readEstimateRanges(ready.ranges, source, ready);
  const coverage = ready?.coverage;
  const excluded = estimate
    ? Array.from(source.replace(/\s/gu, '')).length - estimate.eligibleChars
    : 0;
  return (
    <section className={styles.card} aria-label="AI 사용률 추정">
      <div>
        <div className={styles.title}>
          <ScanText size={20} aria-hidden="true" />
          <h2>
            AI 사용률 추정 <small className={styles.experimental}>실험</small>
          </h2>
        </div>
        {ready ? (
          <>
            <strong className={styles.percent}>
              {number.format(ready.percent)}
              <small>%</small>
            </strong>
            <p className={styles.metricLabel}>
              분석한 글자 중 AI 생성으로 분류된 비율
            </p>
            {ready.units === 1 && (
              <p className={styles.single}>
                분석 구간이 하나여서 이 값은 0% 또는 100%로 표시됩니다.
              </p>
            )}
          </>
        ) : (
          <strong className={styles.status}>{pending.title}</strong>
        )}
      </div>
      <div className={styles.detail}>
        {ready ? (
          <>
            <p className={styles.calculation}>
              <strong>분석한 {number.format(ready.analyzedChars)}자</strong> 중{' '}
              <strong>{number.format(ready.aiChars)}자</strong>가 AI로 분류된
              구간에 속합니다.
            </p>
            <p>
              공백 제외 · 분석 {number.format(ready.units)}구간 중 AI 분류{' '}
              {number.format(ready.aiUnits)}구간
            </p>
            <p>
              제외 설정을 적용한 {number.format(ready.eligibleChars)}자 중
              모델이 분석하지 않은 글자는{' '}
              {number.format(ready.eligibleChars - ready.analyzedChars)}
              자입니다.
            </p>
            {coverage && coverage.unsampledChars > 0 && (
              <p className={styles.limit}>
                긴 글에서 앞·중간·끝에 걸쳐 일부 구간을 골랐습니다. 표시된
                비율은 실제로 분석한 구간에서 계산했습니다.
              </p>
            )}
          </>
        ) : (
          <>
            <p className={styles.calculation}>
              {estimate?.status === 'insufficient' &&
              estimate.eligibleChars === 0
                ? '인용문·참고문헌 등 제외 범위를 적용한 뒤 분석할 본문이 남지 않았습니다.'
                : pending.detail}
            </p>
            {estimate && excluded >= 0 && (
              <p>
                공백 제외 · 검사에서 제외한 글자 {number.format(excluded)}자 ·
                남은 글자 {number.format(estimate.eligibleChars)}자
              </p>
            )}
          </>
        )}
        <p className={styles.limit}>
          대학생 과제에서의 정확도는 검증되지 않았습니다. 사람 글을 AI 글로
          오인하거나 AI가 쓴 구간을 놓칠 수 있습니다. 실제 AI 사용 여부나
          기여도, 표절 여부를 판단할 수 없습니다.
        </p>
        {ready?.version === AI_ESTIMATE_VERSION && (
          <p className={styles.validation}>
            공개 한국어 학교 논설문 평가에서 AI가 쓴 56편 중 15편만 분석 분량의
            절반 이상이 AI로 표시됐습니다.
          </p>
        )}
        {estimate && (
          <p className={styles.version}>
            모델 버전 {estimate.version} ·{' '}
            <a
              href="https://github.com/jonghyun0000/write-check/blob/main/docs/ai-model/README.ko.md"
              target="_blank"
              rel="noopener noreferrer"
            >
              검증 결과와 한계
            </a>
          </p>
        )}
      </div>
      {ranges && (
        <div className={styles.evidence}>
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls={panelId}
          >
            계산에 반영한 원문 {number.format(ranges.length)}구간 보기
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          <div id={panelId} hidden={!expanded && !printing}>
            {printing && <h3>계산에 반영한 원문 구간</h3>}
            {coverage && excluded >= 0 && (
              <dl
                className={styles.coverage}
                aria-label="분석 범위 (공백 제외)"
              >
                <div>
                  <dt>검사에서 제외한 글자</dt>
                  <dd>{number.format(excluded)}자</dd>
                </div>
                <div>
                  <dt>길이·한국어 기준 미충족</dt>
                  <dd>{number.format(coverage.shortOrNonKoreanChars)}자</dd>
                </div>
                <div>
                  <dt>긴 글에서 표본에 들지 않은 글자</dt>
                  <dd>{number.format(coverage.unsampledChars)}자</dd>
                </div>
                <div>
                  <dt>모델이 분류를 보류한 글자</dt>
                  <dd>{number.format(coverage.abstainedChars)}자</dd>
                </div>
              </dl>
            )}
            <p className={styles.legend}>
              AI 특징을 표시한 구간의 글자 수를 합산했습니다. 원문 위치에는
              공백과 줄바꿈을 포함합니다.
            </p>
            <PassageList ranges={ranges} source={source} />
          </div>
        </div>
      )}
      {ready && !ranges && (
        <p className={styles.history}>
          이 결과에는 구간별 원문 위치가 기록되어 있지 않습니다.
        </p>
      )}
    </section>
  );
}
