'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BarChart3,
  ChevronRight,
  Clock3,
  FileText,
  KeyRound,
  LockKeyhole,
  LogOut,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AdminDetail, AdminStats, Breakdown } from '../../server/admin';
import AiEstimateCard from '../../components/AiEstimateCard';
import styles from './admin.module.css';

const counts = new Intl.NumberFormat('ko-KR');
const koreanTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const translated: Record<string, string> = {
  basic: '기본 점검',
  gpt: 'GPT 고급 분석',
  advanced: 'GPT 고급 분석',
  paste: '직접 입력',
  txt: 'TXT',
  doc: 'DOC',
  docx: 'DOCX',
  pdf: 'PDF',
  hwp: 'HWP',
  hwpx: 'HWPX',
  repetition: '반복 표현',
  source: '출처 확인',
  length: '문장 길이',
  endings: '문장 종결',
  flow: '문단 흐름',
};
const completionNames: Record<string, string> = {
  gpt: 'GPT 분석 완료',
  basic: '기본 점검 요청',
  legacy_basic: '요청 방식 미기록',
  daily_limit: '일일 무료 한도',
  provider_limit: '모델 제공자 한도',
  timeout: 'GPT 응답 시간 초과',
  provider_error: '모델 연결 오류',
  transport: '브라우저에서 GPT 응답 수신 실패',
  invalid_response: 'GPT 응답 검증 실패',
  no_excerpt: '전송 가능 문장 없음',
  unconfigured: 'GPT 설정 미완료',
  quota_unavailable: '한도 확인 실패',
  access_denied: '접근 코드 불일치',
};
const signalName = (key: string) =>
  key === 'gpt' ? 'GPT 관찰' : (translated[key] ?? key);
