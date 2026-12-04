import { expect, test } from './browser';

test('20,000자 과제에 수천 개의 문장이 있어도 브라우저가 JSON 결과를 읽고 원문을 복원한다', async ({ page }) => {
  const text = '1%.'.repeat(6_666) + '끝.';
  await page.goto('/basic/');
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await editor.fill(text);
  await page.getByRole('button', { name: '문장 점검하기', exact: true }).click();
  const all = page.getByRole('group', { name: '문장 상태 필터' }).getByRole('button', { name: /^전체/ });
  await expect(all).toHaveText('전체 6,667', { timeout: 25_000 });
  await page.getByRole('button', { name: '글 수정하기' }).click();
  await expect(editor).toHaveValue(text);
});
