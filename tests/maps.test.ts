import { describe, expect, it } from 'vitest';
import { defaults } from '../packages/game-config/src/index';
import { Battle } from '../packages/game-engine/src/index';
import { arenaMaps, mapIds, type MapId } from '../packages/shared/src/maps';
import { validateSettings } from '../apps/backend/src/session';

function fight(map: MapId | 'rotate') {
  const settings = structuredClone(defaults);
  settings.arenaMap = map;
  settings.fighters.a.enabledAbilities = [];
  settings.fighters.b.enabledAbilities = [];
  const battle = new Battle(settings);
  battle.start();
  return battle;
}
function position(map: MapId, x: number, y: number, vx: number, vy: number) {
  const battle = fight(map);
  const state = battle.checkpoint();
  state.phase = 'FIGHTING';
  state.phaseUntil = 180;
  Object.assign(state.fighters.a, { point: { x, y }, velocity: { x: vx, y: vy } });
  battle.restore(state);
  return battle;
}

describe('arena maps', () => {
  it('rotates all arenas, pins the next round and restores pending choices independently', () => {
    const fight1 = fight('rotate');
    const order = [fight1.mapId];
    for (let i = 0; i < mapIds.length; i++) {
      fight1.restart();
      order.push(fight1.mapId);
    }
    expect(order).toEqual([...mapIds, mapIds[0]]);
    fight1.configure({ ...fight1.settings, arenaMap: 'forge' });
    expect(fight1.mapId).toBe('moonblossom');
    const recovered = fight('forge');
    recovered.restore(JSON.parse(JSON.stringify(fight1.checkpoint())));
    expect(recovered.mapId).toBe('moonblossom');
    recovered.restart();
    recovered.restart();
    expect(recovered.mapId).toBe('forge');
    const { mapId, ...legacy } = recovered.checkpoint();
    expect(mapId).toBe('forge');
    recovered.restore(legacy as ReturnType<Battle['checkpoint']>);
    expect(recovered.mapId).toBe('grid');
    const { arenaMap, ...oldSettings } = defaults;
    expect(validateSettings(oldSettings).arenaMap).toBe(arenaMap);
  });

  it.each(['moonblossom', 'forge'] as const)(
    'rebounds from the visible pad on %s without damage',
    (map) => {
      const pad = arenaMaps[map].pads[0];
      const battle = position(map, pad.x - pad.radius - 78, pad.y, 4, 0);
      for (let i = 0; i < 4; i++) battle.tick();
      expect(battle.checkpoint().fighters.a.velocity.x).toBeLessThan(-1);
      expect(battle.damage).toEqual({ a: 0, b: 0 });
    },
  );

  it('drifts in opposite directions in the two tidal lanes and coasts longer on ice', () => {
    const motion = (map: MapId, y: number, speed: number) => {
      const b = position(map, 245, y, 0, speed);
      for (let i = 0; i < 5; i++) b.tick();
      return b.checkpoint().fighters.a.velocity;
    };
    expect(motion('tide', 191, 3).x).toBeGreaterThan(0.1);
    expect(motion('tide', 459, 3).x).toBeLessThan(-0.1);
    expect(motion('tide', 320, 3).x).toBeCloseTo(0);
    expect(motion('frost', 300, 12).y).toBeGreaterThan(motion('grid', 300, 12).y + 0.5);
  });
});
