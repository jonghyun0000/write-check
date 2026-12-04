import { expect, test, type Page } from './browser';

const phrase = '점심시간에는 창가 좌석부터 빠르게 채워졌다';
const draftValue =
  '📝 직접 관찰한 결과, ' +
  phrase +
  '고 기록했다. 다음에는 좌석 수도 기록한다.';
const referenceValue = '관찰 일지\n' + phrase + '. 자료 식별자 LectureProbeA7.';
const draftBox = (page: Page) =>
  page.getByRole('textbox', { name: '내 과제 본문' });
const referenceBox = (page: Page) =>
  page.getByRole('textbox', { name: '비교할 참고자료' });
const compare = (page: Page) =>
  page.getByRole('button', { name: '일치 구절 찾기' });
const result = (page: Page) =>
  page.getByRole('region', { name: '참고자료 대조 결과' });
const edit = (page: Page) =>
  page.getByRole('button', { name: '과제에서 이 구절 수정하기' });

function watchReferenceRequests(page: Page) {
  const sent: string[] = [];
  page.on('request', (request) => {
    const content = [
      request.url(),
      request.postData(),
      JSON.stringify(request.headers()),
    ].join(' ');
    if (content.includes('LectureProbeA7')) sent.push(request.method());
  });
  return sent;
}

test('홈에서 여는 자료 대조는 네트워크 연결 없이 원문 대조·수정·재대조가 가능하다', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: '과제와 참고자료 대조' }).click();
  await expect(
    page.getByRole('link', { name: '자료 대조', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: '예시로 체험' }).click();
  await expect(referenceBox(page)).toHaveValue(/관찰 기록/);

  const leaks = watchReferenceRequests(page);
  const calls: string[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname.startsWith('/api/') ||
      request.method() === 'POST'
    )
      calls.push(request.url());
  });
  await context.setOffline(true);
  try {
    await draftBox(page).fill(draftValue);
    await referenceBox(page).fill(referenceValue);
    await compare(page).click();
    const quotes = result(page).locator('blockquote mark');
    await expect(quotes).toHaveCount(2);
    await expect(quotes.nth(0)).toHaveText(phrase);
    await expect(quotes.nth(1)).toHaveText(phrase);
    await expect(result(page)).toContainText('2행');
    const count = (text: string) =>
      [...text].filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
    await expect(result(page)).toContainText(
      count(draftValue) + '자 중 ' + count(phrase) + '자 일치',
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await edit(page).click();
    await expect(draftBox(page)).toBeFocused();
    expect(
      await draftBox(page).evaluate((el: HTMLTextAreaElement) =>
        el.value.slice(el.selectionStart, el.selectionEnd),
      ),
    ).toBe(phrase);
    await page.keyboard.insertText('좌석별 이용 시간의 차이가 컸다');
    await expect(result(page)).toHaveCount(0);
    await compare(page).click();
    await expect(result(page)).toContainText('0%');
    await expect(result(page).locator('mark')).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, document.cookie]),
      ),
    ).not.toContain('LectureProbeA7');
    expect(leaks).toEqual([]);
    expect(calls).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
  await page.reload();
  await expect(draftBox(page)).toHaveValue('');
  await expect(referenceBox(page)).toHaveValue('');
});

test('과제 검사 결과에서 참고자료를 대조하고 수정한 뒤 자료를 유지하며 새 검사에서는 지운다', async ({
  page,
}) => {
  await page.goto('/basic/');
  const leaks = watchReferenceRequests(page);
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  const submit = page.getByRole('button', {
    name: '문장 점검하기',
    exact: true,
  });
  const open = page.getByRole('button', {
    name: '내 자료와 대조하기',
    exact: true,
  });
  await editor.fill(draftValue);
  await submit.click();
  await open.click();
  await referenceBox(page).fill(referenceValue);
  await compare(page).click();
  await expect(result(page).locator('blockquote mark').first()).toHaveText(
    phrase,
  );
  await edit(page).click();
  await expect(editor).toBeFocused();
  expect(
    await editor.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe(phrase);
  await page.keyboard.insertText('창 가까이 있는 책상이 인기였다');
  await submit.click();
  await expect(referenceBox(page)).toHaveValue(referenceValue);
  await compare(page).click();
  await expect(result(page)).toContainText('0%');
  await page.getByRole('button', { name: '새 검사 시작' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: '모두 지우기' })
    .click();
  await editor.fill('다음 과제에서는 수업 토론에 참여한 경험을 기록했다.');
  await submit.click();
  await open.click();
  await expect(referenceBox(page)).toHaveValue('');
  expect(leaks).toEqual([]);
});

test('범위를 넘은 글과 숫자·글자가 부족한 자료는 입력을 보존한 채 안내한다', async ({
  page,
}) => {
  await page.goto('/compare/');
  await draftBox(page).fill('가'.repeat(20_001));
  await referenceBox(page).fill(phrase);
  await compare(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    '20,000',
  );
  await expect(result(page)).toHaveCount(0);
  await draftBox(page).fill(draftValue);
  await referenceBox(page).fill('⭐'.repeat(12));
  await compare(page).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('12자');
  await expect(referenceBox(page)).toBeFocused();
  await expect(referenceBox(page)).toHaveValue('⭐'.repeat(12));
  await referenceBox(page).fill(phrase);
  await compare(page).click();
  await expect(result(page).locator('mark').first()).toHaveText(phrase);
});

test('검사 중인 초안을 학생이 선택해 복사하고 원본을 유지한다', async ({
  page,
}) => {
  await page.goto('/advanced/');
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await editor.fill(draftValue);
  await page
    .getByRole('navigation')
    .getByRole('link', { name: '자료 대조' })
    .click();
  await expect(draftBox(page)).toHaveValue('');
  await page.getByRole('button', { name: '검사 화면의 과제 복사' }).click();
  await expect(draftBox(page)).toHaveValue(draftValue);
  await draftBox(page).fill('자료를 인용한 문장을 다시 써 본다.');
  await page
    .getByRole('navigation')
    .getByRole('link', { name: 'GPT 고급 분석' })
    .click();
  await expect(editor).toHaveValue(draftValue);
});
