import type {
  CollectionReceipt,
  Field,
  InputMethod,
  Purpose,
} from './collection-ui';
import type { Options, Report } from './types';
import { advancedScope } from '../server/advanced-scope';

type Collection =
  | { skip: true }
  | {
      requestId: string;
      field: Field;
      purpose: Purpose;
      inputMethod: InputMethod;
      retainContent: boolean;
      deletionToken?: string;
    };
type Note = {
  sentenceId: string;
  evidence: string;
  reason: string;
  suggestion: string;
  rewrite?: string;
};
export type Explanation = {
  notes: Note[];
  reviewedIds: string[];
  eligible: number;
  model: string;
};
export type AdvancedOutcome =
  | { explanation: Explanation }
  | { fallback: string };
type CheckResult = {
  report: Report;
  collection?: CollectionReceipt;
  outcome?: AdvancedOutcome;
};

class InputError extends Error {}
class ConnectionError extends Error {}

async function post(
  path: string,
  payload: object,
  signal: AbortSignal,
  timeoutMs: number,
) {
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal.aborted) cancel();
  signal.addEventListener('abort', cancel, { once: true });
  const timer = window.setTimeout(cancel, timeoutMs);
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: request.signal,
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        typeof data?.error === 'string'
          ? data.error
          : '서버에서 점검을 마치지 못했습니다.';
      if (
        typeof data?.error === 'string' &&
        [400, 401, 403, 413, 415, 422].includes(response.status)
      )
        throw new InputError(message);
      throw new ConnectionError(message);
    }
    if (!data || typeof data !== 'object')
      throw new ConnectionError('분석 서버의 응답을 읽지 못했습니다.');
    return data;
  } catch (error) {
    if (
      signal.aborted ||
      error instanceof InputError ||
      error instanceof ConnectionError
    )
      throw error;
    throw new ConnectionError(
      request.signal.aborted
        ? '분석 서버의 응답 시간이 길어졌습니다.'
        : '분석 서버에 연결할 수 없습니다.',
    );
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}

function matches(
  report: Report | undefined,
  text: string,
  options: Options,
): report is Report {
  return (
    !!report &&
    report.text === text &&
    typeof report.version === 'string' &&
    Array.isArray(report.sentences) &&
    !!report.counts &&
    report.options?.genre === options.genre &&
    !!report.options.exclude &&
    (Object.keys(options.exclude) as (keyof Options['exclude'])[]).every(
      (key) => report.options.exclude[key] === options.exclude[key],
    ) &&
    JSON.stringify(report.options.includeParagraphs) ===
      JSON.stringify(options.includeParagraphs)
  );
}

function validExplanation(
  data: Partial<Explanation>,
  report: Report,
): data is Explanation {
  if (
    typeof data.model !== 'string' ||
    !data.model ||
    data.eligible !== report.counts.eligible ||
    !Array.isArray(data.reviewedIds) ||
    !data.reviewedIds.length ||
    !Array.isArray(data.notes)
  )
    return false;
  const scope = new Map(advancedScope(report).map((s) => [s.id, s.parts]));
  const reviewed = new Set(data.reviewedIds);
  return (
    reviewed.size === data.reviewedIds.length &&
    data.reviewedIds.every((id) => scope.has(id)) &&
    data.notes.every(
      (n) =>
        n &&
        reviewed.has(n.sentenceId) &&
        typeof n.evidence === 'string' &&
        n.evidence.trim() &&
        scope.get(n.sentenceId)?.some((p) => p.includes(n.evidence)) &&
        typeof n.reason === 'string' &&
        n.reason.trim() &&
        typeof n.suggestion === 'string' &&
        n.suggestion.trim(),
    )
  );
}

export async function runCheck(
  text: string,
  options: Options,
  collection: Collection,
  signal: AbortSignal,
  useGpt: boolean,
  accessCode: string,
  onFallback: () => void,
): Promise<CheckResult> {
  const payload = { text, options, collection };
  let fallback: string | undefined;
  if (useGpt) {
    try {
      const data = await post(
        '/api/advanced/',
        { ...payload, includeReport: true, consent: true, accessCode },
        signal,
        80_000,
      );
      if (!matches(data.report, text, options))
        throw new ConnectionError(
          '이번 글과 일치하는 GPT 결과를 받지 못했습니다.',
        );
      if (
        typeof data.fallback?.message === 'string' &&
        data.fallback.message.trim()
      ) {
        return {
          report: data.report,
          collection: data.collection,
          outcome: { fallback: data.fallback.message },
        };
      }
      const { report, collection: receipt } = data;
      if (!validExplanation(data, report))
        return {
          report,
          collection: receipt,
          outcome: {
            fallback:
              'GPT 응답에서 원문에 해당하는 설명을 확인하지 못했습니다.',
          },
        };
      const { model, notes, reviewedIds, eligible } = data;
      return {
        report,
        collection: receipt,
        outcome: { explanation: { model, notes, reviewedIds, eligible } },
      };
    } catch (error) {
      if (signal.aborted || error instanceof InputError) throw error;
      fallback =
        error instanceof Error ? error.message : 'GPT 응답을 받지 못했습니다.';
      onFallback();
    }
  }
  const data = await post('/api/check/', fallback ? { ...payload, recoveringGpt: true } : payload, signal, 65_000);
  if (!matches(data.report, text, options))
    throw new ConnectionError(
      '이번 글과 일치하는 결과를 받지 못했습니다. 다시 점검해 주세요.',
    );
  return {
    report: data.report,
    collection: data.collection,
    outcome: fallback ? { fallback } : undefined,
  };
}
