import { Buffer } from 'node:buffer';
import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import {
  PRIVATE_HEADERS,
  isRecord,
  mediaType,
  readRequestBytes,
} from './request-input.ts';
import { DocumentError } from './parsers/limits.ts';
import type { Report, EstimateCoverage } from '../lib/types.ts';
import { readEstimateRanges } from '../lib/estimate-evidence.ts';

const derive = promisify(scrypt);
const COOKIE = 'wc_admin_session';
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;
const HEADERS = {
  ...PRIVATE_HEADERS,
  'X-Robots-Tag': 'noindex, nofollow',
  Vary: 'Cookie',
};
const ACCESS_EXPIRED = '관리자 로그인 시간이 끝났습니다. 다시 로그인해 주세요.';

export type Breakdown = { label: string; count: number };
export type Recent = {
  id: string;
  created_at: string;
  mode: string;
  field: string;
  purpose: string;
  genre: string;
  input_method: string;
  sentence_count: number;
  review_count: number;
  expires_at: string | null;
  withdrawn_at: string | null;
  has_content: boolean;
};
export interface AdminStats {
  total: number;
  basic: number;
  gpt: number;
  retained: number;
  days: { day: string; basic: number; gpt: number }[];
  patterns: {
    field: string;
    purpose: string;
    mode: string;
    input_method: string;
    count: number;
  }[];
  purposes: Breakdown[];
  fields: Breakdown[];
  genres: Breakdown[];
  inputs: Breakdown[];
  signals: Breakdown[];
  hours: { hour: number; count: number }[];
  outcomes: Breakdown[];
  access_log: { event_id: string; opened_at: string }[];
  recent: Recent[];
}
export interface AdminDetail {
  aiEstimate?: Report['aiEstimate'];
  id: string;
  text: string;
  expires_at: string;
  observations: {
    label: string;
    text: string;
    reason: string;
    suggestion: string;
  }[];
}
interface AdminConfig {
  url: string;
  publicKey: string;
  dbToken: string;
  passwordHash: string;
  sessionSecret: string;
}
export interface AdminServices {
  config: () => AdminConfig;
  send: typeof fetch;
  now: () => number;
}

class AdminError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function unavailable() {
  return new AdminError(
    503,
    '관리자 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
  );
}
function config(): AdminConfig {
  const raw = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const dbToken = process.env.WRITE_CHECK_DATABASE_TOKEN;
  const passwordHash = process.env.WRITE_CHECK_ADMIN_PASSWORD_HASH;
  const sessionSecret = process.env.WRITE_CHECK_ADMIN_SESSION_SECRET;
  if (
    !raw ||
    !publicKey ||
    !dbToken ||
    !passwordHash ||
    !sessionSecret ||
    sessionSecret.length < 32
  )
    throw unavailable();
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    throw unavailable();
  return { url: url.origin, publicKey, dbToken, passwordHash, sessionSecret };
}

const services: AdminServices = {
  config,
  send: (...args) => fetch(...args),
  now: Date.now,
};
function reply(data: unknown, status = 200, cookie?: string) {
  return Response.json(data, {
    status,
    headers: { ...HEADERS, ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  });
}
function cookie(request: Request, token = '', seconds = 0) {
  const secure =
    new URL(request.url).protocol === 'https:' ||
    process.env.NODE_ENV === 'production';
  return (
    COOKIE +
    '=' +
    token +
    '; Path=/api/admin/; HttpOnly; SameSite=Strict; Max-Age=' +
    seconds +
    (secure ? '; Secure' : '')
  );
}
function readToken(request: Request) {
  const tokens = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(COOKIE + '='));
  return tokens.length === 1 ? tokens[0].slice(COOKIE.length + 1) : '';
}
function checkOrigin(request: Request) {
  const raw = request.headers.get('origin');
  const destination = new URL(request.url);
  let same = raw === destination.origin;
  // Next can use its listener hostname for request.url while serving an alias on the original Host.
  if (!same && raw) {
    try {
      const origin = new URL(raw);
      same =
        origin.origin === raw &&
        origin.protocol === destination.protocol &&
        origin.host.toLowerCase() ===
          request.headers.get('host')?.toLowerCase();
    } catch {
      same = false;
    }
  }
  if (!same || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new AdminError(403, '같은 사이트의 관리자 화면에서 요청해 주세요.');
  }
}
function failure(error: unknown, request: Request, clear = false) {
  const reason =
    error instanceof AdminError || error instanceof DocumentError
      ? error
      : unavailable();
  return reply(
    { error: reason.message },
    reason.status,
    clear && reason.status === 401 ? cookie(request) : undefined,
  );
}
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const mac = (s: AdminConfig, v: string) =>
  createHmac('sha256', s.sessionSecret).update(v).digest('hex');
