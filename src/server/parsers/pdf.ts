import { getDocumentProxy } from 'unpdf';
import { DocumentError, invalid, oversized, TextOutput, type Extracted } from './limits.ts';

export async function extractPdf(bytes: Buffer): Promise<Extracted> {
  if (!bytes.subarray(0,1024).includes('%PDF-')) invalid();
  const out = new TextOutput();
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    useWorkerFetch: false, useWasm: false, useSystemFonts: false, disableFontFace: true,
    isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: 1_000_000,
    stopAtErrors: true, enableXfa: false, verbosity: 0,
  }).catch(error => {
    if (error?.name === 'PasswordException') throw new DocumentError(422, '이 PDF를 열려면 암호가 필요합니다. 문서 소유자에게 열람 가능한 사본을 요청해 주세요.');
    return invalid();
  });
  let emptyPages = 0, items = 0;
  try {
    const permissions = await pdf.getPermissions();
    if (permissions && !permissions.has(16)) throw new DocumentError(422, '이 PDF는 텍스트 복사를 제한해 본문을 추출할 수 없습니다. 문서 소유자에게 복사가 허용된 사본을 요청해 주세요.');
    if (pdf.numPages > 200) oversized();
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const reader = page.streamTextContent().getReader();
      let seen = false;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          for (const item of chunk.value.items) {
            if (++items > 150_000) oversized();
            if (!('str' in item)) continue;
            if (item.str.trim()) seen = true;
            out.add(item.str);
            if (item.hasEOL) out.add('\n');
          }
        }
      } finally { reader.releaseLock(); page.cleanup(); }
      if (!seen) emptyPages++;
      out.add('\n\n');
    }
    if (emptyPages === pdf.numPages) throw new DocumentError(422, 'PDF에 선택할 수 있는 본문 텍스트가 없습니다. 스캔본은 OCR 처리한 뒤 올리거나 텍스트를 붙여 넣어 주세요.');
    const warnings = ['PDF 텍스트의 읽기 순서를 확인해 주세요. 단·표·수식·이미지 배치는 달라질 수 있습니다.'];
    if (emptyPages) warnings.push(emptyPages + '쪽에서 텍스트를 찾지 못했습니다. 스캔된 쪽은 OCR이 필요할 수 있습니다.');
    return { text: out.result(), warnings };
  } finally { await pdf.loadingTask.destroy(); }
}
