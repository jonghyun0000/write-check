import { parseCollection, recordCheck } from '../../../server/collection.ts';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { estimateAi } from '../../../server/ai-estimate.ts';
import { analyze, countCharacters, MAX_CHARS } from '../../../lib/analysis.ts';
import { DocumentError } from '../../../server/parsers/limits.ts';
import { checkSource, inputError, isRecord, mediaType, parseOptions, PRIVATE_HEADERS, readRequestBytes } from '../../../server/request-input.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const compress = promisify(gzip);
const REQUEST_BYTES = 384 * 1024;

function acceptsGzip(header: string | null) {
  let wildcard = false;
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [encoding, ...params] = part.trim().split(';');
    const quality = params.map(s => s.trim()).find(s => s.startsWith('q='));
    const allowed = !quality || Number(quality.slice(2)) > 0;
    if (encoding.trim() === 'gzip') return allowed;
    if (encoding.trim() === '*') wildcard = allowed;
  }
  return wildcard;
}

export async function POST(request: Request) {
  try {
    checkSource(request);
    if (mediaType(request) !== 'application/json') throw new DocumentError(415, 'JSON 형식으로 요청해 주세요.');
    const bytes = await readRequestBytes(request, REQUEST_BYTES, '검사 요청이 너무 큽니다. 본문과 옵션을 확인해 주세요.');
    let data: unknown;
    try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw new DocumentError(400, 'UTF-8 JSON 본문을 확인해 주세요.'); }
    if (!isRecord(data) || typeof data.text !== 'string' || !data.text.trim()) throw new DocumentError(422, '검사할 글을 입력해 주세요.');
    if (countCharacters(data.text) > MAX_CHARS) throw new DocumentError(413, '20,000자 이하로 입력해 주세요.');
    const options = parseOptions(data.options);
    const context = parseCollection(data.collection);
    const report = analyze(data.text, options);
    report.aiEstimate = await estimateAi(report);
    const collection = await recordCheck(context, report);
    const json = JSON.stringify({ report, collection });
    const headers = new Headers({ ...PRIVATE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' });
    if (json.length >= 96_000 && acceptsGzip(request.headers.get('accept-encoding'))) {
      headers.set('Content-Encoding', 'gzip');
      return new Response(new Uint8Array(await compress(json)), { headers });
    }
    return new Response(json, { headers });
  } catch (e) { return inputError(e); }
}
