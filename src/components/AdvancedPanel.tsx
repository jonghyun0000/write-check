'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  BookOpenCheck,
  ChevronDown,
  LockKeyhole,
  MessageSquareText,
} from 'lucide-react';
import type { Report } from '../lib/types';
import { advancedScope, ADVANCED_LIMITS } from '../server/advanced-scope';
import type {
  Field,
  Purpose,
  InputMethod,
  CollectionReceipt,
} from '../lib/collection-ui';
import { ArchiveChoice, ReceiptPanel } from './CollectionControls';
import styles from './AdvancedPanel.module.css';

type Availability = { available: boolean; accessRequired: boolean };
type Note = {
  sentenceId: string;
  evidence: string;
  reason: string;
  suggestion: string;
};
type Explanation = {
  notes: Note[];
  reviewedIds: string[];
  eligible: number;
  model: string;
  collection?: CollectionReceipt;
};
export type AdvancedResultMemory = WeakMap<Report, Explanation>;
type PanelProps = {
  report: Report;
  memory?: AdvancedResultMemory;
  field?: Field;
  purpose?: Purpose;
  inputMethod?: InputMethod;
  skipCollection?: boolean;
};

function validResult(
  value: unknown,
  scope: ReturnType<typeof advancedScope>,
): value is Explanation {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<Explanation>;
  const allowed = new Map(scope.map((s) => [s.id, s.parts]));
  return (
    typeof result.model === 'string' &&
    typeof result.eligible === 'number' &&
    Number.isInteger(result.eligible) &&
    result.eligible >= 0 &&
    Array.isArray(result.reviewedIds) &&
    result.reviewedIds.every((id) => allowed.has(id)) &&
    Array.isArray(result.notes) &&
    result.notes.every(
      (note) =>
        note &&
        typeof note.sentenceId === 'string' &&
        result.reviewedIds?.includes(note.sentenceId) &&
        typeof note.evidence === 'string' &&
        note.evidence.trim().length > 0 &&
        allowed
          .get(note.sentenceId)
          ?.some((part) => part.includes(note.evidence)) &&
        typeof note.reason === 'string' &&
        typeof note.suggestion === 'string',
    )
  );
}

