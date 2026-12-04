import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Report } from '../lib/types.ts';
import { DocumentError } from './parsers/limits.ts';
import { isRecord } from './request-input.ts';

const fields = ['미선택', '인문', '사회', '교육', '공학', '자연', '의약', '예체능', '기타'];
const purposes = ['미선택', 'AI 문체 확인', '인용·표절 우려', '제출 전 퇴고', '기타'];
const methods = ['paste', 'txt', 'doc', 'docx', 'hwp', 'hwpx', 'pdf'];
const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const deletionTokenFormat = /^[A-Za-z0-9_-]{43}$/;
export interface CollectionRequest {
  requestId: string;
  field: string;
  inputMethod: string;
  purpose: string;
  retainContent: boolean;
  deletionToken?: string;
  skip?: boolean;
  // Assigned by the route after validation; never take an arbitrary reason from a submission.
  fallbackCode?: string;
}
export interface CollectionReceipt {
  statistics: 'recorded' | 'skipped' | 'unavailable';
  retention: 'not_requested' | 'saved' | 'unavailable';
  expiresAt?: string;
  deletionToken?: string;
}
export interface ValidatedAdvanced {
  model: string;
  notes: { sentenceId: string; evidence: string; reason: string; suggestion: string }[];
  reviewedIds: string[];
  eligible: number;
}

export function parseCollection(value: unknown): CollectionRequest {
  const defaults = () => ({ requestId: randomUUID(), field: '미선택', purpose: '미선택', inputMethod: 'paste', retainContent: false });
  if (value === undefined) return defaults();
  if (isRecord(value) && value.skip === true) return { ...defaults(), skip: true };
  if (!isRecord(value) || typeof value.requestId !== 'string' || !requestId.test(value.requestId) ||
      typeof value.field !== 'string' || !fields.includes(value.field) ||
      (value.purpose !== undefined && (typeof value.purpose !== 'string' || !purposes.includes(value.purpose))) ||
      typeof value.inputMethod !== 'string' || !methods.includes(value.inputMethod) ||
      typeof value.retainContent !== 'boolean' || (value.skip !== undefined && value.skip !== false) ||
      (value.deletionToken !== undefined && (value.retainContent !== true ||
        typeof value.deletionToken !== 'string' || !deletionTokenFormat.test(value.deletionToken)))) {
    throw new DocumentError(422, '통계 분류와 보관 동의 설정을 확인해 주세요.');
  }
  return { requestId: value.requestId, field: value.field, purpose: typeof value.purpose === 'string' ? value.purpose : '미선택', inputMethod: value.inputMethod, retainContent: value.retainContent,
    ...(typeof value.deletionToken === 'string' ? { deletionToken: value.deletionToken } : {}) };
}

export function databaseConfig() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const token = process.env.WRITE_CHECK_DATABASE_TOKEN?.trim();
  if (!url || !key?.startsWith('sb_publishable_') || !token || token.length < 32) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') return null;
    return { url: parsed.origin, key, token };
  } catch { return null; }
}

export async function collectionRpc(name: string, args: Record<string, unknown>, call: typeof fetch = fetch): Promise<unknown> {
  const config = databaseConfig();
  if (!config) throw new Error('collection unavailable');
  const response = await call(config.url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: config.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...args, p_token: config.token }),
    signal: AbortSignal.timeout(3_000), cache: 'no-store', redirect: 'error',
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error('collection unavailable'); }
  return response.json();
}

export function tokenDigest(token: string) { return createHash('sha256').update(token).digest('hex'); }

export async function recordCheck(meta: CollectionRequest, report: Report, advanced?: ValidatedAdvanced, call = collectionRpc): Promise<CollectionReceipt> {
  if (meta.skip) return { statistics: 'skipped', retention: 'not_requested' };
  const unavailable: CollectionReceipt = { statistics: 'unavailable', retention: meta.retainContent ? 'unavailable' : 'not_requested' };
  if (process.env.WRITE_CHECK_COLLECTION_ENABLED !== 'true') return unavailable;
  // A combined check records the completed mode once. GPT counts cover its validated reviews.
  const signals = { repetition: 0, source: 0, length: 0, endings: 0, flow: 0, gpt: 0 };
  if (advanced) signals.gpt = advanced.notes.length;
  else for (const sentence of report.sentences) for (const finding of sentence.findings) signals[finding.kind]++;
  const deletionToken = meta.retainContent ? (meta.deletionToken ?? randomBytes(32).toString('base64url')) : undefined;
  try {
    const result = await call('write_check_record_outcome', {
      p_outcome: advanced ? 'gpt' : meta.fallbackCode ?? 'basic',
      p_id: meta.requestId, p_mode: advanced ? 'gpt' : 'basic', p_field: meta.field, p_purpose: meta.purpose, p_genre: report.options.genre,
      p_input: meta.inputMethod, p_sentences: advanced ? advanced.reviewedIds.length : report.counts.total,
      p_review: advanced ? advanced.notes.length : report.counts.review, p_signals: signals,
      p_consent: meta.retainContent, p_delete_hash: deletionToken ? tokenDigest(deletionToken) : null,
      p_report: meta.retainContent ? { basic: report, ...(advanced ? { advanced } : {}) } : null,
    });
    if (!isRecord(result) || result.recorded !== true) return unavailable;
    if (!meta.retainContent) return { statistics: 'recorded', retention: 'not_requested' };
    if (result.saved !== true || typeof result.expires_at !== 'string' || !Number.isFinite(Date.parse(result.expires_at))) {
      return { statistics: 'recorded', retention: 'unavailable' };
    }
    return { statistics: 'recorded', retention: 'saved', expiresAt: result.expires_at,
      ...(result.created === true && deletionToken ? { deletionToken } : {}) };
  } catch { return unavailable; }
}
