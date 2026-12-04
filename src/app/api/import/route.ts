import { extractDocument, DocumentError, MAX_FILE_BYTES } from '../../../server/documents.ts';
import { checkSource, inputError, mediaType, PRIVATE_HEADERS, readRequestBytes } from '../../../server/request-input.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const extensions = new Set(['pdf', 'doc', 'docx', 'hwp', 'hwpx', 'txt']);

export async function POST(request: Request) {
  try {
    checkSource(request);
    const extension = request.headers.get('x-document-extension')?.toLowerCase();
    if (!extension || !extensions.has(extension)) throw new DocumentError(415, '지원하는 문서 확장자를 지정해 주세요.');
    const type = mediaType(request);
    if (type?.startsWith('multipart/') || type === 'application/json' || type === 'application/x-www-form-urlencoded') {
      throw new DocumentError(415, '파일 자체를 요청 본문에 담아 주세요.');
    }
    const bytes = await readRequestBytes(request, MAX_FILE_BYTES, '4 MB 이하인 파일을 선택해 주세요.');
    const result = await extractDocument(bytes, 'document.' + extension);
    return Response.json(result, { headers: PRIVATE_HEADERS });
  } catch (e) { return inputError(e); }
}
