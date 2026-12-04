// Forward only top-level workspace navigations. Leave documents, APIs and all other requests to the browser.
self.addEventListener('install', (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (
    request.method !== 'GET' ||
    request.mode !== 'navigate' ||
    request.destination !== 'document'
  )
    return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    !['/', '/advanced', '/advanced/', '/basic', '/basic/'].includes(url.pathname)
  )
    return;
  event.respondWith(
    fetch(request, { cache: 'no-store' }).catch(
      () =>
        new Response(
          `<!doctype html><html lang="ko"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>오프라인 | WRITE CHECK</title>
    <style>body{margin:0;background:#f6f8fb;color:#132c47;font:1rem/1.65 system-ui,sans-serif}main{max-width:30rem;margin:12vh auto;padding:1.5rem}strong{color:#2254da}h1{font-size:1.5rem}a{display:inline-block;padding:.55rem 1rem;border-radius:.5rem;background:#2254da;color:white;text-decoration:none}a:focus-visible{outline:3px solid #132c47;outline-offset:3px}</style></head>
    <body><main><strong>WRITE CHECK</strong><h1>인터넷 연결을 확인해 주세요</h1><p>문장을 점검하려면 인터넷 연결이 필요합니다. 연결한 뒤 다시 시도해 주세요.</p><a href="">다시 시도</a></main></body></html>`,
          {
            status: 503,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'Content-Security-Policy':
                "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
            },
          },
        ),
    ),
  );
});