const name = (key: string) => translated[key] ?? key;
const fmtTime = (v: string) => koreanTime.format(new Date(v));
class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
async function api(path: string, init: RequestInit = {}) {
  const response = await fetch('/api/admin/' + path, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null)
    throw new ApiError(
      response.status,
      data?.error || '요청을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
  return data;
}
const message = (e: unknown) =>
  e instanceof Error && e instanceof ApiError
    ? e.message
    : '서버에 연결하지 못했습니다. 네트워크 상태를 확인해 주세요.';

function Distribution({
  title,
  rows,
  signals = false,
}: {
  title: string;
  rows: Breakdown[];
  signals?: boolean;
}) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={styles.card}>
      <h3>{title}</h3>
      {rows.length ? (
        <ul className={styles.bars}>
          {rows.map((row) => (
            <li key={row.label}>
              <div>
                <span>{signals ? signalName(row.label) : name(row.label)}</span>
                <b>{counts.format(row.count)}</b>
              </div>
              <div className={styles.track}>
                <i style={{ width: (row.count / max) * 100 + '%' }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>이 기간에 집계된 항목이 없습니다.</p>
      )}
    </section>
  );
}

function Detail({
  id,
  onClose,
  onUnauthorized,
}: {
  id: string;
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<AdminDetail | null>(null);
  const [error, setError] = useState('');
  const unauthorized = useRef(onUnauthorized);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    const abort = new AbortController();
    api('results/' + encodeURIComponent(id) + '/', { signal: abort.signal })
      .then((result) => {
        if (!abort.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        if (e instanceof ApiError && e.status === 401) {
          unauthorized.current();
          return;
        }
        setError(message(e));
      });
    return () => {
      abort.abort();
    };
  }, [id]);
  useEffect(() => {
    if (!data) return;
    const expire = () => {
      setData(null);
      setError('원문 보관 기간이 끝났습니다.');
    };
    const remaining = Date.parse(data.expires_at) - Date.now();
    if (remaining <= 0) {
      expire();
      return;
    }
    if (remaining > 2147000000) return;
    const timer = setTimeout(expire, remaining);
    return () => clearTimeout(timer);
  }, [data]);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="admin-detail"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2 id="admin-detail">보관된 검사 결과</h2>
        <button type="button" aria-label="상세 닫기" onClick={onClose}>
          <X size={19} />
        </button>
      </header>
      {error ? (
        <p role="alert" className={styles.feedback}>
          {error}
        </p>
      ) : !data ? (
        <p role="status">원문을 불러오는 중입니다.</p>
      ) : (
        <>
          <p className={styles.sub}>
            보관 기한 {fmtTime(data.expires_at)} · 한국 시간
          </p>
          <AiEstimateCard estimate={data.aiEstimate} source={data.text} />
          <h3>학생이 보관에 동의한 원문</h3>
          <div className={styles.raw}>{data.text}</div>
          <h3>검사에서 표시한 근거</h3>
          {!data.observations.length ? (
            <p className={styles.empty}>표시된 점검 신호가 없습니다.</p>
          ) : (
            <ol className={styles.observations}>
              {data.observations.map((o, i) => (
                <li key={i}>
                  <strong>{o.label}</strong>
                  <blockquote>{o.text}</blockquote>
                  <p>{o.reason}</p>
                  <p>{o.suggestion}</p>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </dialog>
  );
}

export default function AdminWorkspace() {
  const [view, setView] = useState<'loading' | 'login' | 'dashboard' | 'error'>(
    'loading',
  );
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [days, setDays] = useState(7),
    [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const [detail, setDetail] = useState(''),
    [expiry, setExpiry] = useState(0);
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState('');
  const active = useRef<AbortController | null>(null);
  function resetSession(info = '') {
    active.current?.abort();
    setStats(null);
    setDetail('');
    setExpiry(0);
    setView('login');
    setNotice(info);
  }
  useEffect(() => {
    const abort = new AbortController();
    active.current = abort;
    setView('loading');
    setStats(null);
    setDetail('');
    setNotice('');
    api('dashboard/?days=' + days, { signal: abort.signal })
      .then((data) => {
        if (abort.signal.aborted) return;
        setStats(data.stats);
        setExpiry(data.sessionExpiresAt);
        setView('dashboard');
      })
      .catch((e) => {
        if (abort.signal.aborted) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setView('login');
          setExpiry(0);
          return;
        }
        setView('error');
        setNotice(message(e));
      });
    return () => abort.abort();
  }, [days, revision]);
  useEffect(() => {
    if (!expiry) return;
    const timer = setTimeout(
      () => resetSession('로그인 시간이 끝났습니다. 다시 로그인해 주세요.'),
      Math.max(0, expiry - Date.now()),
    );
    const visible = () => {
      if (document.visibilityState === 'hidden') setDetail('');
      else setRevision((r) => r + 1);
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [expiry]);
  useEffect(() => {
    const pageshow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setDetail('');
        setRevision((r) => r + 1);
      }
    };
    window.addEventListener('pageshow', pageshow);
    return () => window.removeEventListener('pageshow', pageshow);
  }, []);
  async function login(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await api('session/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      setPassword('');
      setRevision((v) => v + 1);
    } catch (e) {
      setNotice(message(e));
      setPassword('');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    if (busy) return;
    setBusy(true);
    setNotice('');
    setDetail('');
    try {
      await api('session/', { method: 'DELETE' });
      resetSession('로그아웃했습니다.');
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  const outcomes = stats?.outcomes ?? [];
  const accesses = stats?.access_log ?? [];
  const fallbacks = outcomes.filter(
    (row) => !['gpt', 'basic', 'legacy_basic'].includes(row.label),
  );
  const switched = fallbacks.reduce((total, row) => total + row.count, 0);
  const requested = (stats?.gpt ?? 0) + switched;
  const input = (title: string, rows: Breakdown[]) => (
    <Distribution title={title} rows={rows} />
  );
  return (
    <main className={styles.page}>
      <header className={styles.site}>
        <div>
          <a href="/" aria-label="WRITE CHECK 홈">
            <img src="/mark.svg" width={31} height={31} alt="" />
            <strong>
              WRITE <b>CHECK</b>
            </strong>
          </a>
          <span>운영 관리자</span>
        </div>
        {view === 'dashboard' && (
          <button type="button" disabled={busy} onClick={logout}>
            <LogOut size={15} /> 로그아웃
          </button>
        )}
      </header>
      {view === 'login' ? (
        <section className={styles.login}>
          <span className={styles.icon}>
            <LockKeyhole size={25} />
          </span>
          <h1>관리자 로그인</h1>
          <p>WRITE CHECK 운영 계정으로 접속하세요.</p>
          <form onSubmit={login}>
            <label>
              관리자 아이디
              <input
                required
                value={username}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={100}
              />
            </label>
            <label>
              비밀번호
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                maxLength={2048}
              />
            </label>
            {notice && (
              <p role="status" className={styles.feedback}>
                {notice}
              </p>
            )}
            <button type="submit" disabled={busy}>
              <KeyRound size={16} />
              {busy ? '로그인 확인 중' : '로그인'}
            </button>
          </form>
          <a className={styles.back} href="/advanced/">
            <ArrowLeft size={15} />
            문장 점검으로
          </a>
        </section>
      ) : view === 'loading' ? (
        <p className={styles.wait} role="status">
          운영 통계를 불러오는 중입니다.
        </p>
      ) : view === 'error' ? (
        <section className={styles.login}>
          <h1>통계를 불러올 수 없습니다</h1>
          <p role="alert">{notice}</p>
          <button
            type="button"
            onClick={() => setRevision((v) => v + 1)}
            className={styles.retry}
          >
            다시 시도
          </button>
        </section>
      ) : (
        stats && (
          <div className={styles.inner}>
            <section className={styles.intro}>
              <div>
                <small>
                  <BarChart3 size={16} />
                  운영 통계
                </small>
                <h1>검사 이용 현황</h1>
                <p>
                  한국 시간 기준 검사 건수이며 같은 학생의 반복 검사도 각각
                  집계합니다. 분야와 목적은 학생이 직접 선택한 항목이며,
                  미선택은 해당 정보를 알 수 없다는 뜻입니다.
                </p>
              </div>
              <div className={styles.tools}>
                <label>
                  조회 기간
                  <select
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                  >
                    {[7, 30, 90].map((n) => (
                      <option key={n} value={n}>
                        최근 {n}일
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  title="새로고침"
                  aria-label="통계 새로고침"
                  onClick={() => setRevision((v) => v + 1)}
                >
                  <RefreshCw size={17} />
                </button>
              </div>
            </section>
            {notice && (
              <p role="alert" className={styles.feedback}>
                {notice}
              </p>
            )}
            <section aria-label="검사 요약" className={styles.kpis}>
              {(
                [
                  ['전체 검사', stats.total],
                  ['기본 점검', stats.basic],
                  ['GPT 고급 분석', stats.gpt],
                  ['열람 가능한 보관 결과', stats.retained],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>
                    {counts.format(value)}
                    <small>건</small>
                  </strong>
                </div>
              ))}
            </section>
            <div className={styles.grid}>
              <section className={styles.card}>
                <h3>날짜별 검사</h3>
                {stats.days.length > 0 ? (
                  <div className={styles.scrollTable}>
                    <table>
                      <thead>
                        <tr>
                          <th>날짜</th>
                          <th>기본</th>
                          <th>GPT</th>
                          <th>합계</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...stats.days]
                          .sort((a, b) => b.day.localeCompare(a.day))
                          .map((d) => (
                            <tr key={d.day}>
                              <td>{d.day}</td>
                              <td>{d.basic}</td>
                              <td>{d.gpt}</td>
                              <td>{counts.format(d.basic + d.gpt)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className={styles.empty}>
                    이 기간에 집계된 검사가 없습니다.
                  </p>
                )}
              </section>
              <section className={styles.card}>
                <h3>
                  <Clock3 size={17} />
                  시간대별 검사
                </h3>
                <div className={styles.hours}>
                  {Array.from({ length: 24 }, (_, h) => {
                    const n = stats.hours.find((v) => v.hour === h)?.count ?? 0;
                    return (
                      <span key={h}>
                        <small>{String(h).padStart(2, '0')}시</small>
                        <strong>{counts.format(n)}</strong>
                      </span>
                    );
                  })}
                </div>
              </section>
              <section className={styles.card}>
                <h3>GPT 요청과 자동 전환</h3>
                <p>
                  확인된 GPT 요청 {counts.format(requested)}건 중{' '}
                  {counts.format(stats.gpt)}건 완료 · {counts.format(switched)}
                  건 기본 점검으로 전환
                </p>
                <p className={styles.sub}>
                  원인 집계 도입 전의 기본 결과는 요청 방식 미기록으로
                  표시합니다. 집계에는 결과를 반환하고 기록한 검사만 포함합니다.
                </p>
                <ul className={styles.patterns}>
                  {outcomes.map((row) => (
                    <li key={row.label}>
                      <span>{completionNames[row.label] ?? '기타'}</span>
                      <b>{counts.format(row.count)}건</b>
                    </li>
                  ))}
                </ul>
              </section>
              {input('분야별 이용', stats.fields)}
              {input('문서 유형', stats.genres)}
              {input('검사 목적', stats.purposes)}
              {input('입력 방식', stats.inputs)}
              <section className={styles.card}>
                <h3>자주 함께 선택한 조건</h3>
                <p className={styles.sub}>
                  분야 · 검사 목적 · 점검 모드 · 입력 방식
                </p>
                {stats.patterns.length ? (
                  <ul className={styles.patterns}>
                    {stats.patterns.map((p, i) => (
                      <li key={i}>
                        <span>
                          {[
                            p.field,
                            p.purpose,
                            name(p.mode),
                            name(p.input_method),
                          ].join(' · ')}
                        </span>
                        <b>{counts.format(p.count)}건</b>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.empty}>
                    이 기간에 집계된 조합이 없습니다.
                  </p>
                )}
              </section>
              <section>
                <Distribution
                  title="문장에서 관찰한 점검 신호"
                  rows={stats.signals}
                  signals
                />
                <p className={styles.disclaimer}>
                  점검 신호는 표현·출처에 대한 관찰입니다. 작성 주체나 표절
                  확률을 판정하지 않습니다.
                </p>
              </section>
            </div>
            <section className={styles.recent}>
              <h2>보관 결과 열람 이력</h2>
              <p>
                관리자에게 보관 결과를 제공한 시각과 검사 ID를 30일간
                기록합니다. 선택한 기간의 최근 25건입니다.
              </p>
              {accesses.length ? (
                <div className={styles.scrollX}>
                  <table>
                    <thead>
                      <tr>
                        <th>열람 시각 (한국 시간)</th>
                        <th>검사 ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accesses.map((a, i) => (
                        <tr key={a.event_id + a.opened_at + i}>
                          <td>{fmtTime(a.opened_at)}</td>
                          <td>{a.event_id}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className={styles.empty}>
                  이 기간에 기록된 열람이 없습니다.
                </p>
              )}
            </section>
            <section className={styles.recent}>
              <h2>
                <FileText size={20} />
                최근 보관 동의 결과
              </h2>
              <p>
                선택한 기간의 최근 25건입니다. 원문은 별도 보관 동의가 유효한
                동안에만 열 수 있습니다.
              </p>
              {stats.recent.length ? (
                <div className={styles.scrollX}>
                  <table>
                    <thead>
                      <tr>
                        {[
                          '검사 시각',
                          '분야 · 목적',
                          '문서 · 입력',
                          '검사 모드',
                          '전체 / 검토 문장',
                          '보관 상태',
                        ].map((t) => (
                          <th key={t}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {stats.recent.map((row) => (
                        <tr key={row.id}>
                          <td>{fmtTime(row.created_at)}</td>
                          <td>
                            {row.field}
                            <br />
                            {row.purpose}
                          </td>
                          <td>
                            {row.genre} · {name(row.input_method)}
                          </td>
                          <td>{name(row.mode)}</td>
                          <td>
                            {row.sentence_count} / {row.review_count}
                          </td>
                          <td>
                            {row.has_content ? (
                              <button
                                type="button"
                                onClick={() => setDetail(row.id)}
                              >
                                결과 열기 <ChevronRight size={14} />
                              </button>
                            ) : row.withdrawn_at ? (
                              '동의 철회'
                            ) : row.expires_at &&
                              Date.parse(row.expires_at) <= Date.now() ? (
                              '보관 만료'
                            ) : (
                              '원문 없음'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={styles.noRecent}>
                  <ShieldCheck size={20} />이 기간에 보관에 동의한 검사 결과가
                  없습니다.
                </div>
              )}
            </section>
          </div>
        )
      )}
      {detail && (
        <Detail
          key={detail}
          id={detail}
          onClose={() => {
            setDetail('');
            setRevision((r) => r + 1);
          }}
          onUnauthorized={() =>
            resetSession('로그인 시간이 끝났습니다. 다시 로그인해 주세요.')
          }
        />
      )}
    </main>
  );
}
