import { expect, test } from './browser';
import { resolve } from 'node:path';

const fixture = (name: string) => resolve('tests/fixtures/documents', name);

test('워드 문서를 미리 보고 적용한 뒤 실제 서버에서 문장 검사', async ({ page }) => {
  await page.goto('/basic/');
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
  await page.goto('/basic/');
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
