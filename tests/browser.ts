import { test as base } from '@playwright/test';

// UI regression runs against a public deployment should leave student usage statistics untouched.
export const test = base.extend({
  page: async ({ page }, use) => {
    if (process.env.BASE_URL)
      await page.route('**/api/check/', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const data = route.request().postDataJSON();
        await route.continue({
          postData: JSON.stringify({ ...data, collection: { skip: true } }),
        });
      });
    await use(page);
  },
});
export { expect, type Page } from '@playwright/test';