function issue(settings: AdminConfig, now: number) {
  const body =
    'v1.' +
    (Math.floor(now / 1000) + 3600) +
    '.' +
    randomBytes(32).toString('hex');
  return body + '.' + mac(settings, 'session/' + body);
}
function authenticatedHash(token: string, settings: AdminConfig, now: number) {
  const parts = /^(v1\.(\d{10})\.[a-f0-9]{64})\.([a-f0-9]{64})$/u.exec(token);
  if (
    !parts ||
    Number(parts[2]) <= Math.floor(now / 1000) ||
    !timingSafeEqual(
      Buffer.from(mac(settings, 'session/' + parts[1]), 'hex'),
      Buffer.from(parts[3], 'hex'),
    )
  ) {
    throw new AdminError(401, ACCESS_EXPIRED);
  }
  return hash(token);
}
async function rpc(
  deps: AdminServices,
  settings: AdminConfig,
  method: string,
  body: object,
) {
  const response = await deps.send(settings.url + '/rest/v1/rpc/' + method, {
    method: 'POST',
    headers: { apikey: settings.publicKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, p_token: settings.dbToken }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status === 401) {
    const info: unknown = await response.json().catch(() => null);
    if (isRecord(info) && info.code === 'PT401')
      throw new AdminError(401, ACCESS_EXPIRED);
  }
  if (!response.ok) throw unavailable();
  return response;
}
function authorize(request: Request, deps: AdminServices) {
  const token = readToken(request);
  if (!token) throw new AdminError(401, '관리자 로그인이 필요합니다.');
  const settings = deps.config();
  return {
    settings,
    session: authenticatedHash(token, settings, deps.now()),
    sessionExpiresAt: Number(token.split('.')[1]) * 1000,
  };
}
export async function adminLogin(request: Request, deps = services) {
  try {
    checkOrigin(request);
    if (mediaType(request) !== 'application/json')
      throw new AdminError(415, 'JSON 요청을 확인해 주세요.');
    const raw = await readRequestBytes(request, 8_192, '입력값이 너무 깁니다.');
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder().decode(raw));
    } catch {
      throw new AdminError(400, '로그인 정보를 확인해 주세요.');
    }
    if (
      !isRecord(input) ||
      typeof input.username !== 'string' ||
      typeof input.password !== 'string' ||
      !input.username ||
      input.username.length > 100 ||
      !input.password ||
      input.password.length > 2048
    )
      throw new AdminError(400, '아이디와 비밀번호를 입력해 주세요.');
    const settings = deps.config();
    const encoded = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/iu.exec(
      settings.passwordHash,
    );
    if (!encoded) throw unavailable();
    const address = (request.headers.get('x-vercel-forwarded-for') ?? '')
      .split(',')[0]
      .trim();
    const actor = mac(
      settings,
      'login/' +
        Math.floor(deps.now() / 900000) +
        '/' +
        (isIP(address) ? address : 'unavailable'),
    );
    const allowance = await (
      await rpc(deps, settings, 'write_check_admin_attempt', { p_actor: actor })
    ).json();
    if (allowance === false)
      throw new AdminError(
        429,
        '로그인 시도가 많습니다. 15분 후 다시 시도해 주세요.',
      );
    if (allowance !== true) throw unavailable();
    const actual = (await derive(
      input.password,
      Buffer.from(encoded[1], 'hex'),
      64,
    )) as Buffer;
    const valid = timingSafeEqual(Buffer.from(encoded[2], 'hex'), actual);
    if (!valid || input.username !== 'admin')
      throw new AdminError(401, '아이디 또는 비밀번호를 확인해 주세요.');
    const token = issue(settings, deps.now());
    if (
      (await (
        await rpc(deps, settings, 'write_check_admin_open_session', {
          p_session: hash(token),
        })
      ).json()) !== true
    )
      throw unavailable();
    return reply({ username: 'admin' }, 200, cookie(request, token, 3600));
  } catch (error) {
    return failure(error, request);
  }
}
export async function adminLogout(request: Request, deps = services) {
  try {
    checkOrigin(request);
    const token = readToken(request);
    if (token) {
      const settings = deps.config();
      let session = '';
      try {
        session = authenticatedHash(token, settings, deps.now());
      } catch (error) {
        if (!(error instanceof AdminError) || error.status !== 401) throw error;
      }
      if (
        session &&
        (await (
          await rpc(deps, settings, 'write_check_admin_close_session', {
            p_session: session,
          })
        ).json()) !== true
      )
        throw unavailable();
    }
    return reply({ signedOut: true }, 200, cookie(request));
  } catch (error) {
    return failure(error, request);
  }
}

