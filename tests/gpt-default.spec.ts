import { expect, test, type Page } from './browser';
import { analyze } from '../src/lib/analysis';
import type { Options, Report } from '../src/lib/types';
import { advancedScope } from '../src/server/advanced-scope';
import { extractText } from 'unpdf';

const draft =
  '우리 팀은 이번 주 도서관을 찾은 학생의 72%가 창가 자리를 골랐다는 결과를 얻었다. 창가의 온도와 소음이 다른 자리와 어떻게 달랐는지 살펴보았다.\n\n참고문헌\n비공개 참고 자료입니다.';
const textBox = (page: Page) =>
  page.getByRole('textbox', { name: '본문', exact: true });
const submit = (page: Page) =>
  page.getByRole('button', { name: '동의하고 GPT 분석하기', exact: true });
const result = (page: Page) =>
  page.getByRole('region', { name: 'GPT 심화 설명 결과' });
const aiEstimate = (page: Page) =>
  page.getByRole('region', { name: 'AI 사용률 추정' });
const skipped = { statistics: 'skipped', retention: 'not_requested' };
type Submission = {
  text: string;
  options: Options;
  recoveringGpt?: boolean;
  includeReport?: boolean;
  consent?: boolean;
  collection: {
    requestId?: string;
    retainContent?: boolean;
    skip?: boolean;
    deletionToken?: string;
  };
};

function basicReport(body: Submission): Report {
  const report = analyze(body.text, body.options);
  report.aiEstimate = {
    status: 'ready',
    percent: 0,
    analyzedChars: 68,
    aiChars: 0,
    units: 1,
    aiUnits: 0,
    eligibleChars: 68,
    version: 'model-fixture',
  };
  return report;
}

async function mockAdvanced(
  page: Page,
  respond: (body: Submission) => object | 'disconnect',
) {
  const submissions: Submission[] = [];
  await page.route('**/api/advanced/', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: { available: true, accessRequired: false },
      });
    const body: Submission = route.request().postDataJSON();
    submissions.push(body);
    const response = respond(body);
    return response === 'disconnect'
      ? route.abort('connectionreset')
      : route.fulfill({ json: response });
  });
  return submissions;
}

function gptResponse(body: Submission) {
  const report = basicReport(body);
  const scope = advancedScope(report);
  return {
    report,
    collection: skipped,
    model: 'gpt-fixture',
    eligible: report.counts.eligible,
    reviewedIds: scope.map(({ id }) => id),
    notes: [
      {
        sentenceId: scope[0].id,
        evidence: scope[0].parts[0],
        reason: '응답자 수를 밝히면 조사 규모를 알 수 있습니다.',
        suggestion: '조사한 인원수를 함께 적으세요.',
      },
    ],
  };
}

