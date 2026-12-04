import { expect, test, type Page } from './browser';

const editor = (page: Page) =>
  page.getByRole('textbox', { name: '본문', exact: true });
const submit = (page: Page) =>
  page.getByRole('button', { name: '문장 점검하기', exact: true });
const results = (page: Page) =>
  page.getByRole('heading', { name: '검사 결과', exact: true });
const sentenceDetails = (page: Page) =>
  page.getByRole('region', { name: '선택한 문장의 상세 근거' });
const statusFilters = (page: Page) =>
  page.getByRole('group', { name: '문장 상태 필터' });
const sourcePanel = (page: Page) =>
  page.getByRole('region', { name: '원문과 문장 표시' });

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/basic/');
  await expect(editor(page)).toBeVisible();
});

test('가입 없이 예시 점검, 문장 근거, 수정 전후 비교와 초기화', async ({
  page,
}) => {
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: '예시 불러오기' }).click();
  await expect(editor(page)).toHaveValue(/도서관/);
  const original = await editor(page).inputValue();
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const figure = sourcePanel(page).getByRole('button', {
    name: /번 문장,.*72%/,
  });
  await figure.click();
  await expect(figure).toHaveAttribute('aria-pressed', 'true');
  await expect(sentenceDetails(page).locator('blockquote')).toContainText(
    '72%',
  );
  await expect(
    sentenceDetails(page).getByRole('heading', { name: '출처 확인' }),
  ).toBeVisible();

  await page.getByRole('button', { name: '글 수정하기' }).click();
  await expect(editor(page)).toHaveValue(original);
  await editor(page).fill(
    '도서관 앞에서 조사 노트를 다시 읽었다.\n' + original,
  );
  await editor(page).press('Control+Enter');
  await expect(
    page.getByRole('heading', { name: '수정 전후 비교' }),
  ).toBeVisible();
  const changedRow = page.getByRole('row', { name: /분석한 문장/ });
  await expect(changedRow.getByRole('cell').last()).toHaveText('1문장 증가');

  await page.getByRole('button', { name: '새 검사 시작' }).click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: '모두 지우기' }).click();
  await expect(editor(page)).toHaveValue('');
  await expect(results(page)).toHaveCount(0);
  await editor(page).fill('새 문서를 쓴다.');
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  await expect(
    page.getByRole('heading', { name: '수정 전후 비교' }),
  ).toHaveCount(0);
});

test('제외 문장의 사유와 필터, 한 문단 복원과 재적용', async ({ page }) => {
  await editor(page).fill(
    '캠퍼스 외벽을 관찰했다.\n\n참고문헌\n공간 조사 일지.',
  );
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  const excluded = statusFilters(page).getByRole('button', {
    name: /^검사 제외/,
  });
  await expect(excluded).toHaveText(/2$/);
  await excluded.click();
  await expect(excluded).toHaveAttribute('aria-pressed', 'true');
  const paper = sourcePanel(page);
  await expect(
    paper.getByRole('button', { name: /번 문장,.*캠퍼스 외벽/ }),
  ).toHaveCount(0);
  const citation = paper.getByRole('button', {
    name: /번 문장,.*공간 조사 일지/,
  });
  await citation.click();
  await expect(
    sentenceDetails(page).getByRole('heading', { name: '제외 사유' }),
  ).toBeVisible();
  await expect(sentenceDetails(page)).toContainText('참고문헌');

  await paper
    .getByRole('button', { name: '이 문단 검사에 포함' })
    .last()
    .click();
  await expect(excluded).toHaveText(/1$/);
  await expect(citation).toHaveAccessibleName(/관찰 신호 없음/);
  await paper.getByRole('button', { name: '자동 제외 다시 적용' }).click();
  await expect(excluded).toHaveText(/2$/);
  await statusFilters(page)
    .getByRole('button', { name: /^검토할 문장/ })
    .click();
  await expect(paper).toContainText('이 조건에 해당하는 문장이 없습니다.');
});

test('공백과 글자 수 경계에서 원문 보존 및 제출 제어', async ({ page }) => {
  const validation = page
    .getByRole('form', { name: '과제 입력' })
    .getByRole('alert');
  await editor(page).fill('   \n ');
  await submit(page).click();
  await expect(validation).toContainText('한 글자 이상');
  await expect(editor(page)).toBeFocused();

  const max = '가'.repeat(19_999) + '😀';
  await editor(page).fill(max + '끝');
  await expect(submit(page)).toBeDisabled();
  await expect(validation).toContainText('1자를 줄여');
  await expect(editor(page)).toHaveValue(max + '끝');
  await editor(page).press('Control+Enter');
  await expect(results(page)).toHaveCount(0);
  await editor(page).fill(max);
  await expect(submit(page)).toBeEnabled();
  await expect(validation).toHaveCount(0);
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  await expect(page.getByRole('region', { name: '검사 요약' })).toContainText(
    '20,000자',
  );
});

