import { PRIVATE_HEADERS } from './request-input.ts';

export function reportResponse(data: unknown) {
  // Vercel negotiates the final encoding with the browser. Return plain JSON
  // bytes so that its gzip/Brotli encoder is the only compression layer.
  const body = new Blob([JSON.stringify(data)]).stream();
  return new Response(body, {
    headers: { ...PRIVATE_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}
