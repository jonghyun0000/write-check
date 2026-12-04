import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { advancedScope } from '../src/server/advanced-scope.ts';
import { getAdvanced, postAdvanced } from '../src/server/advanced.ts';

const publicConfig = { apiKey: 'test-credential', quotaReady: true };
const origin = 'https://example.test';
const yes = async () => true;
const body = (text = '캠퍼스에서 걸어서 이동했다.') => ({ text, consent: true, options: defaultOptions() });

function request(input: unknown, headers: Record<string, string> = {}, raw = false) {
  return new Request(origin + '/api/advanced', {
    method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
    body: raw ? String(input) : JSON.stringify(input),
  });
}

function upstream(reviews: unknown[]) {
  return Response.json({
    status: 'completed', model: 'gpt-5.4-mini-2026-03-17',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ reviews }) }] }],
  });
}

test('availability reflects a configured key and global quota and exposes only booleans', async () => {
  for (const [config, expected] of [
    [{ quotaReady: true }, { available: false, accessRequired: false }],
    [{ apiKey: 'sensitive', quotaReady: false }, { available: false, accessRequired: false }],
    [publicConfig, { available: true, accessRequired: false }],
    [{ ...publicConfig, accessCode: 'protected' }, { available: true, accessRequired: true }],
  ] as const) {
    const result = getAdvanced(config);
    assert.deepEqual(await result.json(), expected);
    assert.match(result.headers.get('cache-control')!, /no-store/);
  }
});

test('input, same origin, access, size, consent and all-excluded checks run before quota and provider', async () => {
  let calls = 0;
  const never = async () => { calls++; throw new Error('unexpected call'); };
  const cases: [Request, number, { apiKey?: string; accessCode?: string; quotaReady: boolean }?][] = [
    [request(body()), 503, { quotaReady: true }],
    [request(body()), 503, { apiKey: 'k', quotaReady: false }],
    [request(body(), { origin: 'https://elsewhere.test' }), 403],
    [request(body(), { origin: 'null' }), 403],
    [request(body(), { 'sec-fetch-site': 'cross-site' }), 403],
    [request(body(), { 'content-type': 'text/plain' }), 415],
    [request('{', {}, true), 400], [request({ ...body(), consent: false }), 400],
    [request({ ...body(), options: { ...defaultOptions(), genre: '허구' } }), 400],
    [request(body('ㄱ'.repeat(20_001))), 413],
    [request(' '.repeat(400_000), {}, true), 413],
    [request(body(), { 'content-length': '900000000' }), 413],
    [request(body('참고문헌\n자료집, 2025.')), 422],
    [request(body()), 403, { ...publicConfig, accessCode: 'pass phrase' }],
    [request({ ...body(), accessCode: 'wrong' }), 403, { ...publicConfig, accessCode: 'pass phrase' }],
  ];
  for (const [req, status, config = publicConfig] of cases) {
    const reply = await postAdvanced(req, config, never, never);
    assert.equal(reply.status, status);
    const result = await reply.json();
    assert.ok(result.error && result.code);
  }
  assert.equal(calls, 0);
});

test('one provider request matches the consent preview verbatim and rejects fabricated or cross-mask evidence', async () => {
  const text = '길에서 “비밀키워드” 학생과 만났다.\n별도의 연구를 검토했다.\n셋째 문장은 남긴다.\n참고문헌\n비공개부록.';
  const report = analyze(text, defaultOptions());
  const sent = advancedScope(report);
  assert.equal(sent.length, 3);
  let fetches = 0, reservations = 0;
  const provider: typeof fetch = async (url, init) => {
    fetches++;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.ok(init?.signal);
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.store, false);
    assert.deepEqual(payload.tools, []);
    assert.equal(payload.model, 'gpt-5.4-mini');
    assert.equal(payload.text.format.strict, true);
    assert.deepEqual(JSON.parse(payload.input).sentences, sent);
    assert.doesNotMatch(JSON.stringify(payload), /비밀키워드|비공개부록|pass phrase|test-credential/);
    return upstream([
      { sentenceId: 's1', notes: [{ evidence: '길에서 학생과', reason: '두 조각을 합쳤습니다.', suggestion: '연결해 보세요.' }] },
      { sentenceId: 's2', notes: [{ evidence: '연구를', reason: '연구 범위가 넓습니다.', suggestion: '연구 제목을 밝혀 보세요.' }] },
      { sentenceId: 's3', notes: [] }, { sentenceId: 's99', notes: [] },
    ]);
  };
  const result = await postAdvanced(request({ ...body(text), accessCode: 'pass phrase' }), { ...publicConfig, accessCode: 'pass phrase' }, provider, async () => { reservations++; return true; });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    collection: { statistics: 'unavailable', retention: 'not_requested' },
    model: 'gpt-5.4-mini-2026-03-17', eligible: 3, reviewedIds: ['s2','s3'],
    notes: [{ sentenceId: 's2', evidence: '연구를', reason: '연구 범위가 넓습니다.', suggestion: '연구 제목을 밝혀 보세요.' }],
  });
  assert.deepEqual([fetches, reservations], [1, 1]);
});

test('scope counts Unicode code points and excludes everything beyond disclosed limits', () => {
  const long = Array.from({ length: 16 }, (_, i) => '한' + '😀'.repeat(790) + i + '번째 끝.').join('\n');
  const report = analyze(long, defaultOptions());
  const excerpts = advancedScope(report);
  assert.ok(report.counts.eligible > excerpts.length);
  assert.deepEqual(excerpts.map(s => s.id), Array.from({ length: 8 }, (_, i) => 's' + (i + 1)));
  assert.equal(excerpts.flatMap(s => s.parts).reduce((sum, s) => sum + [...s].length, 0), 4_800);
  assert.ok(excerpts.every(s => [...s.parts.join('')].length === 600));
  const small = analyze('첫 문장이다.\n'.repeat(14), defaultOptions());
  assert.equal(advancedScope(small).length,12);
});

test('exhausted or unavailable quota never submits; 429, timeout, malformed, refusal and incomplete responses never retry', async () => {
  for (const [reserve, expected] of [[async () => false, 429], [async () => { throw Error('storage'); }, 503]] as const) {
    let calls = 0;
    const result = await postAdvanced(request(body()), publicConfig, async () => { calls++; return upstream([]); }, reserve);
    assert.equal(result.status, expected);
    assert.equal(calls, 0);
  }
  const note = { evidence:'캠퍼스',reason:'AI가 작성했을 확률은 99%입니다.',suggestion:'고쳐 보세요.' };
  const cases: [() => Promise<Response>, number][] = [
    [async () => { throw new DOMException('slow', 'TimeoutError'); }, 504],
    [async () => new Response('sensitive', { status: 503 }), 502],
    [async () => new Response(null, { status: 429 }), 429],
    [async () => new Response('malformed'), 502],
    [async () => Response.json({status:'incomplete',output:[]}), 502],
    [async () => Response.json({status:'completed',output:[{type:'message',content:[{type:'refusal', refusal:'sensitive'}]}]}), 502],
    [async () => upstream([{sentenceId:'s1',notes:[note]}]), 502],
    [async () => upstream([{sentenceId:'s1',notes:[]},{sentenceId:'s1',notes:[]}]), 502],
  ];
  for (const [provider, expected] of cases) {
    let calls = 0;
    const result = await postAdvanced(request(body()), publicConfig, async () => { calls++; return provider(); }, yes);
    assert.equal(result.status, expected);
    assert.equal(calls, 1);
    assert.doesNotMatch(await result.text(), /sensitive|캠퍼스|credential/);
  }
});
