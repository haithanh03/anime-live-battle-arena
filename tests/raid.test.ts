import { describe, expect, it } from 'vitest';
import { ArenaSession, validateSettings } from '../apps/backend/src/session';
import { defaults } from '../packages/game-config/src/index';
import type { Effect } from '../packages/shared/src/index';

function raid(allies: string[]) {
  const session = new ArenaSession();
  session.configure({ ...structuredClone(defaults), battleMode: 'raid', raidAllies: allies });
  session.battle.start();
  return session;
}
describe('boss raid', () => {
  it('runs solo or with five autonomous allies, persists attacks and absorbs the raid pulse', () => {
    expect(raid([]).snapshot().raid?.allies).toEqual([]);
    const session = raid(['volt', 'nyx', 'ember', 'tide', 'zephyr']);
    const events: Effect[] = [];
    session.battle.onEffect = (e) => events.push(e);
    const before = session.frame().raid!;
    const bossStart = session.battle.view('b').health;
    expect(bossStart).toBeGreaterThanOrEqual(6500);
    for (let i = 0; i < 208; i++) session.battle.tick();
    const volley = events.filter((e) => e.abilityId === 'raid-assist');
    expect(volley.map((e) => e.heroId)).toEqual(['rook', 'volt', 'nyx', 'ember', 'tide', 'zephyr']);
    expect(session.battle.view('b').health).toBeLessThan(bossStart - 200);
    for (let i = 208; i < 630; i++) session.battle.tick();
    expect(session.frame().raid!.allies).toHaveLength(5);
    expect(session.frame().raid!.allies[0].x).not.toBe(before.allies[0].x);
    expect(new Set(events.filter((e) => e.abilityId === 'raid-assist').map((e) => e.label)).size).toBe(
      6,
    );
    expect(events.filter((e) => e.abilityId === 'eclipse-pulse').map((e) => e.type)).toEqual([
      'cast',
      'strike',
    ]);
    expect(session.battle.damage.a).toBeGreaterThan(0);
    expect(session.battle.damage.b).toBeGreaterThan(0);
    const restored = new ArenaSession();
    restored.restore(JSON.parse(JSON.stringify(session.checkpoint())));
    const saved = session.battle.checkpoint();
    expect(restored.battle.checkpoint()).toMatchObject({
      companions: saved.companions,
      raidVolleyAt: saved.raidVolleyAt,
      titanReady: saved.titanReady,
      titanTurn: saved.titanTurn,
      titanCast: saved.titanCast,
      titanCooldowns: saved.titanCooldowns,
      time: saved.time,
      damage: saved.damage,
      phase: saved.phase,
    });
    expect(restored.snapshot().raid).toEqual(session.snapshot().raid);
    for (const team of ['a', 'b'] as const)
      expect(restored.battle.view(team).health).toBe(session.battle.view(team).health);
    restored.configure(structuredClone(defaults));
    expect(restored.frame().raid).toBeUndefined();
  });
  it.each([
    [100, 0, 100, 'a', 'boss-defeated'],
    [0, 100, 100, 'b', 'party-knocked-out'],
    [700, 10, 0, 'b', 'time-expired'],
  ] as const)('resolves party %i boss %i deadline %i', (party, boss, deadline, winner, outcome) => {
    const { battle } = raid([]);
    const state = battle.checkpoint();
    state.phase = 'FIGHTING';
    state.phaseUntil = deadline;
    state.fighters.a.health = party;
    state.fighters.b.health = boss;
    battle.restore(state);
    battle.tick();
    expect(battle.winner).toBe(winner);
    expect(battle.raidView?.outcome).toBe(outcome);
    expect(battle.phase).toBe('ROUND_END');
  });
  it('hits only heroes in the marked zone and continues after the leader is knocked out', () => {
    const { battle } = raid(['nyx', 'tide']);
    const state = battle.checkpoint();
    state.phase = 'FIGHTING';
    state.phaseUntil = 60;
    state.fighters.a.health = 40;
    state.companions[0] = { ...state.companions[0], x: 165, y: 407, health: 50 };
    state.companions[1] = { ...state.companions[1], x: 570, y: 550 };
    state.titanCast = {
      id: 'meteor-fall',
      zones: [{ center: { x: 165, y: 407 }, radius: 165 }],
      multiplier: 1,
      strikesAt: 0,
    };
    battle.restore(state);
    battle.tick();
    expect(battle.view('a').health).toBe(0);
    expect(battle.raidView).toMatchObject({ partySize: 3, outcome: undefined });
    expect(battle.raidView!.allies.map((hero) => hero.health)).toEqual([1080]);
    expect(battle.winner).toBeNull();
    expect(battle.phase).toBe('FIGHTING');
    const events: Effect[] = [];
    battle.onEffect = (event) => events.push(event);
    for (let i = 0; i < 270; i++) battle.tick();
    const remaining = events.filter((e) => e.abilityId === 'raid-assist');
    expect(remaining.length).toBeGreaterThan(0);
    expect(new Set(remaining.map((e) => e.label))).toEqual(new Set(['Tide']));
    expect(battle.phase).toBe('FIGHTING');
  });

  it('deals heavy area damage and knocks living heroes away from the blast', () => {
    const { battle } = raid(['nyx']);
    const state = battle.checkpoint();
    state.phase = 'FIGHTING';
    state.phaseUntil = 60;
    state.fighters.a.point = { x: 300, y: 400 };
    state.companions[0] = { ...state.companions[0], x: 180, y: 410 };
    state.titanCast = {
      id: 'total-eclipse',
      zones: [
        { center: { x: 370, y: 400 }, radius: 330 },
        { center: { x: 325, y: 410 }, radius: 236 },
      ],
      multiplier: 1,
      strikesAt: 0,
    };
    battle.restore(state);
    battle.tick();
    const after = battle.checkpoint();
    expect(battle.view('a').health).toBe(791);
    expect(after.fighters.a.velocity.x).toBeLessThan(-20);
    expect(after.companions[0].recoil.x).toBeLessThan(-20);
    expect(battle.raidView!.allies[0].health).toBeGreaterThan(710);
    expect(battle.raidView!.allies[0].health).toBeLessThan(750);
  });

  it('casts four independent attacks and routes Team 2 gifts to Titan skills', () => {
    const session = raid(['tide']);
    const { battle } = session;
    expect(session.mock({ eventType: 'comment', comment: '!team2' })).toBe('assigned');
    expect(session.mock({ giftId: 'lion' })).toBe('queued');
    expect(battle.queue[0].ability).toBe('total-eclipse');
    expect(session.snapshot().gifts.find((gift) => gift.id === 'lion')?.b).toBe('Total Eclipse');
    const casts = new Set<string>();
    battle.onEffect = (event) => {
      if (event.team === 'b' && event.type === 'cast' && event.zones) casts.add(event.abilityId!);
      if (event.team === 'b' && event.type === 'cast') expect(event.zones?.length).toBeGreaterThan(0);
    };
    for (let i = 0; i < 2150; i++) battle.tick();
    expect(casts).toEqual(new Set(['eclipse-pulse', 'meteor-fall', 'solar-cleave', 'total-eclipse']));
  });

  it('rejects unknown heroes and removes duplicate slots and the leader', () => {
    expect(validateSettings({ ...defaults, raidAllies: ['nyx', 'rook', 'nyx'] }).raidAllies).toEqual([
      'nyx',
    ]);
    expect(() => validateSettings({ ...defaults, raidAllies: ['missing'] })).toThrow();
  });
});
