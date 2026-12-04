import { expect, test } from './browser';
import { resolve } from 'node:path';

const fixture = (name: string) => resolve('tests/fixtures/documents', name);

test('워드 문서를 미리 보고 적용한 뒤 실제 서버에서 문장 검사', async ({ page }) => {
  await page.goto('/');
  const original = '파일 적용 전 작성한 과제입니다.';
  const body = page.getByRole('textbox', { name: '본문', exact: true });
  await body.fill(original);
  const imports: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/import/') imports.push(r.headers()['x-document-extension']);
  });
  await expect(page.getByRole('button', {name:'입력 지우기'})).toBeVisible();
  const chosen = page.waitForEvent('filechooser');
  await page.getByRole('button', {name:'파일 선택',exact:true}).click();
  await (await chosen).setFiles(fixture('korean.docx'));
  expect(imports).toEqual([]);
  await page.getByRole('button', {name:'본문 추출하기'}).click();
  await expect(page.getByLabel('추출한 본문 미리보기')).toHaveValue(/[가-힣]/);
  expect(imports).toEqual(['docx']);
  await expect(body).toHaveValue(original);
  await page.getByRole('button', {name:'본문에 적용'}).click();
  await expect(body).not.toHaveValue(original);
  await page.getByRole('button', {name:'문장 점검하기',exact:true}).click();
  await expect(page.getByRole('heading', {name:'검사 결과',exact:true})).toBeVisible();
});

test('스캔 PDF 거절 후 초안과 파일 교체 기능 유지', async ({ page }) => {
  await page.goto('/');
  const original = '스캔본을 확인합니다.';
  const body = page.getByRole('textbox', { name: '본문', exact: true });
  await body.fill(original);
  await page.getByLabel('본문을 가져올 문서').setInputFiles(fixture('image-only.pdf'));
  await page.getByRole('button', {name:'본문 추출하기'}).click();
  await expect(page.getByText(/스캔본은 OCR/)).toBeVisible();
  await expect(body).toHaveValue(original);
  await page.getByRole('button', { name: '취소', exact: true }).click();
  await expect(page.getByRole('button', {name:'파일 선택'})).toBeVisible();
});

test('심화 점검에서 전송 미리보기와 명시적 동의', async ({ page }) => {
  let submitted = 0;
  await page.route('**/api/advanced/', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: {available:true,accessRequired:false} });
    submitted++;
    await route.fulfill({status:429,json:{error:'오늘의 무료 심화 설명 요청 한도에 도달했습니다.'}});
  });
  await page.goto('/advanced/');
  await page.getByRole('textbox', { name: '본문', exact: true }).fill(
    '조사한 학생의 72%가 도서관을 이용했다.\n참고문헌\n비공개 참고 자료입니다.',
  );
  await page.getByRole('button', { name: '문장 점검하기', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'GPT 심화 설명', exact:true })).toBeVisible();
  await page.getByText(/OpenAI로 보낼 문장 미리보기/).click();
  const preview = page.locator('details').filter({has:page.getByText(/OpenAI로 보낼 문장 미리보기/)});
  await expect(preview).toContainText('72%');
  await expect(preview).not.toContainText('비공개 참고 자료');
  const submit = page.getByRole('button', {name:'GPT 심화 설명 요청'});
  await expect(submit).toBeDisabled();
  expect(submitted).toBe(0);
  await page.getByRole('checkbox',{name:/OpenAI로 국외 전송/}).check();
  await submit.click();
  await expect(page.getByText(/오늘의 무료 심화 설명 요청 한도/)).toBeVisible();
  expect(submitted).toBe(1);
});

test('기본과 고급 화면을 오갈 때 작성 중인 글과 검사 결과 보존', async ({ page }) => {
  await page.goto('/');
  const text = '세미나 수강생 8명의 의견을 모아 보았다.';
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await editor.fill(text);
  await page.getByRole('link', {name:'GPT 고급 분석',exact:true}).click();
  await expect(page).toHaveURL(/\/advanced\/$/);
  await expect(editor).toHaveValue(text);
  await page.getByRole('button', { name: '문장 점검하기', exact: true }).click();
  const results = page.getByRole('heading', { name: '검사 결과', exact: true });
  await expect(results).toBeVisible();
  await page.getByRole('link', {name:'기본 점검',exact:true}).click();
  await expect(page).toHaveURL(new URL('/', page.url()).href);
  await expect(page.getByRole('link', {name:'기본 점검',exact:true})).toHaveAttribute('aria-current','page');
  await expect(results).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', {name:'GPT 심화 설명',exact:true})).toBeVisible();
  await page.getByRole('button', { name: '글 수정하기' }).click();
  await expect(editor).toHaveValue(text);
});
