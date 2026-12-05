export const MAX_FILE_BYTES = 4_000_000;
export const MAX_EXPANDED = 24 * 1024 * 1024;
export const MAX_PART = 8 * 1024 * 1024;
export const MAX_TEXT = 300_000;
export class DocumentError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DocumentError';
    this.status = status;
  }
}
export function invalid(): never {
  throw new DocumentError(422, '문서 구조를 읽을 수 없습니다. 원래 프로그램에서 문서를 다시 저장해 주세요.');
}
export function protectedFile(): never {
  throw new DocumentError(422, '암호나 배포 보호가 설정된 문서입니다. 권한이 있다면 보호를 해제한 사본을 올려 주세요.');
}
export function oversized(): never {
  throw new DocumentError(413, '문서를 풀었을 때 처리할 수 있는 크기를 넘습니다. 필요한 부분을 별도 문서로 저장해 주세요.');
}
export class TextOutput {
  private chunks: string[] = [];
  private length = 0;
  add(text: string) {
    if (!text) return;
    this.length += text.length;
    if (this.length > MAX_TEXT) oversized();
    this.chunks.push(text);
  }
  get size() { return this.length; }
  raw() { return this.chunks.join(''); }
  result() {
    return this.raw().replace(/\r\n?/gu, '\n').replace(/[\x00-\x08\x0e-\x1f\x7f]/gu, '')
      .replace(/[\x0b\x0c\u2028\u2029]/gu, '\n').replace(/(?<![ \t])[ \t]+\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
  }
}
export type Extracted = { text: string; warnings: string[] };