const num = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const string = (v: unknown): v is string => typeof v === 'string';
const nullable = (v: unknown) => v === null || string(v);
function safeStats(record: unknown): AdminStats {
  if (
    !isRecord(record) ||
    ![record.total, record.basic, record.gpt, record.retained].every(num)
  )
    throw unavailable();
  function breakdown(value: unknown): Breakdown[] {
    if (
      !Array.isArray(value) ||
      value.some((v) => !isRecord(v) || !string(v.label) || !num(v.count))
    )
      throw unavailable();
    return value.map((v) => ({ label: v.label, count: v.count }));
  }
  if (
    !Array.isArray(record.days) ||
    record.days.some(
      (v) => !isRecord(v) || !string(v.day) || !num(v.basic) || !num(v.gpt),
    )
  )
    throw unavailable();
  if (
    !Array.isArray(record.hours) ||
    record.hours.some(
      (v) =>
        !isRecord(v) || !num(v.hour) || Number(v.hour) > 23 || !num(v.count),
    )
  )
    throw unavailable();
  if (
    !Array.isArray(record.patterns) ||
    record.patterns.some(
      (v) =>
        !isRecord(v) ||
        ![v.field, v.purpose, v.mode, v.input_method].every(string) ||
        !num(v.count),
    )
  )
    throw unavailable();
  if (!Array.isArray(record.recent)) throw unavailable();
  const accesses = record.access_log ?? [];
  if (!Array.isArray(accesses) || accesses.some(a => !isRecord(a) || !string(a.event_id) ||
      !UUID.test(a.event_id) || !string(a.opened_at) || !Number.isFinite(Date.parse(a.opened_at)))) throw unavailable();
  const recent: Recent[] = [];
  for (const row of record.recent) {
    if (!isRecord(row) || row.retain_consent !== true) continue;
    if (
      ![
        row.id,
        row.created_at,
        row.field,
        row.purpose,
        row.mode,
        row.genre,
        row.input_method,
      ].every(string) ||
      !UUID.test(String(row.id)) ||
      !num(row.sentence_count) ||
      !num(row.review_count) ||
      !nullable(row.expires_at) ||
      !nullable(row.withdrawn_at ?? null) ||
      typeof row.has_content !== 'boolean'
    )
      throw unavailable();
    recent.push({
      id: String(row.id),
      created_at: String(row.created_at),
      mode: String(row.mode),
      field: String(row.field),
      purpose: String(row.purpose),
      genre: String(row.genre),
      input_method: String(row.input_method),
      sentence_count: Number(row.sentence_count),
      review_count: Number(row.review_count),
      expires_at: typeof row.expires_at === 'string' ? row.expires_at : null,
      withdrawn_at:
        typeof row.withdrawn_at === 'string' ? row.withdrawn_at : null,
      has_content: row.has_content,
    });
  }
  return {
    total: Number(record.total),
    basic: Number(record.basic),
    gpt: Number(record.gpt),
    retained: Number(record.retained),
    days: record.days.map((v) => ({ day: v.day, basic: v.basic, gpt: v.gpt })),
    hours: record.hours.map((v) => ({ hour: v.hour, count: v.count })),
    patterns: record.patterns.map((v) => ({
      field: v.field,
      purpose: v.purpose,
      mode: v.mode,
      input_method: v.input_method,
      count: v.count,
    })),
    purposes: breakdown(record.purposes),
    fields: breakdown(record.fields),
    genres: breakdown(record.genres),
    inputs: breakdown(record.inputs),
    signals: breakdown(record.signals),
    outcomes: breakdown(record.outcomes ?? []),
    access_log: accesses.slice(0, 25).map(a => ({event_id: a.event_id, opened_at: a.opened_at})),
    recent: recent.slice(0, 25),
  };
}

