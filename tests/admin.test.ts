import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import test from 'node:test';
import {
  adminDashboard,
  adminDetail,
  adminLogin,
  adminLogout,
  type AdminServices,
} from '../src/server/admin.ts';

const source = 'https://write-check.example';
const username = 'admin';
const password = randomBytes(16).toString('hex');
const salt = randomBytes(16);
const passwordHash = [
  'scrypt',
  salt.toString('hex'),
  scryptSync(password, salt, 64).toString('hex'),
].join('$');
const id = '8d17fd4a-6e14-41a0-adf0-574e3416964c';
const testNow = Date.now();
const expires = new Date(testNow + 86400000).toISOString();
const token = 'isolated-test-database-token';
function setup(storedEstimate?: unknown) {
  const calls: string[] = [];
  const sessions = new Set<string>();
  let allow = true,
    now = testNow,
    outage = false;
  const deps: AdminServices = {
    now: () => now,
    config: () => ({
      url: 'https://supabase.example',
      publicKey: 'sb_publishable_dummy',
      dbToken: token,
      passwordHash,
      sessionSecret: 'a'.repeat(64),
    }),
    send: async (url, init) => {
      const method = String(url).split('/').at(-1)!;
      calls.push(method);
      assert.deepEqual(init?.headers, {
        apikey: 'sb_publishable_dummy',
        'Content-Type': 'application/json',
      });
      assert.equal(init?.cache, 'no-store');
      const args = JSON.parse(String(init?.body));
      assert.equal(args.p_token, token);
      assert.ok(!String(init?.body).includes(password));
      if (outage) throw Error('test outage');
      if (method === 'write_check_admin_attempt') {
        assert.match(args.p_actor, /^[0-9a-f]{64}$/);
        return Response.json(allow);
      }
      assert.match(args.p_session, /^[0-9a-f]{64}$/);
      if (method === 'write_check_admin_open_session') {
        sessions.add(args.p_session);
        return Response.json(true);
      }
      if (method === 'write_check_admin_close_session') {
        sessions.delete(args.p_session);
        return Response.json(true);
      }
      if (!sessions.has(args.p_session))
        return Response.json({ code: 'PT401' }, { status: 401 });
      if (method === 'write_check_dashboard')
        return Response.json({
          total: 2,
          basic: 1,
          gpt: 1,
          retained: 1,
          days: [],
          hours: [],
          fields: [],
          purposes: [],
          patterns: [],
          inputs: [],
          genres: [],
          signals: [],
          outcomes: [{ label: 'daily_limit', count: 1 }, { label: 'gpt', count: 1 }],
          access_log: [{ event_id: id, opened_at: expires, raw: 'hidden from list' }],
          recent: [
            {
              id,
              field: '기타',
              purpose: '기타',
              genre: '감상문',
              mode: 'basic',
              input_method: 'paste',
              sentence_count: 2,
              review_count: 1,
              has_content: true,
              created_at: expires,
              expires_at: expires,
              retain_consent: true,
              raw: 'hidden from list',
            },
            { retain_consent: false, raw: 'not included in list' },
          ],
          secret: 'hidden from list',
        });
      if (method === 'write_check_detail')
        return Response.json({
          id,
          text: '<script>원문</script>',
          expires_at: expires,
          report: { basic: { sentences: [], aiEstimate: storedEstimate } },
          delete_token: 'never return',
        });
      throw Error('unexpected RPC');
    },
  };
  return {
    deps,
    calls,
    setAllow: (v: boolean) => (allow = v),
    advance: () => (now += 3600001),
    fail: () => (outage = true),
  };
}
function req(
  method: string,
  path: string,
  data?: unknown,
  session?: string,
  origin = source,
) {
  return new Request(source + '/api/admin/' + path, {
    method,
    headers: {
      origin,
      'content-type': 'application/json',
      ...(session ? { cookie: session } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
}
async function signedIn(ctx: ReturnType<typeof setup>) {
  const response = await adminLogin(
    req('POST', 'session/', { username, password }),
    ctx.deps,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { username: 'admin' });
  const cookie = response.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=3600/);
  return cookie.split(';')[0];
}
test('admin login issues a signed private cookie only after throttling, scrypt verification and DB reservation', async () => {
  const ctx = setup();
  assert.equal(
    (
      await adminLogin(
        req(
          'POST',
          'session/',
          { username, password },
          undefined,
          'https://elsewhere.example',
        ),
        ctx.deps,
      )
    ).status,
    403,
  );
  assert.deepEqual(ctx.calls, []);
  ctx.setAllow(false);
  assert.equal(
    (
      await adminLogin(
        req('POST', 'session/', { username, password }),
        ctx.deps,
      )
    ).status,
    429,
  );
  ctx.setAllow(true);
  const denied = await adminLogin(
    req('POST', 'session/', { username: 'other', password }),
    ctx.deps,
  );
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get('set-cookie'), null);
  assert.equal(
    (
      await adminLogin(
        req('POST', 'session/', { username, password: 'wrong' }),
        ctx.deps,
      )
    ).status,
    401,
  );
  await signedIn(ctx);
  assert.equal(
    ctx.calls.filter((s) => s === 'write_check_admin_open_session').length,
    1,
  );
});
test('dashboard selects only consented metadata; detail, expiry and logout always enforce the live session', async () => {
  const ctx = setup();
  assert.equal(
    (await adminDashboard(req('GET', 'dashboard/'), ctx.deps)).status,
    401,
  );
  const cookie = await signedIn(ctx);
  const altered = cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0');
  assert.equal(
    (
      await adminDashboard(
        req('GET', 'dashboard/', undefined, altered),
        ctx.deps,
      )
    ).status,
    401,
  );
  const dashboard = await adminDashboard(
    req('GET', 'dashboard/?days=90', undefined, cookie),
    ctx.deps,
  );
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.headers.get('cache-control')!, /no-store/);
  const body = await dashboard.json();
  assert.equal(body.stats.recent.length, 1);
  assert.deepEqual(body.stats.outcomes, [{ label: 'daily_limit', count: 1 }, { label: 'gpt', count: 1 }]);
  assert.deepEqual(body.stats.access_log.map(Object.keys), [['event_id', 'opened_at']]);
  assert.doesNotMatch(
    JSON.stringify(body),
    /hidden from list|not included in list|isolated-test|sb_publishable/,
  );
  const detail = await adminDetail(
    req('GET', 'results/' + id + '/', undefined, cookie),
    id,
    ctx.deps,
  );
  assert.equal(detail.status, 200);
  const historicalDetail = await detail.json();
  assert.equal(historicalDetail.aiEstimate, undefined);
  assert.doesNotMatch(JSON.stringify(historicalDetail), /never return/);
  assert.equal(
    (
      await adminLogout(
        req(
          'DELETE',
          'session/',
          undefined,
          cookie,
          'https://elsewhere.example',
        ),
        ctx.deps,
      )
    ).status,
    403,
  );
  const logout = await adminLogout(
    req('DELETE', 'session/', undefined, cookie),
    ctx.deps,
  );
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal(
    (
      await adminDashboard(
        req('GET', 'dashboard/', undefined, cookie),
        ctx.deps,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await adminDetail(
        req('GET', 'results/' + id + '/', undefined, cookie),
        id,
        ctx.deps,
      )
    ).status,
    401,
  );
  const expired = await signedIn(ctx);
  ctx.advance();
  assert.equal(
    (
      await adminDashboard(
        req('GET', 'dashboard/', undefined, expired),
        ctx.deps,
      )
    ).status,
    401,
  );
});
test('unavailable DB fails closed without secret disclosure or a false logout success', async () => {
  const ctx = setup();
  const cookie = await signedIn(ctx);
  ctx.fail();
  const response = await adminLogout(
    req('DELETE', 'session/', undefined, cookie),
    ctx.deps,
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.doesNotMatch(await response.text(), /test outage|isolated-test/);
  assert.equal(
    (
      await adminLogin(
        req('POST', 'session/', { username, password }),
        ctx.deps,
      )
    ).status,
    503,
  );
});

test('same-protocol listener aliases match the browser Host while other origins remain denied', async () => {
  const ctx = setup();
  const request = (origin: string) =>
    new Request('http://localhost:4291/api/admin/session/', {
      method: 'POST',
      headers: {
        origin,
        host: '127.0.0.1:4291',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ username, password }),
    });
  assert.equal(
    (await adminLogin(request('https://127.0.0.1:4291'), ctx.deps)).status,
    403,
  );
  assert.equal(
    (await adminLogin(request('http://127.0.0.1:4291'), ctx.deps)).status,
    200,
  );
});

test('retained detail returns only the recorded AI estimate fields, including a measured zero', async () => {
  const estimate = {
    status: 'ready',
    percent: 0,
    aiChars: 0,
    analyzedChars: 180,
    eligibleChars: 200,
    units: 2,
    aiUnits: 0,
    version: 'model-test',
  };
  const ctx = setup({ ...estimate, internalDebug: 'never return' });
  const cookie = await signedIn(ctx);
  const response = await adminDetail(
    req('GET', 'results/' + id + '/', undefined, cookie),
    id,
    ctx.deps,
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).aiEstimate, estimate);
});