function AdvancedSession({
  report,
  memory,
  field = '미선택',
  purpose = '미선택',
  inputMethod = 'paste',
  skipCollection = false,
}: PanelProps) {
  const id = useId();
  const scope = useMemo(() => advancedScope(report), [report]);
  const sentenceNumbers = useMemo(
    () => new Map(report.sentences.map((item, i) => [item.id, i + 1])),
    [report],
  );
  const [config, setConfig] = useState<Availability | null>(null);
  const [configError, setConfigError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [consent, setConsent] = useState(false);
  const [retain, setRetain] = useState(false);
  const requestId = useRef<{ retain: boolean; id: string } | null>(null);
  const [accessCode, setAccessCode] = useState('');
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Explanation | null>(
    () => memory?.get(report) ?? null,
  );
  const [error, setError] = useState('');
  const accessField = useRef<HTMLInputElement>(null);
  const resultPanel = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    if (result) resultPanel.current?.focus({ preventScroll: true });
  }, [result]);

  useEffect(() => {
    if (memory?.has(report)) {
      setConfig({ available: true, accessRequired: false });
      return;
    }
    const controller = new AbortController();
    async function checkConfig() {
      setConfigError(false);
      try {
        const response = await fetch('/api/advanced/', {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (
          typeof data?.available !== 'boolean' ||
          typeof data?.accessRequired !== 'boolean'
        )
          throw new Error();
        if (!controller.signal.aborted) setConfig(data);
      } catch {
        if (!controller.signal.aborted) setConfigError(true);
      }
    }
    void checkConfig();
    return () => controller.abort();
  }, [attempt, memory, report]);
  useEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [],
  );

  async function requestNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !config?.available ||
      !consent ||
      !scope.length ||
      active.current ||
      result ||
      (config.accessRequired && !accessCode.trim())
    )
      return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError('');
    if (requestId.current?.retain !== retain)
      requestId.current = { retain, id: crypto.randomUUID() };
    try {
      const response = await fetch('/api/advanced/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: report.text,
          options: report.options,
          consent: true,
          collection: skipCollection
            ? { skip: true }
            : {
                requestId: requestId.current.id,
                field,
                purpose,
                inputMethod,
                retainContent: retain,
              },
          accessCode: config.accessRequired ? accessCode : '',
        }),
        signal: controller.signal,
        cache: 'no-store',
      });
      const data = await response.json().catch(() => null);
      if (controller !== active.current) return;
      if (!response.ok) {
        const message = typeof data?.error === 'string' ? data.error : '';
        if (response.status === 401 || response.status === 403) {
          setAccessCode('');
          requestAnimationFrame(() => accessField.current?.focus());
          throw new Error(
            message || '접근 코드를 확인하고 다시 입력해 주세요.',
          );
        }
        if (response.status === 429)
          throw new Error(
            message ||
              '심화 설명 요청 한도에 도달했습니다. 기본 점검 결과는 계속 볼 수 있습니다.',
          );
        throw new Error(
          message ||
            '심화 설명을 받을 수 없습니다. 잠시 후 다시 시도해 주세요.',
        );
      }
      if (!validResult(data, scope))
        throw new Error(
          '원문과 대조할 수 있는 응답을 받지 못했습니다. 기본 점검 근거를 확인해 주세요.',
        );
      setAccessCode('');
      memory?.set(report, data);
      setResult(data);
    } catch (cause) {
      if (controller === active.current && !controller.signal.aborted)
        setError(
          cause instanceof TypeError
            ? '서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.'
            : cause instanceof Error
              ? cause.message
              : '심화 설명을 받지 못했습니다.',
        );
    } finally {
      if (controller === active.current) {
        active.current = null;
        setPending(false);
      }
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={id + '-heading'}>
      <header className={styles.header}>
        <span className={styles.icon}>
          <MessageSquareText size={21} aria-hidden="true" />
        </span>
        <div>
          <h2 id={id + '-heading'}>GPT 심화 설명</h2>
          <p>선택된 문장의 표현을 근거와 함께 한 번 더 살펴봅니다.</p>
        </div>
      </header>
      {!scope.length ? (
        <p className={styles.notice} role="status">
          보낼 수 있는 본문이 없어 심화 설명을 보류했습니다. 검사 조건에서
          제외한 문단을 다시 포함할 수 있습니다.
        </p>
      ) : (
        <>
          <details className={styles.scope}>
            <summary>
              <span>
                OpenAI로 보낼 문장 미리보기 <strong>{scope.length}개</strong>
              </span>
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <p>
              문서 유형은 ‘{report.options.genre}’입니다. 검사 대상{' '}
              {report.counts.eligible}문장 중 앞에서부터 최대{' '}
              {ADVANCED_LIMITS.sentences}문장을 선택합니다. 한 문장은{' '}
              {ADVANCED_LIMITS.perSentence}자, 전체는{' '}
              {ADVANCED_LIMITS.totalCharacters.toLocaleString('ko-KR')}자까지
              보냅니다. 일부를 제외한 문장은 보낼 구간만 순서대로 표시합니다.
            </p>
            <ol>
              {scope.map((sentence) => (
                <li key={sentence.id}>
                  <strong>{sentenceNumbers.get(sentence.id)}번 문장</strong>
                  {sentence.parts.map((part, i) => (
                    <blockquote key={i}>{part}</blockquote>
                  ))}
                </li>
              ))}
            </ol>
          </details>
          {configError ? (
            <div className={styles.notice} role="status">
              <p>심화 설명의 운영 상태를 확인하지 못했습니다.</p>
              <button
                className={styles.secondary}
                type="button"
                onClick={() => setAttempt((v) => v + 1)}
              >
                상태 다시 확인
              </button>
            </div>
          ) : !config ? (
            <p className={styles.notice} role="status">
              심화 설명 운영 상태를 확인하는 중입니다.
            </p>
          ) : !config.available ? (
            <p className={styles.notice} role="status">
              현재 GPT 심화 설명을 이용할 수 없습니다. 위의 기본 점검 결과와
              문장별 근거는 계속 볼 수 있습니다.
            </p>
          ) : result ? (
            <div
              ref={resultPanel}
              tabIndex={-1}
              className={styles.result}
              role="region"
              aria-label="GPT 심화 설명 결과"
            >
              <h3>
                <BookOpenCheck size={18} aria-hidden="true" />
                심화 설명 결과
              </h3>
              <p className={styles.coverage}>
                검사 대상 {result.eligible}문장 중{' '}
                {new Set(result.reviewedIds).size}문장 검토 · {result.model}
              </p>
              <ReceiptPanel receipt={result.collection} />
              {result.notes.length ? (
                result.notes.map((note, i) => (
                  <article key={note.sentenceId + '-' + i}>
                    <h4>{sentenceNumbers.get(note.sentenceId)}번 문장</h4>
                    <blockquote>{note.evidence}</blockquote>
                    <p>{note.reason}</p>
                    <p className={styles.suggestion}>{note.suggestion}</p>
                  </article>
                ))
              ) : (
                <p>
                  이번 요청에서 원문 근거와 함께 제시된 추가 설명이 없습니다.
                </p>
              )}
            </div>
          ) : (
            <form className={styles.form} onSubmit={requestNote}>
              <div className={styles.transfer} id={id + '-transfer'}>
                <h3>
                  <LockKeyhole size={16} aria-hidden="true" />
                  외부 전송과 보관
                </h3>
                <p>
                  요청하면 전체 원문과 검사 설정을 WRITE CHECK의 Vercel 서버로
                  보냅니다. 서버는 위 미리보기의 문장 구간, 문장 ID와 문서
                  유형을 미국 OpenAI에 전송해 설명을 받습니다.
                </p>
                <p>
                  원문과 설명의 30일 보관은 아래에서 별도로 선택할 수 있습니다.
                  OpenAI는 악용 모니터링을 위해 요청과 응답을 기본 최대 30일
                  보관할 수 있으며 법령이나 안전상 예외가 있습니다.{' '}
                  <a
                    href="https://developers.openai.com/api/docs/guides/your-data"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    OpenAI 데이터 처리 안내
                    <span className={styles.sr}> (새 창)</span>
                  </a>
                </p>
              </div>
              <label className={styles.consent}>
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={pending}
                  aria-describedby={id + '-transfer'}
                  onChange={(e) => setConsent(e.currentTarget.checked)}
                />
                <span>
                  심화 설명을 위해 위 범위의 문장을 OpenAI로 국외 전송하는 데
                  동의합니다.
                </span>
              </label>
              {!skipCollection && (
                <ArchiveChoice
                  checked={retain}
                  onChange={setRetain}
                  disabled={pending}
                  advanced
                />
              )}
              {config.accessRequired && (
                <label className={styles.code}>
                  접근 코드
                  <input
                    ref={accessField}
                    type="password"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.currentTarget.value)}
                    disabled={pending}
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </label>
              )}
              {error && (
                <p className={styles.error} role="alert">
                  {error}
                </p>
              )}
              <div className={styles.action}>
                <small>
                  학생 무료 · 전체 이용자 합산 하루 {ADVANCED_LIMITS.dailyCalls}
                  회 · 한국 시간 자정 갱신
                </small>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={
                    !consent ||
                    pending ||
                    (config.accessRequired && !accessCode.trim())
                  }
                >
                  {pending ? '심화 설명을 받는 중' : 'GPT 심화 설명 요청'}
                </button>
              </div>
              <span className={styles.sr} role="status">
                {pending ? '심화 설명을 기다리는 중입니다.' : ''}
              </span>
            </form>
          )}
        </>
      )}
    </section>
  );
}

export default function AdvancedPanel({ report, ...props }: PanelProps) {
  const [session, setSession] = useState({ report, revision: 0 });
  if (session.report !== report) {
    setSession({ report, revision: session.revision + 1 });
    return null;
  }
  return <AdvancedSession key={session.revision} report={report} {...props} />;
}
