import { parseCollection, recordCheck } from '../../../server/collection.ts';
import { reportResponse } from '../../../server/report-response.ts';
import { estimateAi } from '../../../server/ai-estimate.ts';
import { analyze, countCharacters, MAX_CHARS } from '../../../lib/analysis.ts';
import { DocumentError } from '../../../server/parsers/limits.ts';
import { checkSource, inputError, isRecord, mediaType, parseOptions, readRequestBytes } from '../../../server/request-input.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const REQUEST_BYTES = 384 * 1024;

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
    if (data.recoveringGpt === true) context.fallbackCode = 'transport';
    const report = analyze(data.text, options);
    report.aiEstimate = await estimateAi(report);
    const collection = await recordCheck(context, report);
    return await reportResponse(request, { report, collection });
  } catch (e) { return inputError(e); }
}
