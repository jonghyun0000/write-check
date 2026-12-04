import { test, expect } from './browser';

test('선택한 목적과 분야, 검사마다 새로 받는 보관 동의와 삭제 코드', async ({
  page,
}) => {
  await page.goto('/basic/');
  const checks: { purpose: string; field: string; retainContent: boolean }[] =
    [];
  let token: string | undefined;
  await page.route('**/api/check/', async (route) => {
    const body = route.request().postDataJSON();
    checks.push(body.collection);
    if (body.collection.retainContent) token = body.collection.deletionToken;
    const res = await route.fetch({
      postData: { ...body, collection: { skip: true } },
    });
    const { report } = await res.json();
    await route.fulfill({
      json: {
        report,
        collection: {
          statistics: 'recorded',
          retention: body.collection.retainContent ? 'saved' : 'not_requested',
          deletionToken: token,
          expiresAt: '2027-01-01T00:00:00Z',
        },
      },
    });
  });
  await page.getByText('과제 분야와 검사 목적 (선택)').click();
  await page
    .getByLabel('과제 분야 (선택)', { exact: true })
    .selectOption('공학');
  await page
    .getByLabel('검사 목적', { exact: true })
    .selectOption('인용·표절 우려');
  await page
    .getByRole('textbox', { name: '본문', exact: true })
    .fill('도서관에서 측정한 습도와 창문 개방 시간을 비교했다.');
  const consent = page.getByRole('checkbox', { name: /이번 점검 결과의 보관/ });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole('button', { name: '문장 점검하기' }).click();
  await expect(
    page.getByRole('textbox', { name: '결과 삭제 코드' }),
  ).toHaveValue(/^[A-Za-z0-9_-]{43}$/);
  expect(
    await page.getByRole('textbox', { name: '결과 삭제 코드' }).inputValue(),
  ).toBe(token);
  await page.getByRole('button', { name: '글 수정하기' }).click();
  await expect(consent).not.toBeChecked();
  await page.getByRole('button', { name: '문장 점검하기' }).click();
  await expect(
    page.getByRole('heading', { name: '검사 결과', exact: true }),
  ).toBeVisible();
  expect(checks.map((x) => [x.field, x.purpose, x.retainContent])).toEqual([
    ['공학', '인용·표절 우려', true],
    ['공학', '인용·표절 우려', false],
  ]);
  await expect(
    page.getByRole('textbox', { name: '결과 삭제 코드' }),
  ).toHaveCount(0);
});

test('비로그인 방문자는 관리자 통계와 보관 결과에 접근할 수 없음', async ({
  page,
  request,
}) => {
  await page.goto('/admin/');
  await expect(page.locator('input[type=password]')).toBeVisible();
  for (const path of [
    '/api/admin/dashboard/?days=30',
    '/api/admin/results/91365429-810c-4f80-8c63-abdb2353cc45/',
  ]) {
    const res = await request.get(path);
    expect(res.status()).toBe(401);
    expect(res.headers()['cache-control']).toContain('no-store');
  }
});
