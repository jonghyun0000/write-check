import { expect, test, type Page } from './browser';

const startLink = (page: Page) =>
  page.getByRole('link', { name: '과제 검사 시작', exact: true });

async function trackEntryEffects(page: Page) {
  const shown: number[] = [];
  await page.exposeFunction('recordEntryEffect', () =>
    shown.push(shown.length + 1),
  );
  await page.addInitScript(() => {
    const observer = new MutationObserver((records) => {
      for (const { addedNodes } of records) {
        for (const node of addedNodes) {
          if (
            node instanceof Element &&
            (node.matches('[data-start-transition]') ||
              node.querySelector('[data-start-transition]'))
          ) {
            const browser = window as typeof window & {
              recordEntryEffect: () => Promise<void>;
            };
            void browser.recordEntryEffect();
          }
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  return shown;
}

function visibleDrawingFrame(page: Page) {
  return page.waitForFunction(
    () => {
      const layer = document.querySelector('[data-start-transition]');
      const path = layer?.querySelector('path[pathLength="1"]');
      if (!layer || !path) return false;
      const offset = Number.parseFloat(getComputedStyle(path).strokeDashoffset);
      const bounds = path.getBoundingClientRect();
      return (
        offset > 0 &&
        offset < 1 &&
        Number.parseFloat(getComputedStyle(layer).opacity) > 0 &&
        bounds.width > 0 &&
        bounds.height > 0 &&
        bounds.right > 0 &&
        bounds.left < innerWidth &&
        bounds.bottom > 0 &&
        bounds.top < innerHeight
      );
    },
    undefined,
    { polling: 'raf', timeout: 6000 },
  );
}

test('소개에서 키보드로 바로 검사에 진입하고 뒤로 가면 소개가 다시 열린다', async ({
  page,
  browserName,
}) => {
  const effects = await trackEntryEffects(page);
  const submissions: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === 'POST' &&
      /^\/api\/(?:advanced|check|import)\/$/.test(path)
    )
      submissions.push(path);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const start = startLink(page);
  await expect(start).toBeInViewport();
  await expect(start).toHaveAttribute('href', '/advanced/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '본문', exact: true }),
  ).toHaveCount(0);
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const ongoingMotion = await page.evaluate(
    () =>
      document.getAnimations().filter((animation) => {
        const timing = animation.effect?.getComputedTiming();
        return (
          animation.playState === 'running' && Number(timing?.endTime) > 250
        );
      }).length,
  );
  expect(ongoingMotion).toBe(0);

  // macOS WebKit uses Option-Tab to include links when Full Keyboard Access is off.
  const tabKey =
    browserName === 'webkit' && process.platform === 'darwin'
      ? 'Alt+Tab'
      : 'Tab';
  for (
    let step = 0;
    step < 8 &&
    !(await start.evaluate((link) => link === document.activeElement));
    step++
  )
    await page.keyboard.press(tabKey);
  await expect(start).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /AI 사용률/ }),
  ).toBeInViewport();
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await expect(editor).toBeInViewport();
  // Verify the settled arrival position after the App Router restores focus.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(
    page.getByRole('button', { name: '파일 선택', exact: true }),
  ).toBeInViewport();
  const draft =
    '도서관 이용 경험에 관해 세 학기 동안 조사한 내용을 정리했다. '.repeat(80);
  await editor.fill(draft);
  await expect(editor).toHaveValue(draft);
  expect(submissions).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(start).toBeInViewport();
  const explanation = page
    .locator('details')
    .filter({ hasText: 'AI 사용률이란?' });
  await explanation.locator('summary').click();
  await expect(explanation.getByText(/실제 AI 사용 여부나 표절/)).toBeVisible();
  expect(submissions).toEqual([]);
  expect(effects).toHaveLength(0);
});

test('초기 스크립트 로딩 전에도 소개의 시작 링크로 검사 주소가 열린다', async ({
  page,
}) => {
  // A slow or unavailable hydration bundle must not hold the entrance behind a timer.
  await page.route('**/_next/static/**/*.js*', (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const start = startLink(page);
  await expect(start).toBeInViewport();
  await start.click();
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /AI 사용률/ }),
  ).toBeVisible();
});

test('누르면 체크가 그려지고 연속 클릭은 한 번만 이동하며 뒤로 온 뒤 Enter로 다시 실행된다', async ({
  page,
}) => {
  const effects = await trackEntryEffects(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const link = startLink(page);
  const original = page.url();
  await expect(link).toBeInViewport();
  const historyBefore = await page.evaluate(() => history.length);
  await Promise.all([visibleDrawingFrame(page), link.dblclick({ delay: 30 })]);
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(page.locator('[data-start-transition]')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 1, name: /AI 사용률/ }),
  ).toBeInViewport();
  expect(effects).toHaveLength(1);
  expect(await page.evaluate(() => history.length)).toBe(historyBefore + 1);
  await page.goBack();
  await expect(page).toHaveURL(original);
  await expect(page.locator('[data-start-transition]')).toHaveCount(0);
  await link.focus();
  await Promise.all([visibleDrawingFrame(page), page.keyboard.press('Enter')]);
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(page.locator('[data-start-transition]')).toHaveCount(0);
  expect(effects).toHaveLength(2);
});

test('새 탭으로 검사 화면을 열어도 기존 소개 화면에는 전환 효과가 생기지 않는다', async ({
  page,
  context,
}) => {
  const effects = await trackEntryEffects(page);
  await page.goto('/');
  const original = page.url();
  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    startLink(page).click({ modifiers: ['ControlOrMeta'] }),
  ]);
  try {
    await expect(tab).toHaveURL(/\/advanced\/$/);
    await expect(
      tab.getByRole('heading', { level: 1, name: /AI 사용률/ }),
    ).toBeVisible();
    await expect(page).toHaveURL(original);
    await expect(page.locator('[data-start-transition]')).toHaveCount(0);
    expect(effects).toHaveLength(0);
  } finally {
    await tab.close();
  }
});
