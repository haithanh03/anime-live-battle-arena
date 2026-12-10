import { titanGiftSkill, titanSkills } from '../../../packages/shared/src/raid';
import { createHash, randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { characters } from '../../../packages/game-config/src/index';
import { Battle } from '../../../packages/game-engine/src/index';
import {
  opposite,
  teams,
  type Character,
  type LiveEvent,
  type Pair,
  type Settings,
  type Snapshot,
  type Supporter,
  type Team,
} from '../../../packages/shared/src/index';

export class CharacterService {
  readonly catalog = characters;
  get(id: string) {
    return this.catalog[id];
  }
}
export class CombatService {
  create(settings: Settings) {
    return new Battle(settings);
  }
}
export class AbilityService {
  trigger(battle: Battle, team: Team, ability: string) {
    return battle.enqueue(battle.action(randomUUID(), team, ability, 'Control room'));
  }
}
const teamCommands = new Map<string, Team>([
  ['!team1', 'a'],
  ['!luffy', 'a'],
  ['!team2', 'b'],
  ['!goku', 'b'],
]);
export function isTeamCommand(command: string) {
  return (
    command === '!switch' ||
    teamCommands.has(command) ||
    (command.startsWith('!') && Object.hasOwn(characters, command.slice(1)))
  );
}
export class TeamService {
  resolve(command: string | undefined, roster: Pair<Character>, current?: Team): Team | undefined {
    if (!command) return;
    if (command === '!switch' && current) return opposite(current);
    if (teamCommands.has(command)) return teamCommands.get(command);
    const matching = teams.filter((team) => command === `!${roster[team].id}`);
    if (matching.length === 1) return matching[0];
  }
  balance(members: Pair<number>): Team {
    return members.a <= members.b ? 'a' : 'b';
  }
  maySwitch(current: Team, requested: Team, elapsed: number, cooldown: number) {
    return current !== requested && elapsed >= cooldown * 1000;
  }
}
export class GiftMappingService {
  resolve(config: Settings, characterId: string, event: LiveEvent) {
    const available = config.mappings.filter(
      (entry) => entry.enabled && entry.characterId === characterId,
    );
    return (
      available.find((entry) => entry.giftId && entry.giftId === event.giftId) ??
      (event.giftName
        ? available.find(
            (entry) => !entry.giftId && entry.giftName.toLowerCase() === event.giftName?.toLowerCase(),
          )
        : undefined)
    );
  }
  catalog(config: Settings, roster: Pair<Character>): Snapshot['gifts'] {
    const catalog = new Map<string, Snapshot['gifts'][number]>();
    for (const team of teams)
      for (const entry of config.mappings) {
        if (!entry.enabled || entry.characterId !== roster[team].id) continue;
        const skill = roster[team].abilities.find((ability) => ability.id === entry.abilityId);
        if (!skill || !config.fighters[team].enabledAbilities.includes(skill.id)) continue;
        const id = entry.giftId ?? entry.giftName;
        const row = catalog.get(id) ?? { id, name: entry.giftName, a: '', b: '' };
        row[team] =
          team === 'b' && config.battleMode === 'raid'
            ? titanSkills[titanGiftSkill(skill.kind, Boolean(skill.cinematic))].name
            : skill.name;
        catalog.set(id, row);
      }
    return [...catalog.values()];
  }
}
export type Scores = Pair<Record<string, { gifts: number; score: number }>>;
export class LeaderboardService {
  rank(
    settings: Settings,
    participants: Iterable<Supporter>,
    roundScores: Scores,
    sessionScores: Scores,
  ) {
    const top: Snapshot['top'] = { a: [], b: [] },
      roundTop: Snapshot['roundTop'] = { a: [], b: [] },
      members = { a: 0, b: 0 },
      contribution = { a: 0, b: 0 };
    const expose = ({ id, username, avatarUrl, team, gifts, score }: Supporter): Supporter => ({
      id: createHash('sha256').update(id).digest('hex').slice(0, 20),
      username: settings.anonymous ? 'Supporter' : username,
      avatarUrl: settings.avatars && !settings.anonymous ? avatarUrl : undefined,
      team,
      gifts,
      score,
    });
    for (const viewer of participants) {
      members[viewer.team]++;
      for (const team of teams) {
        const round = roundScores[team][viewer.id],
          total = sessionScores[team][viewer.id];
        if (total?.score) top[team].push({ ...viewer, ...total, team });
        if (round?.score) {
          contribution[team] += round.score;
          roundTop[team].push({ ...viewer, ...round, team });
        }
      }
    }
    for (const team of teams) {
      top[team] = top[team]
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(expose);
      roundTop[team] = roundTop[team]
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(expose);
    }
    return { top, roundTop, members, contribution };
  }
}
@Module({ providers: [CharacterService], exports: [CharacterService] })
export class CharacterModule {}
@Module({ providers: [CombatService], exports: [CombatService] })
export class CombatModule {}
@Module({ providers: [AbilityService], exports: [AbilityService] })
export class AbilityModule {}
@Module({ providers: [TeamService], exports: [TeamService] })
export class TeamModule {}
@Module({ providers: [GiftMappingService], exports: [GiftMappingService] })
export class GiftMappingModule {}
@Module({ providers: [LeaderboardService], exports: [LeaderboardService] })
export class LeaderboardModule {}
