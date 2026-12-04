import assert from 'node:assert/strict';
import test from 'node:test';
import { quotaConfigured, reserveAdvancedCall } from '../src/server/advanced-quota.ts';
import { postAdvanced } from '../src/server/advanced.ts';
import { defaultOptions } from '../src/lib/analysis.ts';

const day = Date.parse('2026-12-05T03:00:00Z');
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function sharedStore() {
  const counters = new Map<string, number>();
  const store = {
    async read(path: string) {
      await tick();
      const value = counters.get(path);
      return value === undefined ? null : { used: value, etag: 'etag-' + value };
    },
    async initialize(path: string) {
      await tick();
      if (counters.has(path)) throw Error('Duplicate');
      counters.set(path, 0);
    },
    async increment(path: string, snapshot: {used: number; etag: string}) {
      await tick();
      const value = counters.get(path);
      if (value === undefined || snapshot.etag !== 'etag-' + value) return false;
      counters.set(path, value + 1);
      return true;
    },
  };
  return { counters, store };
}

test('parallel API instances can spend exactly twenty shared reservations per KST date', async () => {
  const { counters, store } = sharedStore();
  const responses = await Promise.all(Array.from({length: 65}, () => reserveAdvancedCall(store, () => day)));
  assert.equal(responses.filter(Boolean).length, 20);
  assert.equal(responses.filter(v => !v).length, 45);
  assert.equal(await reserveAdvancedCall(store, () => day), false);
  assert.deepEqual([...counters], [['write-check/advanced-quota/2026-12-05.txt', 20]]);
  assert.equal(await reserveAdvancedCall(store, () => Date.parse('2026-12-05T15:00:00Z')), true);
  assert.equal(counters.get('write-check/advanced-quota/2026-12-06.txt'), 1);
});

test('a reservation crossing midnight consumes a slot on the day the provider may actually be called', async () => {
  const { counters, store } = sharedStore();
  let timestamp = Date.parse('2026-12-05T14:59:59.999Z');
  const reserve = {
    ...store,
    async increment(path: string, snapshot: { used: number; etag: string }) {
      const committed = await store.increment(path, snapshot);
      timestamp = Date.parse('2026-12-05T15:00:00.000Z');
      return committed;
    },
  };
  assert.equal(await reserveAdvancedCall(reserve, () => timestamp), true);
  assert.deepEqual([...counters.values()], [1, 1]);
});

test('unconfirmed writes, malformed counters, authorization failures and continued conflicts do not grant a call', async () => {
  const { store } = sharedStore();
  for (const used of [-1, 1.5, 21, NaN]) {
    await assert.rejects(reserveAdvancedCall({ ...store, read: async () => ({ used, etag: 'tag' }) }, () => day));
  }
  await assert.rejects(reserveAdvancedCall({ ...store, read: async () => ({ used: 0, etag: '' }) }, () => day));
  await assert.rejects(reserveAdvancedCall({ ...store, initialize: async () => { throw Error('Unauthorized'); } }, () => day));
  await assert.rejects(reserveAdvancedCall({ ...store, increment: async () => false }, () => day));
  await assert.rejects(reserveAdvancedCall({ ...store, increment: async () => { throw Error('Lost acknowledgement'); } }, () => day));
  assert.equal(quotaConfigured({}), false);
  assert.equal(quotaConfigured({ BLOB_READ_WRITE_TOKEN: 'test' }), true);
  assert.equal(quotaConfigured({ BLOB_STORE_ID: 'store' }), false);
  assert.equal(quotaConfigured({ BLOB_STORE_ID: 'store', VERCEL_OIDC_TOKEN: 'test' }), true);
});

test('API issues twenty provider calls then responds 429 under simultaneous anonymous requests', async () => {
  const { store } = sharedStore();
  let providerCalls = 0;
  const provider = async () => {
    providerCalls++;
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({reviews:[{sentenceId:'s1',notes:[]}]})}]}]});
  };
  const calls = await Promise.all(Array.from({length: 32}, async () => {
    const request = new Request('https://example.test/api/advanced', {method:'POST',headers:{origin:'https://example.test','content-type':'application/json'},
      body: JSON.stringify({text:'내가 읽은 책을 소개한다.', consent:true, options:defaultOptions()})});
    return postAdvanced(request, {apiKey:'unit-test', quotaReady:true}, provider, () => reserveAdvancedCall(store, () => day));
  }));
  assert.equal(providerCalls, 20);
  assert.equal(calls.filter(r => r.status === 200).length, 20);
  assert.equal(calls.filter(r => r.status === 429).length, 12);
});
