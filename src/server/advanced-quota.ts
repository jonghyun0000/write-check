import { BlobPreconditionFailedError, get, put } from '@vercel/blob';

import { ADVANCED_LIMITS } from './advanced-scope.ts';

const DAILY_CALLS = ADVANCED_LIMITS.dailyCalls;
const koreanDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
});

interface Counter {
  used: number;
  etag: string;
}

interface QuotaStore {
  read(path: string, signal: AbortSignal): Promise<Counter | null>;
  initialize(path: string, signal: AbortSignal): Promise<void>;
  increment(path: string, snapshot: Counter, signal: AbortSignal): Promise<boolean>;
}

// Every deployment of this service uses the same daily blob in the connected private store.
const privateStore: QuotaStore = {
  async read(path, signal) {
    const result = await get(path, { access: 'private', useCache: false, abortSignal: signal });
    if (!result) return null;
    if (result.statusCode !== 200 || result.blob.pathname !== path || result.blob.size > 2 || !result.blob.etag) {
      throw Error('Unreadable daily quota');
    }
    const raw = await new Response(result.stream).text();
    if (!/^(?:[0-9]|1[0-9]|20)$/u.test(raw)) throw Error('Invalid daily quota');
    return { used: Number(raw), etag: result.blob.etag };
  },
  async initialize(path, signal) {
    await put(path, '0', {
      access: 'private', addRandomSuffix: false, allowOverwrite: false,
      contentType: 'text/plain', abortSignal: signal,
    });
  },
  async increment(path, snapshot, signal) {
    try {
      await put(path, String(snapshot.used + 1), {
        access: 'private', addRandomSuffix: false, allowOverwrite: true, ifMatch: snapshot.etag,
        contentType: 'text/plain', abortSignal: signal,
      });
      return true;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) return false;
      throw error;
    }
  },
};

export function quotaConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.BLOB_READ_WRITE_TOKEN?.trim() ||
    (env.BLOB_STORE_ID?.trim() && (env.VERCEL_OIDC_TOKEN?.trim() || env.VERCEL === '1')));
}

export async function reserveAdvancedCall(store: QuotaStore = privateStore, now: () => number = Date.now): Promise<boolean> {
  const signal = AbortSignal.timeout(7_000);
  // A valid counter only advances twenty times. Extra passes cover initialization and a midnight rollover.
  for (let attempt = 0; attempt < DAILY_CALLS + 4; attempt++) {
    signal.throwIfAborted();
    const day = koreanDate.format(now());
    const path = 'write-check/advanced-quota/' + day + '.txt';
    let snapshot = await store.read(path, signal);
    if (!snapshot) {
      // Initialization never grants a call. A simultaneous creator or an ambiguous acknowledgement
      // can only be recovered by reading a valid counter and spending through the ETag below.
      try { await store.initialize(path, signal); }
      catch { /* Check for a concurrent initial creation. */ }
      snapshot = await store.read(path, signal);
      if (!snapshot) throw Error('Daily quota could not be initialized');
    }
    if (!snapshot.etag || !Number.isInteger(snapshot.used) || snapshot.used < 0 || snapshot.used > DAILY_CALLS) {
      throw Error('Invalid daily quota');
    }
    if (snapshot.used === DAILY_CALLS) {
      if (day === koreanDate.format(now())) return false;
      continue;
    }
    const committed = await store.increment(path, snapshot, signal);
    if (committed && day === koreanDate.format(now())) return true;
  }
  throw Error('Daily quota reservation not confirmed');
}
