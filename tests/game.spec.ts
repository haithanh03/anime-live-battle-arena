import { expect, test } from '@playwright/test';
import type { Effect } from '../packages/shared/src/index';
const auth = { authorization: 'Bearer arena-e2e-token-for-local-verification' };
function trackPageFaults(page: import('@playwright/test').Page) {
  const faults: string[] = [];
  page.on('pageerror', (error) => {
    // The middleware build disables Vite HMR. The arena uses its own Socket.IO connection.
    if (error.message === 'WebSocket closed without opened.' && error.stack?.includes('/@vite/client'))
      return;
    faults.push(error.message);
  });
  return faults;
}

test('mock gift updates the stage animation, health, feed and leaderboard', async ({
  page,
  browser,
  request,
}) => {
  const data = await (await request.get('/api/admin', { headers: auth })).json();
  const settings = data.settings;
  settings.fighters.a.enabledAbilities = ['giant'];
  settings.fighters.b.enabledAbilities = [];
  expect((await request.post('/api/admin/config', { headers: auth, data: settings })).ok()).toBeTruthy();
  await request.post('/api/admin/command', { headers: auth, data: { action: 'restart' } });
  await page.addInitScript(() => {
    const effects: unknown[] = [];
    (window as Window & { arenaEffects?: unknown[] }).arenaEffects = effects;
    window.addEventListener('arena:effect', (event) => effects.push((event as CustomEvent).detail));
  });
  await page.goto('/game');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('[data-phase="FIGHTING"]')).toBeVisible();
  const admin = await browser.newPage();
  await admin.goto(new URL('/admin', page.url()).href);
  await admin.getByLabel('Admin access token').fill('arena-e2e-token-for-local-verification');
  await admin.getByRole('button', { name: 'Unlock control room' }).click();
  await expect(admin.getByRole('heading', { name: 'Mock LIVE events' })).toBeVisible();
  await admin.getByLabel('Viewer', { exact: true }).fill('E2E-Rook');
  await admin.getByLabel('Gift', { exact: true }).selectOption('galaxy');
  await admin.getByRole('button', { name: 'Send gift' }).click();
  await expect(admin.getByRole('status')).toHaveText('assigned · queued');
  await expect
    .poll(async () => {
      const effects = await page.evaluate(
        () => (window as Window & { arenaEffects?: Effect[] }).arenaEffects ?? [],
      );
      return (
        effects.some((effect) => effect.type === 'strike' && effect.kind === 'slam') &&
        effects.some(
          (effect) => effect.type === 'impact' && effect.team === 'a' && (effect.damage ?? 0) > 0,
        )
      );
    })
    .toBe(true);
  await expect
    .poll(async () => Number(await page.locator('[data-team=b]').getAttribute('data-health')))
    .toBeLessThan(1000);
  await expect(page.locator('.stage-feed')).toContainText('E2E-Rook sent Galaxy');
  await expect(page.locator('.supporters')).toContainText('E2E-Rook');
  await admin.close();
});
test('WebSocket reconnects and restores the current snapshot after capture goes offline', async ({
  page,
  context,
}) => {
  await page.goto('/game?broadcast=1');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('.field-status')).toHaveText('FIGHTING');
  const recordedHealth = await page.locator('[data-team=b]').getAttribute('data-health');
  await context.setOffline(true);
  await expect(page.locator('.field-status')).toHaveText('RECONNECTING', { timeout: 12_000 });
  await context.setOffline(false);
  await expect(page.locator('.field-status')).toHaveText('FIGHTING', { timeout: 12_000 });
  await expect(page.locator('[data-team=b]')).toHaveAttribute('data-health', recordedHealth!);
  await expect(page.getByRole('navigation')).toHaveCount(0);
});
test('admin requires authentication and validates malformed configuration', async ({ request }) => {
  expect((await request.post('/api/admin/command', { data: { action: 'pause' } })).status()).toBe(401);
  const rejected = await request.post('/api/admin/config', { headers: auth, data: { duration: -1 } });
  expect(rejected.status()).toBe(400);
});
test('portrait safe areas fit the viewport and support transparency', async ({ page, request }) => {
  const { settings } = await (await request.get('/api/admin', { headers: auth })).json();
  const configured = await request.post('/api/admin/config', {
    headers: auth,
    data: { ...settings, safeBottom: 18, safeRight: 18 },
  });
  expect(configured.ok()).toBeTruthy();
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.goto('/game?broadcast=1&transparent=1');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('.stage')).toHaveCSS('--safe-right', '18%');
  const result = await page.evaluate(() => {
    const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    return {
      background: getComputedStyle(document.documentElement).backgroundColor,
      width: bounds('.stage').width,
      height: bounds('.stage').height,
      contentFits: bounds('.stream-guide').bottom <= bounds('.stage-safe').bottom,
      scrollHeight: document.documentElement.scrollHeight,
    };
  });
  expect(result).toEqual({
    background: 'rgba(0, 0, 0, 0)',
    width: 1080,
    height: 1920,
    contentFits: true,
    scrollHeight: 1920,
  });
});

