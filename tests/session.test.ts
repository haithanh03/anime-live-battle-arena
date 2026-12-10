import { describe, expect, it } from 'vitest';
import { ArenaSession, validateSettings } from '../apps/backend/src/session';
import { defaults } from '../packages/game-config/src/index';

const settings = () => structuredClone(defaults);
function join(session: ArenaSession, team = 1, userId = 'rook-fan') {
  return session.mock({ userId, eventType: 'comment', comment: `!team${team}` });
}
describe('live ingestion and recovery', () => {
  it('resolves a gift against the sender’s team and the actual catalog id', () => {
    const arena = new ArenaSession();
    expect(join(arena)).toBe('assigned');
    expect(arena.mock({ userId: 'rook-fan', eventId: 'g1', giftId: 'galaxy' })).toBe('queued');
    expect(arena.mock({ userId: 'rook-fan', eventId: 'g1', giftId: 'galaxy' })).toBe('duplicate');
    expect(arena.battle.queue).toMatchObject([{ team: 'a', ability: 'giant', count: 1 }]);
    expect(arena.snapshot().top.a[0].gifts).toBe(1);
    expect(arena.mock({ userId: 'rook-fan', giftId: 'region-id', giftName: 'Galaxy' })).toBe('unmapped');
  });
  it('uses name matching only for catalog rows without an ID', () => {
    const config = settings();
    config.mappings.find((row) => row.abilityId === 'giant')!.giftId = undefined;
    const arena = new ArenaSession(config);
    join(arena);
    expect(arena.mock({ userId: 'rook-fan', giftId: 'regional-galaxy', giftName: 'GALAXY' })).toBe(
      'queued',
    );
    expect(arena.battle.queue[0].ability).toBe('giant');
  });
  it('aggregates cumulative gift streaks once, including out-of-order counts', () => {
    const arena = new ArenaSession();
    join(arena);
    const partial = { userId: 'rook-fan', streakId: 'streak-1', giftId: 'rose' };
    expect(arena.mock({ ...partial, repeatCount: 7, repeatEnd: false })).toBe('streak pending');
    expect(arena.mock({ ...partial, eventType: 'gift_streak', repeatCount: 3 })).toBe('queued');
    expect(arena.mock({ ...partial, eventType: 'gift_streak', repeatCount: 7 })).toBe(
      'already completed streak',
    );
    expect(arena.battle.queue[0].count).toBe(7);
    expect(arena.snapshot().roundTop.a[0].score).toBe(7);
  });
  it('enforces switch cooldown and keeps points with the team that received the gift', () => {
    const config = settings();
    const arena = new ArenaSession(config);
    join(arena);
    arena.mock({ userId: 'rook-fan' });
    expect(arena.mock({ userId: 'rook-fan', eventType: 'comment', comment: '!switch' })).toBe(
      'switch cooldown',
    );
    arena.configure({ ...config, switchCooldown: 0 });
    expect(arena.mock({ userId: 'rook-fan', eventType: 'comment', comment: '!switch' })).toBe(
      'assigned',
    );
    arena.mock({ userId: 'rook-fan' });
    const snapshot = arena.snapshot();
    expect(snapshot.members).toEqual({ a: 0, b: 1 });
    expect(snapshot.top.a[0].gifts).toBe(1);
    expect(snapshot.top.b[0].gifts).toBe(1);
  });
  it('preserves the total of concurrent gifts through action aggregation', async () => {
    const arena = new ArenaSession();
    join(arena);
    const outcomes = await Promise.all(
      Array.from({ length: 175 }, (_, index) =>
        Promise.resolve().then(() =>
          arena.mock({ userId: 'rook-fan', eventId: `r${index}`, repeatCount: 2 }),
        ),
      ),
    );
    expect(outcomes.every((status) => status === 'queued')).toBe(true);
    expect(arena.battle.queue).toHaveLength(1);
    expect(arena.battle.queue[0].count).toBe(350);
    expect(arena.snapshot().contribution.a).toBe(350);
  });
  it('recovers deduplication, queue, fighter state, and leaderboard from a JSON checkpoint', () => {
    const arena = new ArenaSession();
    arena.battle.start();
    join(arena);
    arena.mock({ userId: 'rook-fan', eventId: 'persisted', repeatCount: 4 });
    for (let i = 0; i < 220; i++) arena.battle.tick();
    const saved = JSON.parse(JSON.stringify(arena.checkpoint()));
    const restored = new ArenaSession();
    restored.restore(saved);
    expect(restored.battle.phase).toBe(arena.battle.phase);
    expect(restored.battle.view('a')).toEqual(arena.battle.view('a'));
    expect(restored.snapshot().top).toEqual(arena.snapshot().top);
    expect(restored.battle.queue).toEqual(arena.battle.queue);
    expect(restored.mock({ userId: 'rook-fan', eventId: 'persisted' })).toBe('duplicate');
  });
  it('rejects invalid streaks, numeric settings, and ability references', () => {
    const arena = new ArenaSession();
    expect(() => arena.mock({ eventType: 'gift_streak', repeatEnd: false })).toThrow();
    expect(() => validateSettings({ ...settings(), duration: -1 })).toThrow();
    const config = settings();
    config.mappings[0].abilityId = 'missing-ability';
    expect(() => validateSettings(config)).toThrow(/existing character abilities/);
  });
});