export async function adminDashboard(request: Request, deps = services) {
  try {
    const { settings, session, sessionExpiresAt } = authorize(request, deps);
    const days = Number(new URL(request.url).searchParams.get('days') ?? '7');
    if (![7, 30, 90].includes(days))
      throw new AdminError(400, '조회 기간을 확인해 주세요.');
    const data = await rpc(deps, settings, 'write_check_dashboard', {
      p_days: days,
      p_session: session,
    });
    if (!data.ok) throw unavailable();
    return reply({
      username: 'admin',
      sessionExpiresAt,
      stats: safeStats(await data.json()),
    });
  } catch (error) {
    return failure(error, request, true);
  }
}

function storedEstimate(value: unknown, source: string): Report['aiEstimate'] {
  if (!isRecord(value) || !string(value.version) || !num(value.eligibleChars))
    return undefined;
  const { status, version, eligibleChars } = value;
  if (status === 'insufficient' || status === 'unavailable')
    return { status, version, eligibleChars };
  const { percent, aiChars, analyzedChars, units, aiUnits } = value;
  if (
    status !== 'ready' ||
    typeof percent !== 'number' ||
    !Number.isFinite(percent) ||
    percent < 0 ||
    percent > 100 ||
    !num(aiChars) ||
    !num(analyzedChars) ||
    !num(units) ||
    !num(aiUnits) ||
    analyzedChars === 0 ||
    analyzedChars > eligibleChars ||
    aiChars > analyzedChars ||
    units === 0 ||
    aiUnits > units
  )
    return undefined;
  const ranges = readEstimateRanges(value.ranges, source, { analyzedChars, aiChars, units, aiUnits });
  let coverage: EstimateCoverage | undefined;
  if (isRecord(value.coverage)) {
    const { shortOrNonKoreanChars, unsampledChars, abstainedChars } = value.coverage;
    if (num(shortOrNonKoreanChars) && num(unsampledChars) && num(abstainedChars) &&
        shortOrNonKoreanChars + unsampledChars + abstainedChars === eligibleChars - analyzedChars) {
      coverage = { shortOrNonKoreanChars, unsampledChars, abstainedChars };
    }
  }
  return {
    ...(ranges && { ranges }),
    ...(coverage && { coverage }),
    status,
    version,
    eligibleChars,
    percent,
    aiChars,
    analyzedChars,
    units,
    aiUnits,
  };
}

export async function adminDetail(
  request: Request,
  id: string,
  deps = services,
) {
  try {
    const { settings, session } = authorize(request, deps);
    if (!UUID.test(id))
      throw new AdminError(404, '보관 중인 검사 결과가 없습니다.');
    const data = await rpc(deps, settings, 'write_check_detail', {
      p_id: id,
      p_session: session,
    });
    if (!data.ok) throw unavailable();
    const detail: unknown = await data.json();
    if (
      !isRecord(detail) ||
      detail.id !== id ||
      !string(detail.text) ||
      !string(detail.expires_at) ||
      !Number.isFinite(Date.parse(detail.expires_at)) ||
      Date.parse(detail.expires_at) <= Date.now()
    )
      throw new AdminError(404, '보관 동의가 유효한 원문이 없습니다.');
    if (
      !isRecord(detail.report) ||
      !isRecord(detail.report.basic) ||
      !Array.isArray(detail.report.basic.sentences)
    )
      throw unavailable();
    const observations: AdminDetail['observations'] = [];
    for (const s of detail.report.basic.sentences) {
      if (!isRecord(s) || !string(s.text) || !Array.isArray(s.findings))
        continue;
      for (const f of s.findings) {
        if (
          isRecord(f) &&
          string(f.title) &&
          string(f.reason) &&
          string(f.suggestion)
        )
          observations.push({
            label: f.title,
            text: s.text,
            reason: f.reason,
            suggestion: f.suggestion,
          });
      }
    }
    if (
      isRecord(detail.report.advanced) &&
      Array.isArray(detail.report.advanced.notes)
    ) {
      for (const n of detail.report.advanced.notes) {
        if (
          isRecord(n) &&
          string(n.evidence) &&
          string(n.reason) &&
          string(n.suggestion)
        )
          observations.push({
            label: 'GPT 심화 설명',
            text: n.evidence,
            reason: n.reason,
            suggestion: n.suggestion,
          });
      }
    }
    return reply({
      id,
      text: detail.text,
      expires_at: detail.expires_at,
      aiEstimate: storedEstimate(detail.report.basic.aiEstimate, detail.text),
      observations,
    } satisfies AdminDetail);
  } catch (error) {
    return failure(error, request, true);
  }
}
