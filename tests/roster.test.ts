import { describe, expect, it } from 'vitest';
import { ArenaSession, validateSettings } from '../apps/backend/src/session';
import { characters, defaults, fighterSettings, gifts } from '../packages/game-config/src/index';

describe('fighter roster', () => {
  it.each(['ember', 'tide', 'nyx', 'zephyr'])(
    'routes every sample gift to the equipped %s loadout',
    (id) => {
      const fighter = characters[id];
      const arena = new ArenaSession();
      arena.configure({
        ...defaults,
        fighters: { ...defaults.fighters, b: fighterSettings(fighter) },
      });
      expect(arena.battle.view('b')).toMatchObject({ characterId: id, health: fighter.health });
      expect(arena.mock({ userId: id, eventType: 'comment', comment: `!${id}` })).toBe('assigned');
      expect(arena.mock({ userId: id, eventType: 'comment', comment: `!${id}` })).toBe(
        'already on team',
      );

      for (const gift of gifts) {
        expect(arena.mock({ userId: id, giftId: gift.id })).toBe('queued');
      }

      const snapshot = arena.snapshot();
      expect(snapshot.members).toEqual({ a: 0, b: 1 });
      expect(snapshot.top.b[0].gifts).toBe(gifts.length);
      expect(snapshot.queue.map((action) => action.ability).sort()).toEqual(
        Object.values(fighter.giftAbilities).sort(),
      );
      expect(snapshot.gifts).toContainEqual(
        expect.objectContaining({
          id: 'lion',
          b: fighter.abilities.find((ability) => ability.id === fighter.giftAbilities.ultimate)?.name,
        }),
      );
    },
  );

  it('adds new defaults to old settings once and preserves custom or deleted mappings', () => {
    const { initializedGiftCharacters, ...legacy } = structuredClone(defaults);
    expect(initializedGiftCharacters).toContain('nyx');
    legacy.mappings = legacy.mappings.filter(
      (mapping) =>
        mapping.characterId === 'volt' || (mapping.characterId === 'rook' && mapping.giftId !== 'rose'),
    );
    const customGift = legacy.mappings.find(
      (mapping) => mapping.characterId === 'volt' && mapping.giftId === 'lion',
    )!;
    customGift.giftId = 'regional-lion';
    const updated = validateSettings(legacy);
    expect(updated.mappings).toContainEqual(customGift);
    expect(
      updated.mappings.some((mapping) => mapping.characterId === 'rook' && mapping.giftId === 'rose'),
    ).toBe(false);
    expect(updated.mappings.filter((mapping) => mapping.characterId === 'nyx')).toHaveLength(8);
    updated.mappings = updated.mappings.filter((mapping) => mapping.characterId !== 'nyx');
    expect(validateSettings(updated).mappings.some((mapping) => mapping.characterId === 'nyx')).toBe(
      false,
    );
  });

  it('upgrades complete legacy loadouts once while keeping manual exclusions', () => {
    const legacy = structuredClone(defaults);
    for (const fighter of Object.values(legacy.fighters)) {
      delete fighter.techniqueCatalogVersion;
      fighter.enabledAbilities = Object.values(characters[fighter.characterId].giftAbilities);
    }
    legacy.fighters.b.enabledAbilities.pop();
    const upgraded = validateSettings(legacy);
    expect(upgraded.fighters.a.enabledAbilities).toContain('spring-driver');
    expect(upgraded.fighters.b.enabledAbilities).not.toContain('twin-comet');
    upgraded.fighters.a.enabledAbilities = upgraded.fighters.a.enabledAbilities.filter(
      (id) => id !== 'spring-driver',
    );
    expect(validateSettings(upgraded).fighters.a.enabledAbilities).not.toContain('spring-driver');
  });

  it('assigns a swapped original fighter name to the matching team', () => {
    const arena = new ArenaSession();
    arena.configure({
      ...defaults,
      fighters: { a: fighterSettings(characters.volt), b: fighterSettings(characters.rook) },
    });
    expect(arena.mock({ userId: 'rook-fan', eventType: 'comment', comment: '!rook' })).toBe('assigned');
    expect(arena.mock({ userId: 'rook-fan', giftId: 'rose' })).toBe('queued');
    expect(arena.snapshot().queue[0]).toMatchObject({ team: 'b', ability: 'punch' });
  });
});
