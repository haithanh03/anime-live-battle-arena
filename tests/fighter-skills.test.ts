import { describe, expect, it } from 'vitest';
import { characters, defaults, fighterSettings } from '../packages/game-config/src/index';
import { Battle } from '../packages/game-engine/src/index';
import { arenaSize, type Effect, type Team } from '../packages/shared/src/index';
import { renderCue } from '../apps/game-client/src/sound-design';

function duel(first: string, second: string, a: string[], b: string[] = [], separation = 208) {
  const battle = new Battle(
    {
      ...defaults,
      fighters: {
        a: { ...fighterSettings(characters[first]), enabledAbilities: a },
        b: { ...fighterSettings(characters[second]), enabledAbilities: b },
      },
    },
    () => 0.99,
  );
  const effects: Effect[] = [];
  battle.onEffect = (effect) => effects.push(effect);
  battle.start();
  const state = battle.checkpoint();
  state.time = 3;
  state.phase = 'FIGHTING';
  state.phaseUntil = 183;
  state.fighters.a.point = { x: 215, y: 310 };
  state.fighters.b.point = { x: 215 + separation, y: 310 };
  state.fighters.a.autoAt = 190;
  state.fighters.b.autoAt = 190;
  battle.restore(state);
  const tick = (steps: number) => {
    for (let i = 0; i < steps; i++) battle.tick();
  };
  const cast = (team: Team, ability: string) => {
    expect(battle.enqueue(battle.action(`${team}-${ability}`, team, ability, 'test'))).toBe(true);
  };
  return { battle, effects, tick, cast };
}

