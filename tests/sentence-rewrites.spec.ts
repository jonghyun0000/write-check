import { expect, test } from './browser';
import { analyze } from '../src/lib/analysis';
import { advancedScope } from '../src/server/advanced-scope';

test('기본 점검의 개선안을 비교하고 같은 문장을 구별해 역순 적용·되돌리기·재검사한다', async ({
  page,
}) => {
  const first = '📝 조사 자료를 활용하여 결과를 기록하였다.';
  const other = '학생 72명에게 조사를 실시했다.';
  const afterFirst = '📝 조사 자료를 활용해 결과를 기록했다.';
  const afterOther = '학생 72명에게 조사를 했다.';
  const join = (...lines: string[]) => lines.join('\n\n');
  const source = join(first, other, other);
  const checks: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/check/' && r.method() === 'POST')
      checks.push(r.postDataJSON().text);
  });
  await page.goto('/basic/');
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await editor.fill(source);
  await page
    .getByRole('button', { name: '문장 점검하기', exact: true })
    .click();
  const panel = page.getByRole('region', { name: '기본 점검 개선 문장' });
  await expect(panel.getByText(afterFirst, { exact: true })).toBeVisible();
  const third = panel.getByRole('button', {
    name: '3번 개선 문장 적용',
    exact: true,
  });
  const one = panel.getByRole('button', {
    name: '1번 개선 문장 적용',
    exact: true,
  });
  await third.click();
  await one.click();
  await expect(
    panel.getByRole('button', { name: '2번 개선 문장 적용', exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole('button', { name: '3번 문장 적용됨', exact: true }),
  ).toBeDisabled();
  expect(checks).toEqual([source]);
  await page.getByRole('button', { name: '제안 적용 되돌리기' }).click();
  await expect(third).toBeEnabled();
  await third.click();
  await one.click();
  await page.getByRole('button', { name: '글 수정하기', exact: true }).click();
  const updated = join(afterFirst, other, afterOther);
  await expect(editor).toHaveValue(updated);
  await page
    .getByRole('button', { name: '문장 점검하기', exact: true })
    .click();
  await expect(
    panel.getByRole('button', { name: '2번 개선 문장 적용', exact: true }),
  ).toBeVisible();
  expect(checks).toEqual([source, updated]);
});

test('GPT 개선 문장을 선택 적용하고 원문과 다른 숫자를 넣은 제안은 숨긴다', async ({
  page,
}) => {
  const draft =
    '우리 팀은 도서관에서 자료를 꼼꼼하게 살펴보았다. 학생 42명이 세미나에 왔다.';
  const edit = '우리 팀은 도서관 자료를 꼼꼼히 살펴보았다.';
  let posts = 0;
  await page.route('**/api/advanced/', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: { available: true, accessRequired: false },
      });
    posts++;
    const { text, options } = route.request().postDataJSON();
    const report = analyze(text, options);
    const [a, b] = advancedScope(report);
    return route.fulfill({
      json: {
        report,
        model: 'gpt-fixture',
        eligible: 2,
        reviewedIds: [a.id, b.id],
        collection: { statistics: 'skipped', retention: 'not_requested' },
        notes: [
          {
            sentenceId: a.id,
            evidence: '도서관에서',
            reason: '장소와 자료를 간결하게 연결할 수 있습니다.',
            suggestion: '조사와 부사를 다듬으세요.',
            rewrite: edit,
          },
          {
            sentenceId: b.id,
            evidence: '42명',
            reason: '참여 규모를 보여 줍니다.',
            suggestion: '모집 절차를 확인하세요.',
            rewrite: '학생 45명이 세미나에 참석했다.',
          },
        ],
      },
    });
  });
  await page.goto('/advanced/');
  const editor = page.getByRole('textbox', { name: '본문', exact: true });
  await editor.fill(draft);
  await page
    .getByRole('button', { name: '동의하고 GPT 분석하기', exact: true })
    .click();
  const panel = page.getByRole('region', { name: 'GPT 심화 설명 결과' });
  await expect(panel.getByText(edit, { exact: true })).toBeVisible();
  await expect(
    panel.getByRole('button', { name: '2번 개선 문장 적용' }),
  ).toHaveCount(0);
  await panel.getByRole('button', { name: '1번 개선 문장 적용' }).click();
  await page.getByRole('button', { name: '글 수정하기', exact: true }).click();
  await expect(editor).toHaveValue(edit + ' 학생 42명이 세미나에 왔다.');
  expect(posts).toBe(1);
});
