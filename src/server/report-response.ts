import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { PRIVATE_HEADERS } from './request-input.ts';

const compress = promisify(gzip);

function acceptsGzip(header: string | null) {
  let wildcard = false;
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [encoding, ...params] = part.trim().split(';');
    const quality = params.map((s) => s.trim()).find((s) => s.startsWith('q='));
    const allowed = !quality || Number(quality.slice(2)) > 0;
    if (encoding.trim() === 'gzip') return allowed;
    if (encoding.trim() === '*') wildcard = allowed;
  }
  return wildcard;
}

export async function reportResponse(request: Request, data: unknown) {
  const json = JSON.stringify(data);
  const headers = new Headers({
    ...PRIVATE_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    Vary: 'Accept-Encoding',
  });
  if (
    json.length >= 96_000 &&
    acceptsGzip(request.headers.get('accept-encoding'))
  ) {
    headers.set('Content-Encoding', 'gzip');
    return new Response(new Uint8Array(await compress(json)), { headers });
  }
  return new Response(json, { headers });
}
