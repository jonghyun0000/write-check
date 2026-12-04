import { extractText } from 'unpdf';
import { analyze } from '../src/lib/analysis';
import type { AiEstimate } from '../src/lib/types';
import { expect, test, type Page } from './browser';

const ready: AiEstimate = {
  status: 'ready',
  percent: 25,
  aiChars: 100,
  analyzedChars: 400,
  eligibleChars: 540,
  units: 4,
  aiUnits: 1,
  version: 'model-fixture-v1',
};
const measuredZero: AiEstimate = {
  ...ready,
  percent: 0,
  units: 1,
  analyzedChars: 120,
  aiChars: 0,
  aiUnits: 0,
};
const region = (page: Page) =>
  page.getByRole('region', { name: 'AI 사용률 추정' });
const upload = (page: Page) =>
  page.getByRole('button', { name: '문장 점검하기', exact: true });
async function mockCheck(page: Page, estimates: Array<AiEstimate | undefined>) {
  await page.route('**/api/check/', async (route) => {
    const { text, options } = route.request().postDataJSON();
    const report = analyze(text, options);
    report.aiEstimate = estimates.shift();
    await route.fulfill({ json: { report } });
  });
}

test('기본·고급 결과와 PDF가 같은 추정률과 분석 범위를 표시하고 재검사의 0%도 유지한다', async ({
  page,
}) => {
  await mockCheck(page, [ready, measuredZero]);
  await page.goto('/basic/');
  await page
    .getByRole('textbox', { name: '본문', exact: true })
    .fill('검토한 내용을 적었다. '.repeat(54));
  await upload(page).click();
  const card = region(page);
  await expect(card).toContainText('25%');
  await expect(card).toContainText('분석한 400자 중 100자');
  await expect(card).toContainText('140자입니다');
  await expect(card).toContainText('공백 제외');
  const data = await card.boundingBox();
  const summary = await page
    .getByRole('region', { name: '검사 요약' })
    .boundingBox();
  expect(data!.y + data!.height).toBeLessThanOrEqual(summary!.y);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);

  await page.getByRole('link', { name: 'GPT 고급 분석', exact: true }).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(card).toContainText('25%');
  const pdf = await page.pdf({ format: 'A4' });
  const extracted = await extractText(new Uint8Array(pdf), {
    mergePages: true,
  });
  // Chromium's embedded Korean font may map space glyphs to U+0001 in PDF text.
  const printed = extracted.text.replace(/[\s\u0001]+/gu, '');
  for (const item of [
    'AI사용률추정',
    '25%',
    '분석한400자중100자',
    '공백제외',
    '140자',
    '실제AI사용여부나기여도,표절여부',
    ready.version,
  ]) {
    expect(printed).toContain(item);
  }

  await page.getByRole('link', { name: '기본 점검', exact: true }).click();
  await expect(page).toHaveURL(/\/basic\/$/);
  await page.getByRole('button', { name: '글 수정하기' }).click();
  await upload(page).click();
  await expect(card).toContainText('0%');
  await expect(card).toContainText('분석한 120자 중 0자');
  await expect(card).toContainText(
    '분석 구간이 하나여서 이 값은 0% 또는 100%로 표시됩니다',
  );
  await expect(card).not.toContainText('미측정');
});

test('한국어 부족·모델 일시 중단·과거 미측정은 0% 대신 각 사유를 표시한다', async ({
  page,
}) => {
  await mockCheck(page, [
    { status: 'insufficient', eligibleChars: 5, version: ready.version },
    { status: 'unavailable', eligibleChars: 300, version: ready.version },
    undefined,
  ]);
  await page.goto('/basic/');
  await page
    .getByRole('textbox', { name: '본문', exact: true })
    .fill('모델 표시를 확인한다.');
  for (const [i, label] of [
    '분석할 한국어 부족',
    '추정 결과 없음',
    '미측정',
  ].entries()) {
    if (i) await page.getByRole('button', { name: '글 수정하기' }).click();
    await upload(page).click();
    await expect(region(page)).toContainText(label);
    await expect(region(page)).not.toContainText('%');
  }
});

test('관리자 상세에는 선택 보관된 추정률이 있으면 표시하고 과거 자료는 미측정으로 남긴다', async ({
  page,
}) => {
  const expiry = Date.now() + 3_600_000;
  const id = 'b4fb68f4-f54f-4bdb-928b-cd49126af538';
  const recent = {
    id,
    created_at: new Date().toISOString(),
    genre: '일반 과제',
    mode: 'basic',
    input_method: 'paste',
    field: '기타',
    purpose: '기타',
    sentence_count: 4,
    review_count: 2,
    expires_at: new Date(expiry).toISOString(),
    withdrawn_at: null,
    has_content: true,
  };
  await page.route('**/api/admin/dashboard/**', (route) =>
    route.fulfill({
      json: {
        sessionExpiresAt: expiry,
        stats: {
          total: 1,
          basic: 1,
          gpt: 0,
          retained: 1,
          days: [],
          patterns: [],
          purposes: [],
          fields: [],
          genres: [],
          inputs: [],
          signals: [],
          hours: [],
          recent: [recent],
        },
      },
    }),
  );
  let archived: AiEstimate | undefined = ready;
  await page.route('**/api/admin/results/**', (route) =>
    route.fulfill({
      json: {
        id,
        text: '관리자 확인용 합성 원문',
        expires_at: recent.expires_at,
        observations: [],
        aiEstimate: archived,
      },
    }),
  );
  await page.goto('/admin/');
  for (const value of ['25%', '미측정']) {
    await page.getByRole('button', { name: '결과 열기' }).click();
    const dialog = page.getByRole('dialog', { name: '보관된 검사 결과' });
    await expect(
      dialog.getByRole('region', { name: 'AI 사용률 추정' }),
    ).toContainText(value);
    await dialog.getByRole('button', { name: '상세 닫기' }).click();
    archived = undefined;
  }
});
