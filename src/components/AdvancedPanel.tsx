'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, MessageSquareText } from 'lucide-react';
import { analyze, countCharacters, MAX_CHARS } from '../lib/analysis';
import { advancedScope } from '../server/advanced-scope';
import type { Options, Report } from '../lib/types';
import type { AdvancedOutcome } from '../lib/run-check';
import { validRewrite, type RewriteActions } from '../lib/rewrites';
import { RewriteProposal } from './SentenceRewrites';
import styles from './AdvancedPanel.module.css';

export function TransferPreview({
  text,
  options,
}: {
  text: string;
  options: Options;
}) {
  const [open, setOpen] = useState(false);
  const preview = useMemo(() => {
    if (!open || !text.trim() || countCharacters(text) > MAX_CHARS) return [];
    const report = analyze(text, options);
    const numbers = new Map(report.sentences.map((s, i) => [s.id, i + 1]));
    return advancedScope(report).map((s) => ({
      ...s,
      number: numbers.get(s.id),
    }));
  }, [open, text, options]);
  return (
    <details
      className={styles.scope}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        OpenAI로 보낼 문장 미리보기 <ChevronDown size={16} aria-hidden />
      </summary>
      {preview.length ? (
        <ol>
          {preview.map((s) => (
            <li key={s.id}>
              <strong>{s.number}번 문장</strong>
              {s.parts.map((part, i) => (
                <blockquote key={i}>{part}</blockquote>
              ))}
            </li>
          ))}
        </ol>
      ) : (
        <p>현재 전송할 수 있는 문장이 없습니다.</p>
      )}
    </details>
  );
}

export default function AdvancedPanel({
  report,
  outcome,
  onEdit,
  onEditSentence,
  onApplyRewrite,
  appliedRewrites,
}: RewriteActions & {
  report: Report;
  outcome?: AdvancedOutcome;
  onEdit: () => void;
  onEditSentence: (id: string) => void;
}) {
  if (!outcome || 'fallback' in outcome) {
    return (
      <section className={styles.panel} aria-label="점검 방식">
        {outcome ? (
          <div role="status">
            <h2>기본 점검으로 전환했습니다.</h2>
            <p>{outcome.fallback}</p>
          </div>
        ) : (
          <p>현재 조건으로 계산한 기본 점검 결과입니다.</p>
        )}
        <button className={styles.secondary} type="button" onClick={onEdit}>
          같은 글로 GPT 분석 준비하기
        </button>
      </section>
    );
  }
  const { explanation } = outcome;
  const lookup = new Map(
    report.sentences.map((sentence, index) => [
      sentence.id,
      { sentence, number: index + 1 },
    ]),
  );
  const scope = new Map(
    advancedScope(report).map((excerpt) => [excerpt.id, excerpt.parts]),
  );
  return (
    <section className={styles.panel} aria-label="GPT 심화 설명 결과">
      <header className={styles.header}>
        <span className={styles.icon}>
          <MessageSquareText size={21} aria-hidden />
        </span>
        <div>
          <h2>GPT 심화 설명</h2>
          <p>
            검사 대상 {explanation.eligible}문장 중{' '}
            {explanation.reviewedIds.length}문장 검토 · {explanation.model}
          </p>
        </div>
      </header>
      <div className={styles.result}>
        {explanation.notes.length ? (
          explanation.notes.map((note) => {
            const item = lookup.get(note.sentenceId);
            if (!item) return null;
            const { sentence, number } = item;
            const parts = scope.get(note.sentenceId);
            const rewrite =
              parts?.length === 1 && parts[0] === sentence.text
                ? validRewrite(sentence, note.rewrite)
                : undefined;
            return (
              <article key={note.sentenceId}>
                <h3>{number}번 문장</h3>
                <blockquote>{note.evidence}</blockquote>
                <p>{note.reason}</p>
                <p className={styles.suggestion}>{note.suggestion}</p>
                {rewrite && (
                  <RewriteProposal
                    sentence={sentence}
                    number={number}
                    replacement={rewrite}
                    appliedRewrites={appliedRewrites}
                    onApplyRewrite={onApplyRewrite}
                  />
                )}
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => onEditSentence(note.sentenceId)}
                >
                  {number}번 문장 수정하기
                </button>
              </article>
            );
          })
        ) : (
          <p>이번 요청에서 원문 근거와 함께 제시된 추가 설명이 없습니다.</p>
        )}
      </div>
    </section>
  );
}
