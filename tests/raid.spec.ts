import { defaults } from '../packages/game-config/src/index';
import { test, expect } from '@playwright/test';
test('operator switches between cooperative raid, solo raid and duel', async ({
  page,
  browser,
  request,
}) => {
  const headers = { authorization: 'Bearer arena-e2e-token-for-local-verification' };
  const { settings } = await (await request.get('/api/admin', { headers })).json();
  const configured = await request.post('/api/admin/config', {
    headers,
    data: {
      ...settings,
      arenaMap: 'grid',
      demo: false,
      battleMode: 'duel',
      raidAllies: [],
      fighters: defaults.fighters,
    },
  });
  expect(configured.ok()).toBe(true);
  const stage = await browser.newPage();
  await stage.addInitScript(() => {
    const attackers = new Set<string>();
    Reflect.set(window, 'raidAttackers', attackers);
    window.addEventListener('arena:effect', (event) => {
      const { type, abilityId, heroId } = (event as CustomEvent).detail;
      if (type === 'strike' && abilityId === 'raid-assist' && heroId) attackers.add(heroId);
    });
  });
  try {
    await page.goto('/admin');
    await page.getByLabel('Admin access token').fill('arena-e2e-token-for-local-verification');
    await page.getByRole('button', { name: 'Unlock control room' }).click();
    await page.getByRole('button', { name: 'Match settings' }).click();
    await stage.goto(new URL('/game?broadcast=1', page.url()).href);
    await page.getByRole('combobox', { name: 'Battle mode', exact: true }).selectOption('raid');
    const ally = page.getByRole('checkbox', { name: 'Ember', exact: true });
    const backup = page.getByRole('checkbox', { name: 'Volt', exact: true });
    const option = (await ally.count()) ? ally : backup;
    await option.check();
    const save = page.getByRole('button', { name: 'Save configuration' });
    await save.click();
    await expect(page.getByRole('status')).toHaveText('Settings saved');
    await expect(stage.getByRole('heading', { name: 'Eclipse Titan' })).toBeVisible();
    await expect(stage.getByLabel('Raid party').getByRole('meter')).toHaveCount(2);
    await expect.poll(() => stage.evaluate(() => Reflect.get(window, 'raidAttackers').size)).toBe(2);
    await option.uncheck();
    await save.click();
    await expect(page.getByRole('status')).toHaveText('Settings saved');
    await expect(stage.getByLabel('Raid party').getByRole('meter')).toHaveCount(1);
    await page.getByRole('combobox', { name: 'Battle mode', exact: true }).selectOption('duel');
    await save.click();
    await expect(page.getByRole('status')).toHaveText('Settings saved');
    await expect(stage.getByLabel('Raid party')).toHaveCount(0);
  } finally {
    await request.post('/api/admin/config', { headers, data: settings });
    await stage.close();
  }
});

test('a timeout reports the surviving party and keeps each health meter visible', async ({
  page,
  request,
}) => {
  const headers = { authorization: 'Bearer arena-e2e-token-for-local-verification' };
  const { settings } = await (await request.get('/api/admin', { headers })).json();
  try {
    const configured = await request.post('/api/admin/config', {
      headers,
      data: {
        ...defaults,
        demo: false,
        duration: 5,
        battleMode: 'raid',
        arenaMap: 'grid',
        raidAllies: ['nyx', 'ember', 'volt', 'tide', 'zephyr'],
      },
    });
    expect(configured.ok()).toBe(true);
    await page.setViewportSize({ width: 1080, height: 1920 });
    await page.goto('/game?broadcast=1');
    const party = page.getByRole('region', { name: 'Raid party' });
    await expect(party).toContainText('6 / 6 alive');
    await expect(party.getByRole('meter', { name: 'Nyx raid HP' })).toHaveAttribute(
      'aria-valuemax',
      '945',
    );
    await expect(party.getByRole('meter', { name: 'Ember raid HP' })).toHaveAttribute(
      'aria-valuemax',
      '960',
    );
    await expect(page.getByText('Time ran out. 6 heroes survived.')).toBeVisible({ timeout: 11000 });
    await expect(party.getByRole('meter')).toHaveCount(6);
    expect(
      await page.evaluate(
        () =>
          document.querySelector('.stream-guide')!.getBoundingClientRect().bottom <=
          document.querySelector('.stage-safe')!.getBoundingClientRect().bottom,
      ),
    ).toBe(true);
  } finally {
    await request.post('/api/admin/config', { headers, data: settings });
  }
});
