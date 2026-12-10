import { expect, test } from '@playwright/test';
import { characters, fighterSettings } from '../packages/game-config/src/index';

test('all six techniques show the skill name and draw their own frame on the battle canvas', async ({
  page,
  request,
}) => {
  test.setTimeout(60000);
  const headers = { authorization: 'Bearer arena-e2e-token-for-local-verification' };
  const { settings } = await (await request.get('/api/admin', { headers })).json();
  const faults: string[] = [];
  page.on('pageerror', (e) => {
    if (!e.stack?.includes('/@vite/client')) faults.push(e.message);
  });
  await page.addInitScript(() => {
    const frames: string[] = [];
    Object.assign(window, { techniqueFrames: frames });
    const original = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      image: CanvasImageSource,
      ...coords: number[]
    ) {
      const [sx, sy, sw, sh] = coords;
      if (
        image instanceof HTMLImageElement &&
        image.naturalWidth === 1536 &&
        image.naturalHeight === 1024 &&
        sw === 512 &&
        sh === 512 &&
        this.canvas.getAttribute('aria-label') === 'Animated battle arena'
      )
        frames.push(String(sx) + ',' + String(sy));
      return Reflect.apply(original, this, [image, ...coords]);
    };
  });
  await page.goto('/game?broadcast=1');
  await expect(page.locator('canvas')).toBeVisible();
  for (const [a, b] of [
    ['rook', 'volt'],
    ['ember', 'tide'],
    ['nyx', 'zephyr'],
  ]) {
    const setup = (id: string) => ({
      ...fighterSettings(characters[id]),
      enabledAbilities: [characters[id].technique],
    });
    expect(
      (
        await request.post('/api/admin/config', {
          headers,
          data: { ...settings, demo: false, fighters: { a: setup(a), b: setup(b) } },
        })
      ).ok(),
    ).toBe(true);
    await expect(page.locator('.fighter-hud[data-team=a] h2')).toHaveText(characters[a].name);
    await expect(page.locator('[data-phase="FIGHTING"]')).toBeVisible();
    for (const [team, id] of [
      ['a', a],
      ['b', b],
    ]) {
      const skill = characters[id].abilities.find((move) => move.id === characters[id].technique)!;
      expect(
        (
          await request.post('/api/admin/command', {
            headers,
            data: { action: 'ability', team, ability: skill.id },
          })
        ).ok(),
      ).toBe(true);
      await expect(page.locator(`.fighter-hud[data-team=${team}] .active-skill`)).toHaveText(skill.name);
      const index = ['rook', 'volt', 'ember', 'tide', 'nyx', 'zephyr'].indexOf(id);
      const frame = (index % 3) * 512 + ',' + Math.floor(index / 3) * 512;
      await expect
        .poll(() =>
          page.evaluate(() => (window as unknown as { techniqueFrames: string[] }).techniqueFrames),
        )
        .toContain(frame);
    }
  }
  expect(faults).toEqual([]);
});
