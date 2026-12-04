import { CompoundFile } from './parsers/compound.ts';
import { extractDoc, extractHwp } from './parsers/legacy.ts';
import { extractPackage } from './parsers/xml-office.ts';
import { DocumentError, invalid, MAX_FILE_BYTES, MAX_TEXT, oversized, protectedFile, TextOutput, type Extracted } from './parsers/limits.ts';
export { DocumentError, MAX_FILE_BYTES } from './parsers/limits.ts';

function plainText(b: Buffer): Extracted {
  const utf16 = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : '';
  if (!utf16 && b.includes(0)) invalid();
  let text: string;
  const warnings: string[] = [];
  try { text = new TextDecoder(utf16 || 'utf-8', { fatal: true }).decode(b); }
  catch {
    if (utf16) invalid();
    text = new TextDecoder('euc-kr', { fatal: true }).decode(b);
    warnings.push('한국어 구형 인코딩으로 읽었습니다. 글자가 올바른지 확인해 주세요.');
  }
  if (text.length > MAX_TEXT) oversized();
  if (/[\x00-\x08\x0e-\x1f]/u.test(text)) invalid();
  const out = new TextOutput();
  out.add(text);
  return { text: out.result(), warnings };
}

export async function extractDocument(bytes: Uint8Array, filename: string): Promise<Extracted> {
  if (!bytes.length) throw new DocumentError(422, '파일이 비어 있습니다.');
  if (bytes.byteLength > MAX_FILE_BYTES) throw new DocumentError(413, '4 MB 이하인 파일을 선택해 주세요.');
  const ext = filename.toLowerCase().match(/\.([a-z0-9]+)$/u)?.[1];
  if (!ext || !['txt','docx','hwpx','hwp','doc','pdf'].includes(ext)) throw new DocumentError(415, 'TXT, PDF, DOCX, DOC, HWP 또는 HWPX 파일을 선택해 주세요.');
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let result: Extracted;
  try {
    if (ext === 'txt') result = plainText(b);
    else if (ext === 'pdf') result = await (await import('./parsers/pdf.ts')).extractPdf(b);
    else if (ext === 'hwpx' || ext === 'docx') {
      if (b.toString('hex',0,8) === 'd0cf11e0a1b11ae1') {
        const file = new CompoundFile(b);
        if (file.has('EncryptedPackage') || file.has('EncryptionInfo')) protectedFile();
        invalid();
      }
      result = await extractPackage(b, ext);
    } else {
      if (b.toString('hex',0,8) !== 'd0cf11e0a1b11ae1') throw new DocumentError(415, ext === 'hwp' ?
        '이 HWP 형식을 읽을 수 없습니다. 한글에서 HWP 5 또는 HWPX로 다시 저장해 주세요.' :
        'Word 97–2003 바이너리 DOC 파일을 읽을 수 있습니다. 다른 형식은 DOCX로 다시 저장해 주세요.');
      const file = new CompoundFile(b);
      if (file.has('EncryptedPackage') || file.has('EncryptionInfo')) protectedFile();
      result = ext === 'hwp' ? extractHwp(file) : extractDoc(file);
    }
  } catch (e) {
    if (e instanceof DocumentError) throw e;
    return invalid();
  }
  if (!/[\p{L}\p{N}]/u.test(result.text)) throw new DocumentError(422, '추출한 본문에 검사할 글자가 없습니다. 텍스트가 있는 문서를 입력해 주세요.');
  return result;
}
