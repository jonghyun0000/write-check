import { expect, test } from './browser';

test('소개에서 키보드로 바로 검사에 진입하고 뒤로 가면 소개가 다시 열린다', async ({
  page,
}) => {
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
  const start = page.getByRole('link', { name: '과제 검사 시작', exact: true });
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

  // Follow the actual tab order. Every first-time visitor can activate the primary action.
  for (
    let step = 0;
    step < 8 &&
    !(await start.evaluate((link) => link === document.activeElement));
    step++
  )
    await page.keyboard.press('Tab');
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
});

test('초기 스크립트 로딩 전에도 소개의 시작 링크로 검사 주소가 열린다', async ({
  page,
}) => {
  // A slow or unavailable hydration bundle must not hold the entrance behind a timer.
  await page.route('**/_next/static/**/*.js*', (route) => route.abort());
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const start = page.getByRole('link', { name: '과제 검사 시작', exact: true });
  await expect(start).toBeInViewport();
  await start.click();
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(
    page.getByRole('heading', { level: 1, name: /AI 사용률/ }),
  ).toBeVisible();
});
