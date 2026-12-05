import { DocumentError, MAX_FILE_BYTES } from '../../../server/documents.ts';
import {
  checkSource,
  inputError,
  mediaType,
  PRIVATE_HEADERS,
  readRequestBytes,
} from '../../../server/request-input.ts';
import {
  createWordDocument,
  reviseOfficeDocument,
  validateRevisionText,
  type RevisionFormat,
} from '../../../server/revisions.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const mime = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  hwpx: 'application/hwp+zip',
};

export async function POST(request: Request) {
  try {
    checkSource(request);
    if (mediaType(request) !== 'multipart/form-data')
      throw new DocumentError(415, '문서 저장 요청 형식을 확인해 주세요.');
    const bytes = await readRequestBytes(
      request,
      MAX_FILE_BYTES + 400_000,
      '파일과 수정 본문의 크기 제한을 초과했습니다.',
    );
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': request.headers.get('content-type')! },
      }).formData();
    } catch {
      throw new DocumentError(400, '문서 저장 요청을 읽을 수 없습니다.');
    }

    // HTML multipart encoders canonicalize line endings to CRLF in text fields.
    const textField = (key: string) => {
      const value = form.get(key);
      return typeof value === 'string' ? value.replace(/\r\n?/gu, '\n') : value;
    };
    const revised = textField('revisedText');
    validateRevisionText(revised);
    const mode = form.get('mode');
    let format: RevisionFormat = 'docx';
    let result: Buffer;
    if (mode === 'preserve') {
      const file = form.get('file');
      const original = textField('originalText');
      validateRevisionText(original);
      if (!(file instanceof File) || !file.size)
        throw new DocumentError(422, '수정할 원본 파일을 선택해 주세요.');
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (ext !== 'docx' && ext !== 'hwpx')
        throw new DocumentError(
          415,
          'DOCX와 HWPX 원본 서식을 지원합니다. 이 파일은 새 Word 문서로 저장해 주세요.',
        );
      format = ext;
      result = await reviseOfficeDocument(
        Buffer.from(await file.arrayBuffer()),
        format,
        original,
        revised,
      );
    } else if (mode === 'docx') {
      result = await createWordDocument(revised);
    } else {
      throw new DocumentError(422, '수정본의 저장 방식을 확인해 주세요.');
    }
    return new Response(new Uint8Array(result), {
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': mime[format],
        'Content-Disposition':
          'attachment; filename="write-check-revised.' + format + '"',
      },
    });
  } catch (error) {
    return inputError(error);
  }
}