test('the roster switches both live fighters and uses their own gift skills', async ({
  page,
  browser,
  request,
}) => {
  const { settings } = await (await request.get('/api/admin', { headers: auth })).json();
  expect(
    (
      await request.post('/api/admin/config', {
        headers: auth,
        data: {
          ...settings,
          safeBottom: 8,
          safeRight: 8,
        },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto('/game');
  const faults = trackPageFaults(page);
  await expect(page.locator('canvas')).toBeVisible();
  const admin = await browser.newPage();
  await admin.goto(new URL('/admin', page.url()).href);
  await admin.getByLabel('Admin access token').fill('arena-e2e-token-for-local-verification');
  await admin.getByRole('button', { name: 'Unlock control room' }).click();
  await admin.getByRole('button', { name: 'Fighters', exact: true }).click();
  await expect(admin.locator('.roster-card')).toHaveCount(6);
  await admin.getByRole('button', { name: 'Pick Nyx for Team 1' }).click();
  await admin.getByRole('button', { name: 'Pick Tide for Team 2' }).click();
  await admin.getByRole('button', { name: 'Save configuration' }).click();
  await expect(admin.getByRole('status')).toHaveText('Settings saved');
  await expect(page.locator('.fighter-hud[data-team=a] h2')).toHaveText('Nyx');
  await expect(page.locator('.fighter-hud[data-team=b] h2')).toHaveText('Tide');
  await expect(page.locator('.stream-gifts')).toContainText('Crescent Cut / Riptide Bolt');
  await expect(page.locator('.stream-gifts')).toContainText('Nightfall / Tidal Crush');
  expect(faults).toEqual([]);
  await admin.close();
});

test('browser audio follows a themed charge, release, and hit after unmuting', async ({
  page,
  request,
}) => {
  const { settings, characters } = await (await request.get('/api/admin', { headers: auth })).json();
  const setup = (id: string, enabledAbilities: string[]) => {
    const fighter = characters[id];
    return {
      characterId: id,
      enabledAbilities,
      cooldowns: {},
      health: fighter.health,
      damage: fighter.damage,
      attackEvery: fighter.attackEvery,
      transformationDamage: fighter.transformation.damage,
      transformationSpeed: fighter.transformation.speed,
      transformationDuration: fighter.transformation.duration,
    };
  };
  const config = {
    ...settings,
    demo: false,
    fighters: { a: setup('ember', ['solar-drop']), b: setup('tide', []) },
  };
  expect((await request.post('/api/admin/config', { headers: auth, data: config })).ok()).toBeTruthy();
  await page.addInitScript(() => {
    const telemetry = window as typeof window & { battleAudioStarts: number; themedEffects: Effect[] };
    telemetry.battleAudioStarts = 0;
    telemetry.themedEffects = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      if (this.buffer) telemetry.battleAudioStarts++;
      return start.apply(this, args);
    };
    window.addEventListener('arena:effect', (event) =>
      telemetry.themedEffects.push((event as CustomEvent).detail),
    );
  });
  const faults = trackPageFaults(page);
  await page.goto('/game');
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Unmute', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Mute', exact: true })).toBeVisible();
  await expect(page.locator('[data-phase="FIGHTING"]')).toBeVisible();
  expect(
    (
      await request.post('/api/admin/command', {
        headers: auth,
        data: { action: 'ability', team: 'a', ability: 'solar-drop' },
      })
    ).ok(),
  ).toBeTruthy();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const telemetry = window as typeof window & {
          battleAudioStarts: number;
          themedEffects: Effect[];
        };
        return {
          audio: telemetry.battleAudioStarts >= 3,
          impact: telemetry.themedEffects.some(
            (e) => e.type === 'impact' && e.theme === 'flame' && e.abilityId === 'solar-drop',
          ),
          burn: telemetry.themedEffects.some((e) => e.type === 'impact' && e.status === 'burn'),
        };
      }),
    )
    .toEqual({ audio: true, impact: true, burn: true });
  expect(faults).toEqual([]);
});