test('키보드로 점검 기준과 개인정보 안내 열고 닫기', async ({ page }) => {
  const guide = page.getByRole('button', { name: '점검 기준 자세히 보기' });
  await guide.focus();
  await page.keyboard.press('Enter');
  const guideDialog = page.getByRole('dialog', { name: '문장 점검 기준' });
  await expect(guideDialog).toBeVisible();
  await expect(guideDialog).toContainText('출처와 근거');
  await page.keyboard.press('Tab');
  await expect(guideDialog.getByRole('button', { name: '확인' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(guideDialog).toHaveCount(0);
  await expect(guide).toBeFocused();
  await page.getByRole('button', { name: '원문 처리 안내' }).click();
  const privacy = page.getByRole('dialog', { name: '원문 처리 안내' });
  await expect(privacy).toContainText('Vercel');
  await privacy.getByRole('button', { name: '확인' }).click();
  await expect(privacy).toHaveCount(0);
});

test('입력 중 전송 없이 점검 동작에서만 같은 서버에 요청하고 새로고침 후 원문 삭제', async ({
  page,
  context,
}) => {
  const marker = 'WCDocProbe' + Date.now().toString(36);
  const origin = new URL(page.url()).origin;
  const unexpected: string[] = [];
  const checks: string[] = [];
  const leaks = (value: string) =>
    value.includes(marker) ||
    value.includes(Buffer.from(marker).toString('base64'));
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    const body = request.postDataBuffer();
    if (url.origin === origin && url.pathname === '/api/check/' && request.method() === 'POST' && body && leaks(body.toString())) {
      checks.push(url.pathname);
      return;
    }
    if (
      url.origin !== origin ||
      leaks(url.href) ||
      body?.length ||
      leaks(JSON.stringify(request.headers()))
    ) {
      unexpected.push(request.method() + ' ' + url.origin + url.pathname);
    }
  });
  page.on('websocket', (socket) => {
    const endpoint = new URL(socket.url());
    if (endpoint.host !== new URL(origin).host)
      unexpected.push('외부 WebSocket 연결');
    socket.on('framesent', ({ payload }) => {
      if (leaks(payload.toString()))
        unexpected.push('원문을 포함한 WebSocket 프레임');
    });
  });
  await page.reload();
  await expect(editor(page)).toBeVisible();
  await editor(page).fill(
    `실험 노트에 ${marker}를 기록했다.\n참고문헌\n공간 조사 일지.`,
  );
  await page.getByLabel('문서 유형', { exact: true }).selectOption('보고서');
  expect(checks).toHaveLength(0);
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  await sourcePanel(page)
    .getByRole('button', { name: new RegExp(marker) })
    .click();
  await expect(sentenceDetails(page).locator('blockquote')).toContainText(
    marker,
  );
  await page.locator('summary', { hasText: '검사 조건' }).click();
  const references = page.getByRole('checkbox', { name: '참고문헌' });
  await expect(references).toBeChecked();
  await references.click();
  await expect(references).not.toBeChecked();
  await expect(
    statusFilters(page).getByRole('button', { name: /^검사 제외/ }),
  ).toHaveText(/0$/);
  const persisted = await page.evaluate(() =>
    [
      JSON.stringify(localStorage),
      JSON.stringify(sessionStorage),
      document.cookie,
    ].join(' '),
  );
  expect(persisted).not.toContain(marker);
  await page.reload();
  await expect(editor(page)).toHaveValue('');
  await expect(results(page)).toHaveCount(0);
  await expect(page.getByText(marker, { exact: false })).toHaveCount(0);
  expect(unexpected).toEqual([]);
  expect(checks).toHaveLength(2);
});

test('예시 교체를 취소하면 초안 보존, 확인하면 예시 사용', async ({ page }) => {
  const draft = '직접 작성한 보고서 초안이다.';
  await editor(page).fill(draft);
  const load = page.getByRole('button', { name: '예시 불러오기' });
  await load.click();
  const dialog = page.getByRole('dialog', { name: '예시 과제를 불러올까요?' });
  await dialog.getByRole('button', { name: '취소' }).click();
  await expect(editor(page)).toHaveValue(draft);
  await load.click();
  await dialog.getByRole('button', { name: '예시로 교체' }).click();
  await expect(editor(page)).toHaveValue(/도서관/);
});

test('실제 PDF 인쇄에서 제외·복원한 문장과 근거를 함께 만들고 인쇄 후 정리', async ({
  page,
}, testInfo) => {
  await editor(page).fill(
    '학생의 62%가 창가 좌석을 선택했다. 상담 기록을 다 읽었다.\n참고문헌\n도서관 공간연구 연감.\n창가의 식물을 관찰했다.',
  );
  await submit(page).click();
  await expect(results(page)).toBeVisible();
  const paper = sourcePanel(page);
  const excluded = statusFilters(page).getByRole('button', {
    name: /^검사 제외/,
  });
  await expect(excluded).toHaveText(/3$/);
  await excluded.click();
  await paper
    .getByRole('button', { name: '이 문단 검사에 포함' })
    .last()
    .click();
  await expect(excluded).toHaveText(/2$/);
  await expect(
    paper.getByRole('button', { name: /관찰 신호 없음, 창가의 식물을/ }),
  ).toBeVisible();
  await statusFilters(page)
    .getByRole('button', { name: /^검토할 문장/ })
    .click();
  const filtered = paper.getByRole('button', {
    name: /번 문장,.*도서관 공간연구|번 문장,.*창가의 식물/,
  });
  const printTitle = page.getByText('문장별 관찰 근거', { exact: true });
  await expect(filtered).toHaveCount(0);
  await expect(printTitle).toHaveCount(0);

  const lifecycle = await page.evaluateHandle(() => {
    const state = { before: 0, after: 0, articles: [] as string[] };
    window.addEventListener(
      'beforeprint',
      () => {
        state.before++;
        const heading = Array.from(document.querySelectorAll('h2')).find(
          (node) => node.textContent === '문장별 관찰 근거',
        );
        const articles =
          heading?.closest('section')?.querySelectorAll('article') ?? [];
        state.articles = Array.from(
          articles,
          (article) => article.textContent ?? '',
        );
      },
      { once: true },
    );
    window.addEventListener(
      'afterprint',
      () => {
        state.after++;
      },
      { once: true },
    );
    return state;
  });
  const pdf = await page.pdf({
    format: 'A4',
    printBackground: true,
    path:
      testInfo.project.name === 'desktop-chromium'
        ? testInfo.outputPath('write-check-proof.pdf')
        : undefined,
  });
  expect(pdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  const state = await lifecycle.jsonValue();
  expect(state.before).toBe(1);
  expect(state.after).toBe(1);
  expect(state.articles).toHaveLength(5);
  expect(state.articles[0]).toMatch(/검토할 문장.*62%.*출처 확인/s);
  expect(state.articles[3]).toMatch(
    /검사 제외.*도서관 공간연구 연감.*참고문헌/s,
  );
  expect(state.articles[4]).toMatch(/관찰 신호 없음.*창가의 식물을 관찰했다/s);
  await expect(printTitle).toHaveCount(0);
  await expect(filtered).toHaveCount(0);
  await expect(
    statusFilters(page).getByRole('button', { name: /^검토할 문장/ }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('제시한 문장을 원문에서 선택한 상태로 수정하고 다시 점검한다', async ({page}) => {
  const target = '참여자의 74%가 빈 좌석을 찾기 어렵다고 답했다.';
  const opening = '📝 현장에서는 도서관 입구와 책상 사이를 차례로 살펴보았다.';
  const ending = '다음 관찰에서는 열람실을 두 곳 더 방문할 계획이다.';
  await editor(page).fill([opening, target, ending].join('\n\n'));
  await submit(page).click();
  await sourcePanel(page).getByRole('button', {name:/번 문장,.*74%/}).click();
  await sentenceDetails(page).getByRole('button',{name:'이 문장 수정하기'}).click();
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(target);
  const corrected = '응답자 100명 중 74명이 좌석을 찾기 어렵다고 답했다(교내 설문, 2025).';
  await page.keyboard.insertText(corrected);
  await expect(editor(page)).toHaveValue([opening, corrected, ending].join('\n\n'));
  await submit(page).click();
  await expect(page.getByRole('heading', {name:'수정 전후 비교'})).toBeVisible();
});
