import { expect, test } from '@playwright/test';
import { MODULE_IDS } from '../js/modules/index.js';
import { fakeBackend } from './fakeBackend.js';

// The screen list comes from the module manifests, so a new screen is tested without editing this file.
const manifests = await Promise.all(MODULE_IDS.map((id) => import(`../js/modules/${id}/manifest.js`)));
const routes = manifests.flatMap((m) => m.default.routes.map((r) => ({ module: m.default.id, path: r.path })));

/** Collects crashes, blocked resources and failed page loads. */
function watch(page) {
  const problems = [];
  page.on('pageerror', (e) => problems.push(`crash: ${e.message}`));
  page.on('console', (m) => {
    if (/Content Security Policy|module failed|boot failed|page cleanup failed/i.test(m.text())) problems.push(m.text());
  });
  return problems;
}

test.describe('every screen opens', () => {
  for (const { module, path } of routes) {
    test(`${module}: ${path}`, async ({ page }) => {
      const problems = watch(page);
      await fakeBackend(page);
      await page.goto(`/#${path}`);
      const content = page.locator('#content');
      await expect(content.locator('.page')).toBeAttached();
      await expect(content).not.toHaveAttribute('aria-busy', 'true');
      await expect(content).not.toContainText('This section could not load');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
        'page scrolls sideways',
      ).toBeLessThanOrEqual(1);
      expect(problems).toEqual([]);
    });
  }
});

test.describe('access', () => {
  test('a signed-out visitor gets the sign-in screen', async ({ page }) => {
    await fakeBackend(page, { signedIn: false });
    await page.goto('/#/manager/salary');
    await expect(page.locator('main.auth')).toBeVisible();
    await expect(page.locator('#content')).toHaveCount(0);
  });

  test('a person without the permission cannot open the screen', async ({ page }) => {
    await fakeBackend(page, { permissions: [] });
    await page.goto('/#/manager/salary');
    await expect(page.locator('#content')).toContainText('Not found');
  });
});
