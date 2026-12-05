import type { FileMethod } from './collection-ui';

export interface FileContents {
  text: string;
  warnings: string[];
}

export interface SelectedDocument {
  file: File;
  preview?: FileContents;
}

export interface SourceDocument extends FileContents {
  file: File;
}

export function fileMethod(file: File): FileMethod {
  return file.name
    .slice(file.name.lastIndexOf('.') + 1)
    .toLowerCase() as FileMethod;
}

export async function readDocumentFile(
  file: File,
  signal: AbortSignal,
): Promise<FileContents> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 35_000);
  try {
    const response = await fetch('/api/import/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-document-extension': fileMethod(file),
      },
      body: file,
      signal: controller.signal,
      cache: 'no-store',
    });
    const data = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        typeof data?.error === 'string'
          ? data.error
          : '파일 본문을 읽지 못했습니다. 다시 시도해 주세요.',
      );
    if (typeof data?.text !== 'string' || !data.text.trim())
      throw new Error(
        '읽을 수 있는 본문이 없습니다. 텍스트가 있는 문서를 선택해 주세요.',
      );
    return {
      text: data.text,
      warnings: Array.isArray(data.warnings)
        ? data.warnings.filter((v: unknown) => typeof v === 'string')
        : [],
    };
  } catch (error) {
    if (controller.signal.aborted && !signal.aborted)
      throw new Error(
        '파일 추출 응답이 늦어 중단했습니다. 입력하던 글은 그대로입니다. 같은 파일로 다시 시도할 수 있습니다.',
      );
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
