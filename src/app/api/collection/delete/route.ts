import { collectionRpc, deletionTokenFormat, tokenDigest } from '../../../../server/collection.ts';
import { DocumentError } from '../../../../server/parsers/limits.ts';
import { checkSource, inputError, isRecord, mediaType, PRIVATE_HEADERS, readRequestBytes } from '../../../../server/request-input.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    checkSource(request);
    if (mediaType(request) !== 'application/json') throw new DocumentError(415, 'JSON 형식으로 요청해 주세요.');
    const bytes = await readRequestBytes(request, 512, '삭제 요청의 크기를 확인해 주세요.');
    let input: unknown;
    try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new DocumentError(400, '삭제 요청 형식을 확인해 주세요.'); }
    if (!isRecord(input) || typeof input.token !== 'string' || !deletionTokenFormat.test(input.token)) throw new DocumentError(422, '삭제 키 형식을 확인해 주세요.');
    try { await collectionRpc('write_check_withdraw', { p_delete_hash: tokenDigest(input.token) }); }
    catch { throw new DocumentError(503, '지금은 보관 철회를 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.'); }
    return Response.json({ deleted: true }, { headers: PRIVATE_HEADERS });
  } catch (error) { return inputError(error); }
}
