import { describe, expect, it } from 'vitest';
import { defaults } from '../packages/game-config/src/index';
import { Battle, calculateDamage, healTo, segmentHits } from '../packages/game-engine/src/index';
import { arenaSize, type Effect } from '../packages/shared/src/index';

function battle(overrides: Partial<typeof defaults> = {}) {
  const simulation = new Battle({ ...structuredClone(defaults), ...overrides }, () => 0.99);
  const events: Effect[] = [];
  simulation.onEffect = (effect) => events.push(effect);
  simulation.start();
  return { simulation, events };
}
function ticks(simulation: Battle, count: number) {
  for (let i = 0; i < count; i++) simulation.tick();
}

describe('authoritative combat', () => {
  it('applies clamped damage, defense, transformation bonuses, and critical hits', () => {
    expect(calculateDamage(100, 0.2, 0.25, false)).toBe(100);
    expect(calculateDamage(100, 0.2, 0.25, true)).toBe(150);
    expect(healTo(995, 1000, 32)).toBe(1000);
    expect(healTo(960, 1000, 32)).toBe(992);
  });
  it('uses swept circular collision and rejects targets behind a finite attack', () => {
    expect(segmentHits({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 25, y: 7 }, 8)).toBe(true);
    expect(segmentHits({ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 61, y: 0 }, 8)).toBe(false);
    expect(segmentHits({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }, 2)).toBe(true);
  });
  it('keeps both fighters inside the arena through continuous combat and wall collisions', () => {
    const { simulation } = battle();
    for (let i = 0; i < 1_500; i++) {
      simulation.tick();
      for (const team of ['a', 'b'] as const) {
        const fighter = simulation.view(team);
        expect(fighter.x).toBeGreaterThanOrEqual(arenaSize.radius - 1);
        expect(fighter.x).toBeLessThanOrEqual(arenaSize.width - arenaSize.radius + 1);
        expect(fighter.y).toBeGreaterThanOrEqual(arenaSize.radius - 1);
        expect(fighter.y).toBeLessThanOrEqual(arenaSize.height - arenaSize.radius + 1);
      }
    }
  });
  it('coasts at a readable pace and separates after contact without passive damage', () => {
    const settings = structuredClone(defaults);
    settings.fighters.a.enabledAbilities = settings.fighters.b.enabledAbilities = [];
    const { simulation, events } = battle(settings);
    ticks(simulation, 180);
    const travelled = { a: 0, b: 0 };
    let firstClash = -1;
    let farthestAfterContact = 0;
    for (let i = 0; i < 360; i++) {
      const before = { a: simulation.view('a'), b: simulation.view('b') };
      simulation.tick();
      for (const team of ['a', 'b'] as const) {
        const after = simulation.view(team);
        travelled[team] += Math.hypot(before[team].x - after.x, before[team].y - after.y);
      }
      if (events.some((e) => e.type === 'clash') && firstClash < 0) firstClash = i;
      if (firstClash >= 0 && i - firstClash < 24) {
        const a = simulation.view('a'),
          b = simulation.view('b');
        farthestAfterContact = Math.max(farthestAfterContact, Math.hypot(a.x - b.x, a.y - b.y));
      }
      if (i === firstClash && firstClash >= 0) {
        simulation.restore(JSON.parse(JSON.stringify(simulation.checkpoint())));
      }
    }
    expect(firstClash).toBeGreaterThan(20);
    expect(firstClash).toBeLessThan(48);
    expect(events.filter((e) => e.type === 'clash').length).toBeGreaterThanOrEqual(1);
    expect(farthestAfterContact).toBeGreaterThan(2 * arenaSize.radius + 80);
    for (const length of Object.values(travelled)) {
      expect(length / 360).toBeGreaterThan(2.5);
      expect(length / 360).toBeLessThan(5.2);
    }
    expect(simulation.damage).toEqual({ a: 0, b: 0 });
  });
  it('preserves tangential drift on a glancing collision and mirrors only the wall normal', () => {
    const { simulation } = battle();
    const state = simulation.checkpoint();
    state.phase = 'FIGHTING';
    state.phaseUntil = 180;
    state.fighters.a.point = { x: 245, y: 300 };
    state.fighters.b.point = { x: 396, y: 300 };
    state.fighters.a.velocity = { x: 3.6, y: 1.7 };
    state.fighters.b.velocity = { x: -3.6, y: 1.7 };
    simulation.restore(state);
    simulation.tick();
    const hit = simulation.checkpoint();
    expect(hit.fighters.a.velocity.x).toBeLessThan(-2);
    expect(hit.fighters.b.velocity.x).toBeGreaterThan(2);
    for (const fighter of Object.values(hit.fighters)) expect(fighter.velocity.y).toBeCloseTo(1.7, 1);
    hit.fighters.a.point = { x: arenaSize.radius + 0.4, y: 240 };
    hit.fighters.a.velocity = { x: -0.8, y: 3.8 };
    simulation.restore(hit);
    simulation.tick();
    expect(simulation.checkpoint().fighters.a.velocity.x).toBeCloseTo(0.8, 1);
    expect(simulation.checkpoint().fighters.a.velocity.y).toBeCloseTo(3.8, 1);
  });
  it('checks projectile hitboxes before applying damage and emits the impact', () => {
    const { simulation, events } = battle();
    ticks(simulation, 183);
    simulation.enqueue(simulation.action('test-blast', 'b', 'blast', 'Tester'));
    ticks(simulation, 110);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'impact', team: 'b', damage: expect.any(Number) }),
      ]),
    );
    expect(simulation.view('a').health).toBeLessThan(1000);
  });
  it('waits for cooldown, prioritizes heavier actions and serializes cinematics', () => {
    const { simulation, events } = battle();
    simulation.enqueue(simulation.action('rose', 'a', 'punch', 'R', { count: 2 }));
    simulation.enqueue(simulation.action('lion-a', 'a', 'skybreaker', 'R'));
    simulation.enqueue(simulation.action('lion-b', 'b', 'spirit', 'V'));
    ticks(simulation, 230);
    expect(events.filter((e) => e.type === 'cast' && e.major).map((e) => e.label)).toEqual([
      'Skybreaker Fist',
    ]);
    ticks(simulation, 80);
    expect(events.filter((e) => e.type === 'cast' && e.major).map((e) => e.label)).toEqual([
      'Skybreaker Fist',
      'Spirit Sphere',
    ]);
    const initialCount = simulation.queue.find((item) => item.id === 'rose')?.count ?? 0;
    ticks(simulation, 15);
    expect(simulation.queue.find((item) => item.id === 'rose')?.count ?? 0).toBe(initialCount);
    ticks(simulation, 130);
    expect(simulation.queue.find((item) => item.id === 'rose')).toBeUndefined();
  });
  it('applies an awakening and expires the configured temporary form', () => {
    const settings = structuredClone(defaults);
    settings.fighters.a.transformationDuration = 0.8;
    const { simulation, events } = battle(settings);
    simulation.addEnergy('a', settings.energyThreshold);
    ticks(simulation, 251);
    expect(simulation.view('a').form).toBe('White Awakening');
    expect(simulation.view('a').bonus).toBe(0.25);
    expect(events.some((event) => event.type === 'transform')).toBe(true);
    ticks(simulation, 60);
    expect(simulation.view('a').empowered).toBe(false);
  });
  it('finishes round, records draws, and starts the next round automatically', () => {
    const settings = structuredClone(defaults);
    settings.fighters.a.enabledAbilities = [];
    settings.fighters.b.enabledAbilities = [];
    const { simulation } = battle({ ...settings, duration: 5, intermission: 1 });
    ticks(simulation, 490);
    expect(simulation.phase).toBe('ROUND_END');
    expect(simulation.winner).toBe('draw');
    ticks(simulation, 325);
    expect(simulation.round).toBe(2);
    expect(simulation.phase).toBe('COUNTDOWN');
    expect(simulation.view('a').health).toBe(1000);
  });
  it('carries an uncast gift through intermission into a fresh fight', () => {
    const { simulation } = battle({ duration: 5, intermission: 1 });
    ticks(simulation, 485);
    expect(simulation.phase).toBe('ROUND_END');
    simulation.enqueue(simulation.action('late', 'a', 'skybreaker', 'Late viewer'));
    ticks(simulation, 330);
    expect(simulation.queue.some((action) => action.id === 'late')).toBe(true);
    ticks(simulation, 190);
    expect(simulation.queue.some((action) => action.id === 'late')).toBe(false);
  });
});
