import { MAX_CHARS } from '../lib/analysis.ts';
import type { Genre, Options } from '../lib/types.ts';
import { DocumentError } from './parsers/limits.ts';

export const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' };
const genres: ReadonlySet<string> = new Set<Genre>(['일반 과제', '보고서', '논문', '자기소개서', '감상문']);
const keys = ['quotes', 'references', 'cover', 'toc'] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseOptions(value: unknown): Options {
  const bad = () => new DocumentError(422, '문서 유형과 검사 제외 옵션을 확인해 주세요.');
  if (!isRecord(value) || typeof value.genre !== 'string' || !genres.has(value.genre) ||
      !isRecord(value.exclude) || !Array.isArray(value.includeParagraphs) || value.includeParagraphs.length > MAX_CHARS) throw bad();
  const flags = value.exclude;
  if (!keys.every(k => typeof flags[k] === 'boolean') ||
      !value.includeParagraphs.every(n => Number.isInteger(n) && n >= 0 && n < MAX_CHARS)) throw bad();
  return {
    genre: value.genre as Genre,
    exclude: { quotes: flags.quotes === true, references: flags.references === true, cover: flags.cover === true, toc: flags.toc === true },
    includeParagraphs: [...new Set<number>(value.includeParagraphs)],
  };
}

export function checkSource(request: Request) {
  const origin = request.headers.get('origin');
  if ((origin !== null && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new DocumentError(403, '같은 사이트의 검사 화면에서 요청해 주세요.');
  }
  if ((request.headers.get('content-encoding') ?? 'identity').trim().toLowerCase() !== 'identity') {
    throw new DocumentError(415, 'HTTP 본문 압축을 해제하여 다시 요청해 주세요.');
  }
}

export function mediaType(request: Request) {
  return request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
}

export async function readRequestBytes(request: Request, limit: number, tooLarge: string): Promise<Uint8Array> {
  const declared = request.headers.get('content-length');
  if (declared !== null && !/^\d+$/u.test(declared)) throw new DocumentError(400, '요청 크기를 확인해 주세요.');
  if (declared !== null && Number(declared) > limit) throw new DocumentError(413, tooLarge);
  if (!request.body) throw new DocumentError(400, '요청 본문이 없습니다.');

  const reader = request.body.getReader();
  // One growable buffer bounds memory even when a request arrives in many tiny chunks.
  let buffer = new Uint8Array(declared !== null ? Number(declared) : Math.min(limit, 32_768));
  let used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const required = used + value.byteLength;
      if (required > limit) {
        void reader.cancel().catch(() => {});
        throw new DocumentError(413, tooLarge);
      }
      if (required > buffer.length) {
        const expanded = new Uint8Array(Math.min(limit, Math.max(required, buffer.length * 2)));
        expanded.set(buffer.subarray(0, used));
        buffer = expanded;
      }
      buffer.set(value, used);
      used = required;
    }
  } catch (e) {
    if (e instanceof DocumentError) throw e;
    throw new DocumentError(400, '전송이 끝나지 않았습니다. 다시 시도해 주세요.');
  } finally { reader.releaseLock(); }
  if (declared !== null && Number(declared) !== used) throw new DocumentError(400, '전송된 본문 크기가 일치하지 않습니다.');
  return buffer.subarray(0, used);
}

export function inputError(error: unknown) {
  const known = error instanceof DocumentError;
  return Response.json({ error: known ? error.message : '문서를 처리하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' }, {
    status: known ? error.status : 500, headers: PRIVATE_HEADERS,
  });
}
