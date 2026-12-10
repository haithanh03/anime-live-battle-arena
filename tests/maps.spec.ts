import { expect, test } from '@playwright/test';

test('an operator previews and pins a map for the next round in both stage views', async ({
  browser,
  page,
}) => {
  await page.goto('/admin');
  await page.getByLabel('Admin access token').fill('arena-e2e-token-for-local-verification');
  await page.getByRole('button', { name: 'Unlock control room' }).click();
  await page.getByRole('button', { name: 'Match settings', exact: true }).click();
  const options = page.getByRole('radiogroup', { name: 'Arena map' });
  await expect(options.getByRole('radio')).toHaveCount(6);
  const stage = await browser.newPage();
  await stage.goto(new URL('/game', page.url()).href);
  await expect(stage.locator('.map-name')).toBeVisible();
  const before = (await stage.locator('.map-name').innerText()).toLowerCase();
  const map = before === 'cinder forge' ? 'Moonblossom Court' : 'Cinder Forge';
  await options.getByRole('radio', { name: map }).check();
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await expect(page.getByRole('status')).toHaveText('Settings saved');
  expect((await stage.locator('.map-name').innerText()).toLowerCase()).toBe(before);
  await page.getByRole('button', { name: 'Restart round' }).click();
  await expect(stage.locator('.map-name')).toHaveText(map);
  const terrain = stage.locator('.terrain-paint');
  await expect(terrain).toBeVisible();
  expect(
    await terrain.evaluate(async (el) => {
      const url = getComputedStyle(el).backgroundImage.slice(5, -2);
      const image = new Image();
      image.src = url;
      await image.decode();
      return image.naturalWidth;
    }),
  ).toBeGreaterThan(800);
  await stage.goto(new URL('/game?broadcast=1', page.url()).href);
  await expect(stage.locator('.map-name')).toHaveText(map);
  await expect(stage.locator('.terrain-pad')).toHaveCount(map === 'Cinder Forge' ? 1 : 2);
  await stage.close();
});
