// Select privately from the Korean NGC 0.0.1 Parquet. Only aggregate metrics are printed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { analyze, defaultOptions } from '../src/lib/analysis.ts';
import { estimateAi } from '../src/server/ai-estimate.ts';

const source = process.argv[2];
if (!source) throw new Error('Pass the path to ko_KR.parquet.');
const site = new URL(
  process.env.BASE_URL || 'https://write-check-campus.vercel.app',
);
const extract = `
import duckdb, hashlib, json, sys
with open(sys.argv[1], "rb") as source:
    digest = hashlib.file_digest(source, "sha256").hexdigest()
if digest != "8128b83c300c0f9f128580f6a5f0aafadf9b87c4fb9a6fff7ad8c141be320332":
    raise SystemExit("Expected the NVIDIA NGC Korea Extended 0.0.1 Parquet.")
sql = """
SELECT region, age BETWEEN 19 AND 24 AS younger,
       arg_min(persona, md5(uuid || '|write-check-entry-v1')) AS body
FROM read_parquet(?)
WHERE region IS NOT NULL AND age >= 19 AND persona IS NOT NULL AND trim(persona) <> ''
GROUP BY region, younger ORDER BY region, younger
"""
rows = duckdb.connect().execute(sql, [sys.argv[1]]).fetchall()
print(json.dumps(rows, ensure_ascii=False))
`;
const sample = JSON.parse(
  execFileSync(
    'uv',
    [
      'run',
      '--python',
      '3.12',
      '--with',
      'duckdb==2.0.1',
      'python',
      '-c',
      extract,
      source,
    ],
    { encoding: 'utf8' },
  ),
);
const regions = new Set(sample.map(([region]) => region));
assert.equal(regions.size, 17);
assert.equal(sample.length, regions.size * 2);

const summary = {
  profiles: sample.length,
  regions: regions.size,
  age19to24: sample.filter(([, younger]) => younger).length,
  inference: { ready: 0, insufficient: 0 },
  runs: {},
  blockedSubmissions: 0,
  externalRequests: 0,
  visibleDrawings: 0,
};
const prefs = ['no-preference', 'reduce'];
const elapsed = Object.fromEntries(prefs.map((pref) => [pref, []]));
// Check the real deployed model's arithmetic on the same, unlabeled texts. No inference requests.
for (const [, , body] of sample) {
  const report = await estimateAi(analyze(body, defaultOptions()));
  if (report.status === 'ready') {
    assert.ok(
      report.analyzedChars > 0 && report.aiChars <= report.analyzedChars,
    );
    assert.equal(
      report.percent,
      Math.round((100 * report.aiChars) / report.analyzedChars),
    );
  } else assert.equal(report.status, 'insufficient');
  summary.inference[report.status]++;
}
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
});
let trial = 0;
try {
  for (const [mode, mobile] of [
    ['desktopKeyboard', false],
    ['mobileTap', true],
  ]) {
    for (const pref of prefs) {
      const ctx = await browser.newContext({
        locale: 'ko-KR',
        reducedMotion: pref,
        hasTouch: mobile,
        isMobile: mobile,
        serviceWorkers: 'block',
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1366, height: 900 },
      });
      const tally = mode + '/' + pref;
      summary.runs[tally] = 0;
      await ctx.route('**/*', (route) => {
        const request = route.request();
        if (!['HEAD', 'GET'].includes(request.method())) {
          summary.blockedSubmissions++;
          return route.abort();
        }
        if (new URL(request.url()).origin !== site.origin) {
          summary.externalRequests++;
          return route.abort();
        }
        return route.continue();
      });
      const page = await ctx.newPage();
      page.setDefaultTimeout(12000);
      for (const [i, [, , body]] of sample.entries()) {
        // Counterbalance age band and region. Device/motion are test conditions we assign.
        if ((Math.floor(i / 2) + (i % 2)) % 2 !== Number(mobile)) continue;
        trial++;
        await page.goto(site.origin, { waitUntil: 'networkidle' });
        const start = page.getByRole('link', {
          name: '과제 검사 시작',
          exact: true,
        });
        await start.evaluate((link) => {
          link.addEventListener(
            'click',
            () => {
              const m = (window.entryMeasurement = {
                start: performance.now(),
                arrived: null,
                drawing: false,
              });
              function frame() {
                const layer = document.querySelector('[data-start-transition]');
                const path = layer?.querySelector('path');
                if (path) {
                  const offset = Number.parseFloat(
                    getComputedStyle(path).strokeDashoffset,
                  );
                  if (
                    offset > 0 &&
                    offset < 1 &&
                    Number(getComputedStyle(layer).opacity) > 0
                  )
                    m.drawing = true;
                }
                if (
                  m.arrived === null &&
                  location.pathname === '/advanced/' &&
                  document.querySelector('textarea')
                ) {
                  m.arrived = performance.now() - m.start;
                }
                if (m.arrived === null || layer) requestAnimationFrame(frame);
              }
              requestAnimationFrame(frame);
            },
            { capture: true, once: true },
          );
        });
        if (mobile) await start.tap();
        else {
          await start.focus();
          await start.press('Enter');
        }
        await page.waitForFunction(
          () =>
            Number.isFinite(window.entryMeasurement?.arrived) &&
            !document.querySelector('[data-start-transition]'),
        );
        const metrics = await page.evaluate(() => window.entryMeasurement);
        assert.equal(
          metrics.drawing,
          pref === 'no-preference',
          'Unexpected motion state',
        );
        if (metrics.drawing) summary.visibleDrawings++;
        elapsed[pref].push(metrics.arrived);

        // Keep the browser offline for the entire lifetime of the source text in the page.
        await ctx.setOffline(true);
        const input = page.getByRole('textbox', { name: '본문', exact: true });
        await input.fill(body);
        assert.ok((await input.inputValue()) === body, 'Input changed');
        const characters = Array.from(body).length;
        await page.waitForFunction((n) => {
          const area = document.querySelector('textarea');
          const id = area?.getAttribute('aria-describedby')?.split(' ')[0];
          const counter =
            id && document.getElementById(id)?.querySelector('strong');
          return (
            counter && Number(counter.textContent.replaceAll(',', '')) === n
          );
        }, characters);
        await page.goto('about:blank');
        await ctx.setOffline(false);
        summary.runs[tally]++;
      }
      await ctx.close();
    }
  }
} catch {
  // Playwright error messages may include the value passed to fill(). Keep raw records private.
  throw new Error('Browser validation failed at trial ' + trial);
} finally {
  await browser.close();
}
assert.equal(trial, sample.length * 2);
assert.equal(summary.blockedSubmissions, 0);
assert.equal(summary.externalRequests, 0);
assert.equal(summary.visibleDrawings, sample.length);
summary.activationToEditorMs = {};
for (const pref of prefs) {
  const sorted = elapsed[pref].sort((a, b) => a - b);
  const percentile = (p) =>
    Math.round(sorted[Math.ceil(sorted.length * p) - 1]);
  summary.activationToEditorMs[pref] = {
    n: sorted.length,
    p50: percentile(0.5),
    p95: percentile(0.95),
  };
}
console.log(JSON.stringify(summary, null, 2));
