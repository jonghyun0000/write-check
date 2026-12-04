import { ScanText } from 'lucide-react';
import type { Report } from '../lib/types';
import styles from './AiEstimateCard.module.css';

const number = new Intl.NumberFormat('ko-KR');
const unavailable = {
  insufficient: {
    title: '분석할 한국어 부족',
    detail:
      '제외 설정을 적용한 뒤 모델이 분석할 만큼 충분한 한국어 구간을 확보하지 못했습니다.',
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

export default function AiEstimateCard({
  estimate,
}: {
  estimate: Report['aiEstimate'];
}) {
  const ready = estimate?.status === 'ready' ? estimate : undefined;
  const pending =
    estimate && estimate.status !== 'ready'
      ? unavailable[estimate.status]
      : unavailable.unmeasured;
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
            {ready.units === 1 && (
              <p className={styles.limit}>
                분석 구간이 하나여서 이 값은 0% 또는 100%로 표시됩니다.
              </p>
            )}
            <p>
              제외 설정을 적용한 {number.format(ready.eligibleChars)}자 중
              모델이 분석하지 않은 글자는{' '}
              {number.format(ready.eligibleChars - ready.analyzedChars)}
              자입니다. 짧거나 한국어가 적은 구간은 빠질 수 있으며, 긴 글은
              일부만 분석할 수 있습니다.
            </p>
          </>
        ) : (
          <p className={styles.calculation}>{pending.detail}</p>
        )}
        <p className={styles.limit}>
          대학생 과제에서의 정확도는 검증되지 않았습니다. 사람 글도 표시될 수
          있고 0%여도 AI가 쓴 구간을 놓쳤을 수 있습니다. 실제 AI 사용 여부나
          기여도, 표절 여부를 판단할 수 없습니다.
        </p>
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
    </section>
  );
}
