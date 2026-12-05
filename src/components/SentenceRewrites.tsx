'use client';

import { useMemo, useState } from 'react';
import { Check, PencilLine } from 'lucide-react';
import { basicRewrite, type RewriteActions } from '../lib/rewrites';
import type { Sentence } from '../lib/types';
import styles from './SentenceRewrites.module.css';

type ProposalProps = RewriteActions & {
  sentence: Sentence;
  number: number;
  replacement: string;
};

export function RewriteProposal({
  sentence,
  number,
  replacement,
  appliedRewrites,
  onApplyRewrite,
}: ProposalProps) {
  const applied = appliedRewrites?.get(sentence.id);
  return (
    <div className={styles.proposal}>
      <dl className={styles.compare}>
        <div>
          <dt>원문</dt>
          <dd>{sentence.text}</dd>
        </div>
        <div>
          <dt>개선 문장</dt>
          <dd>{replacement}</dd>
        </div>
      </dl>
      {sentence.findings.some((finding) => finding.kind === 'source') && (
        <p className={styles.source}>
          인용한 자료를 확인해 수치·주장의 출처를 보완하세요.
        </p>
      )}
      {onApplyRewrite && (
        <button
          type="button"
          className={styles.apply}
          disabled={applied !== undefined}
          aria-label={
            applied !== undefined
              ? number + '번 문장 적용됨'
              : number + '번 개선 문장 적용'
          }
          onClick={() => onApplyRewrite(sentence, replacement)}
        >
          {applied === undefined ? (
            <PencilLine size={15} aria-hidden />
          ) : (
            <Check size={15} aria-hidden />
          )}
          {applied === undefined
            ? '이 문장 적용'
            : applied === replacement
              ? '초안에 적용됨'
              : '다른 개선안 적용됨'}
        </button>
      )}
    </div>
  );
}

export default function SentenceRewrites({
  sentences,
  ...actions
}: RewriteActions & { sentences: Sentence[] }) {
  const [limit, setLimit] = useState(3);
  const proposals = useMemo(
    () =>
      sentences.flatMap((sentence, index) => {
        const replacement = basicRewrite(sentence);
        return replacement
          ? [{ sentence, number: index + 1, replacement }]
          : [];
      }),
    [sentences],
  );
  if (!proposals.length) return null;
  return (
    <section className={styles.section} aria-label="기본 점검 개선 문장">
      <header>
        <h2>간결하게 다듬을 문장</h2>
        <span>{proposals.length.toLocaleString('ko-KR')}개</span>
      </header>
      {proposals.slice(0, limit).map((proposal) => (
        <article key={proposal.sentence.id}>
          <h3>{proposal.number}번 문장</h3>
          <RewriteProposal {...proposal} {...actions} />
        </article>
      ))}
      {proposals.length > limit && (
        <button
          type="button"
          className={styles.more}
          onClick={() => setLimit((current) => current + 5)}
        >
          개선 문장 {Math.min(5, proposals.length - limit)}개 더 보기
        </button>
      )}
    </section>
  );
}
