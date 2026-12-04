import { expect, test as base } from '@playwright/test';

// UI regression runs against a public deployment should leave student usage statistics untouched.
export const test = base.extend({
  page: async ({ page }, use) => {
    const unhandledGptCalls: string[] = [];
    if (process.env.BASE_URL) {
      await page.route('**/api/check/', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const data = route.request().postDataJSON();
        await route.continue({
          postData: JSON.stringify({ ...data, collection: { skip: true } }),
        });
      });
      // Scenarios opt in to their own simulated provider responses. Unexpected
      // GPT submissions must fail the test without consuming the public quota.
      await page.route('**/api/advanced/', (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        unhandledGptCalls.push(route.request().url());
        return route.abort('failed');
      });
    }
    await use(page);
    expect(unhandledGptCalls).toEqual([]);
  },
});
export { expect, type Page } from '@playwright/test';