test('검사 화면에서 전송 범위를 미리 보고, 한 번의 동의로 GPT와 AI 사용률 확인', async ({
  page,
}) => {
  const calls = await mockAdvanced(page, gptResponse);
  const basic: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/check/'
    )
      basic.push(request.url());
  });
  await page.goto('/advanced/');
  await expect(
    page.getByRole('link', { name: 'GPT 고급 분석', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await textBox(page).fill(draft);
  const nav = page.getByRole('navigation', { name: '주 메뉴' });
  await nav.getByRole('link', { name: '기본 점검', exact: true }).click();
  await expect(page).toHaveURL(/\/basic\/$/);
  await expect(textBox(page)).toHaveValue(draft);
  await nav.getByRole('link', { name: 'GPT 고급 분석', exact: true }).click();
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(textBox(page)).toHaveValue(draft);
  const preview = page.locator('details').filter({
    has: page.locator('summary', { hasText: 'OpenAI로 보낼 문장 미리보기' }),
  });
  await preview.locator('summary').click();
  await expect(preview).toContainText('72%');
  await expect(preview).not.toContainText('비공개 참고 자료');
  await textBox(page).press('Control+Enter');
  await expect(submit(page)).toBeFocused();
  expect(calls).toHaveLength(0);
  await submit(page).click();
  await expect(result(page)).toContainText('조사한 인원수를 함께 적으세요.');
  await expect(aiEstimate(page)).toContainText('0%');
  const pdf = await page.pdf({ format: 'A4' });
  const printed = await extractText(new Uint8Array(pdf), { mergePages: true });
  const text = printed.text.replace(/[\s\u0001]+/gu, '');
  expect(text).toContain('조사한인원수를함께적으세요.');
  expect(text).toContain('AI사용률추정');
  expect(text.indexOf('AI사용률추정')).toBeLessThan(
    text.indexOf('조사한인원수를함께적으세요.'),
  );
  expect(basic).toHaveLength(0);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({
    includeReport: true,
    consent: true,
    text: draft,
    collection: { retainContent: false },
  });
  await nav.getByRole('link', { name: '기본 점검', exact: true }).click();
  await expect(page).toHaveURL(/\/basic\/$/);
  await expect(nav.getByRole('link', { name: '기본 점검', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(aiEstimate(page)).toContainText('0%');
  await page.goBack();
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(result(page)).toContainText('조사한 인원수를 함께 적으세요.');
  expect(calls).toHaveLength(1);
});

test('기존 고급 주소에서 한도 초과 시 원문과 사용률을 유지하며 기본 결과로 자동 전환', async ({
  page,
}) => {
  const calls = await mockAdvanced(page, (body) => ({
    report: basicReport(body),
    collection: skipped,
    fallback: {
      code: 'daily_limit',
      message: '오늘 준비한 무료 고급 분석 횟수를 모두 사용했습니다.',
    },
  }));
  const basic: string[] = [];
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/check/'
    )
      basic.push(request.url());
  });
  await page.goto('/advanced/');
  await textBox(page).fill(draft);
  await submit(page).click();
  await expect(
    page.getByRole('status').filter({ hasText: '기본 점검으로 전환했습니다.' }),
  ).toContainText('횟수를 모두 사용');
  await expect(
    page.getByRole('heading', { name: '검사 결과', exact: true }),
  ).toBeVisible();
  await expect(aiEstimate(page)).toContainText('0%');
  await expect(result(page)).toHaveCount(0);
  expect(basic).toHaveLength(0);
  expect(calls).toHaveLength(1);
  await page.getByRole('button', { name: '글 수정하기' }).click();
  await expect(textBox(page)).toHaveValue(draft);
});

test('GPT 요청의 연결이 끊기면 같은 요청 ID·검사 조건으로 기본 API를 한 번 호출', async ({
  page,
}) => {
  const advanced = await mockAdvanced(page, () => 'disconnect');
  const basic: Submission[] = [];
  await page.route('**/api/check/', async (route) => {
    const body: Submission = route.request().postDataJSON();
    basic.push(body);
    const res = await route.fetch({
      postData: { ...body, collection: { skip: true } },
    });
    const data = await res.json();
    expect(res.ok()).toBe(true);
    await route.fulfill({ json: data });
  });
  await page.goto('/advanced/');
  await textBox(page).fill(draft);
  await page.getByLabel('문서 유형', { exact: true }).selectOption('보고서');
  await submit(page).click();
  await expect(
    page.getByRole('status').filter({ hasText: '기본 점검으로 전환했습니다.' }),
  ).toBeVisible();
  await expect(page.getByRole('region', { name: '검사 요약' })).toBeVisible();
  await expect(aiEstimate(page)).toContainText('%');
  await expect(result(page)).toHaveCount(0);
  expect(advanced).toHaveLength(1);
  expect(basic).toHaveLength(1);
  expect(advanced[0].collection.requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(basic[0].collection).toEqual(advanced[0].collection);
  expect(basic[0].text).toBe(draft);
  expect(basic[0].options).toEqual(advanced[0].options);
  expect(basic[0].recoveringGpt).toBe(true);
});

test('검사 조건을 바꿔 새로 포함한 문장은 다음 동의 전까지 GPT에 보내지 않는다', async ({
  page,
}) => {
  const advanced = await mockAdvanced(page, gptResponse);
  const basic: Submission[] = [];
  await page.route('**/api/check/', (route) => {
    const body = route.request().postDataJSON();
    basic.push(body);
    return route.fulfill({
      json: { report: basicReport(body), collection: skipped },
    });
  });
  await page.goto('/advanced/');
  await textBox(page).fill(draft);
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  await page.locator('summary', { hasText: '검사 조건' }).click();
  const excluded = page.getByRole('checkbox', { name: '참고문헌' });
  await expect(excluded).toBeChecked();
  await excluded.uncheck();
  await expect(
    page
      .getByRole('group', { name: '문장 상태 필터' })
      .getByRole('button', { name: /^검사 제외/ }),
  ).toHaveText(/0$/);
  await expect(result(page)).toHaveCount(0);
  expect(advanced).toHaveLength(1);
  expect(basic).toHaveLength(1);
  expect(basic[0].options.exclude.references).toBe(false);
  expect(basic[0].collection.skip).toBe(true);
});

test('두 요청 모두 끊겨도 원문을 유지하고 다시 제출하면 GPT 결과를 받는다', async ({
  page,
}) => {
  let connected = false;
  const advanced = await mockAdvanced(page, (body) =>
    connected
      ? {
          ...gptResponse(body),
          collection: { statistics: 'recorded', retention: 'saved' },
        }
      : 'disconnect',
  );
  const basic: Submission[] = [];
  await page.route('**/api/check/', (route) => {
    basic.push(route.request().postDataJSON());
    return route.abort('connectionreset');
  });
  await page.goto('/advanced/');
  await textBox(page).fill(draft);
  await page.getByRole('checkbox', { name: /이번 점검 결과의 보관/ }).check();
  await submit(page).click();
  await expect(
    page.getByRole('form', { name: '과제 입력' }).getByRole('alert'),
  ).toBeVisible();
  await expect(textBox(page)).toHaveValue(draft);
  await expect(result(page)).toHaveCount(0);
  const withdrawal = page.getByRole('textbox', { name: '결과 삭제 코드' });
  await expect(withdrawal).toHaveValue(/^[A-Za-z0-9_-]{43}$/);
  const token = await withdrawal.inputValue();
  connected = true;
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  expect(advanced).toHaveLength(2);
  expect(basic).toHaveLength(1);
  expect(advanced[1].collection.requestId).toBe(
    advanced[0].collection.requestId,
  );
  expect(basic[0].collection.deletionToken).toBe(token);
  expect(advanced[1].collection.deletionToken).toBe(token);
  await expect(withdrawal).toHaveValue(token);
});