describe('character-specific combat mechanics', () => {
  it.each(Object.values(characters))(
    'weaves the equipped $name technique into autonomous combat',
    (character) => {
      const simulation = new Battle(
        {
          ...structuredClone(defaults),
          fighters: {
            a: fighterSettings(character),
            b: { ...fighterSettings(characters.tide), enabledAbilities: [] },
          },
        },
        () => 0.99,
      );
      const casts: string[] = [];
      simulation.onEffect = (e) => {
        if (e.type === 'cast' && e.team === 'a') casts.push(e.abilityId!);
      };
      simulation.start();
      for (let tick = 0; tick < 3600 && !casts.includes(character.technique); tick++) simulation.tick();
      expect(casts.slice(0, 2)).toEqual([
        character.giftAbilities.normal,
        character.giftAbilities.normal,
      ]);
      expect(casts).toContain(character.technique);
    },
  );
  it('applies four burn ticks, preserves them on recovery, and credits the original team', () => {
    const { battle, effects, cast, tick } = duel('ember', 'tide', ['solar-drop']);
    cast('a', 'solar-drop');
    tick(51);
    expect(battle.view('b').statuses).toContain('burn');
    const first = effects.find((event) => event.type === 'impact' && event.abilityId === 'solar-drop')!;
    expect(first.theme).toBe('flame');
    battle.restore(JSON.parse(JSON.stringify(battle.checkpoint())));
    tick(170);
    const burnTicks = effects.filter((event) => event.type === 'impact' && event.status === 'burn');
    expect(burnTicks.map(({ damage }) => damage)).toEqual([5, 5, 5, 5]);
    expect(battle.damage.a).toBe((first.damage ?? 0) + 20);
    expect(battle.view('b').statuses).not.toContain('burn');
  });

  it('cleanses active burn on Tide and slows an opponent with Breakwater', () => {
    const { battle, effects, cast, tick } = duel(
      'ember',
      'tide',
      ['solar-drop'],
      ['renewing-current', 'breakwater'],
    );
    cast('a', 'solar-drop');
    tick(50);
    expect(battle.view('b').statuses).toContain('burn');
    cast('b', 'renewing-current');
    tick(68);
    expect(battle.view('b').statuses).not.toContain('burn');
    expect(effects.some(({ type, status }) => type === 'status' && status === 'cleanse')).toBe(true);
    cast('b', 'breakwater');
    tick(55);
    expect(battle.view('a').statuses).toContain('slow');
    tick(185);
    expect(battle.view('a').statuses).not.toContain('slow');
  });

  it('detonates Nyx’s mark once and increases the damaging hit', () => {
    // Start far enough apart for the cut to intercept the incoming fighter before the rebound.
    const marked = duel('nyx', 'tide', ['crescent-cut', 'moonfall'], [], 370);
    marked.cast('a', 'crescent-cut');
    marked.tick(38);
    expect(marked.battle.view('b').statuses).toContain('mark');
    marked.cast('a', 'moonfall');
    marked.tick(51);
    const combo = marked.effects.find(
      (event) => event.type === 'impact' && event.abilityId === 'moonfall',
    )!;
    expect(combo.status).toBe('detonate');
    expect(marked.battle.view('b').statuses).not.toContain('mark');
    const plain = duel('nyx', 'tide', ['moonfall'], [], 370);
    plain.tick(38);
    plain.cast('a', 'moonfall');
    plain.tick(51);
    const separate = plain.effects.find(
      (event) => event.type === 'impact' && event.abilityId === 'moonfall',
    )!;
    expect(combo.damage).toBeGreaterThan(separate.damage!);
  });

  it('pulls the opponent toward Rook on Rubber Dash contact', () => {
    const { battle, effects, cast, tick } = duel('rook', 'tide', ['rubber-dash']);
    cast('a', 'rubber-dash');
    for (let step = 0; step < 55; step++) {
      tick(1);
      if (effects.some((event) => event.type === 'impact' && event.abilityId === 'rubber-dash')) break;
    }
    const impact = effects.find(
      (event) => event.type === 'impact' && event.abilityId === 'rubber-dash',
    )!;
    expect(impact).toBeDefined();
    const opponent = battle.checkpoint().fighters.b;
    const towardRook = { x: impact.from.x - impact.to.x, y: impact.from.y - impact.to.y };
    expect(opponent.velocity.x * towardRook.x + opponent.velocity.y * towardRook.y).toBeGreaterThan(0);
  });

  it('steers Volt shots and reflects Zephyr shots inside the arena', () => {
    const volt = duel('volt', 'tide', ['blast']);
    volt.cast('a', 'blast');
    volt.tick(15);
    const state = volt.battle.checkpoint();
    const missile = state.projectiles[0];
    const initialHeading = Math.atan2(missile.vy, missile.vx);
    state.fighters.b.point.y += 125;
    volt.battle.restore(state);
    volt.tick(5);
    expect(volt.battle.bolts[0].heading).toBeGreaterThan(initialHeading);

    const zephyr = duel('zephyr', 'tide', ['thunder-volley', 'storm-lance']);
    zephyr.cast('a', 'thunder-volley');
    zephyr.tick(14);
    const beforeBounce = zephyr.battle.checkpoint();
    Object.assign(beforeBounce.projectiles[0], { x: arenaSize.width - 4, y: 88, vx: 15, vy: 0 });
    zephyr.battle.restore(beforeBounce);
    zephyr.tick(1);
    expect(zephyr.battle.bolts[0]).toMatchObject({ x: arenaSize.width, heading: Math.PI });
    expect(zephyr.effects.some((event) => event.type === 'ricochet' && event.theme === 'storm')).toBe(
      true,
    );

    const haste = duel('zephyr', 'tide', ['storm-lance']);
    haste.cast('a', 'storm-lance');
    haste.tick(50);
    expect(haste.battle.view('a').statuses).toContain('haste');
  });
});

describe('fighter sound design', () => {
  it('generates distinct voice and phase signals with bounded samples', () => {
    const sampleRate = 24000;
    const cues = Object.values(characters).map((character) =>
      renderCue(character.theme, 'release', character.giftAbilities.ultimate, true, sampleRate),
    );
    const signature = (cue: Float32Array) => Array.from(cue.slice(137, 149)).join(',');
    expect(new Set(cues.map(signature)).size).toBe(6);
    expect(cues.every((cue) => cue.some((sample) => Math.abs(sample) > 0.16))).toBe(true);
    expect(
      cues.every((cue) => cue.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= 0.83)),
    ).toBe(true);
    const charge = renderCue('flame', 'charge', 'solar-drop', true, sampleRate, 0.68);
    expect(charge.length).toBeGreaterThan(cues[0].length);
    expect(signature(charge)).not.toBe(signature(cues[2]));
  });
});
