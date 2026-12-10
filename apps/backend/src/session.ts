import { titanGiftSkill, titanSkills } from '../../../packages/shared/src/raid';
import { randomUUID } from 'node:crypto';
import { eventSchema, settingsSchema } from '../../../packages/shared/src/validation';
import {
  characters,
  defaultGiftMappings,
  defaults,
  gifts,
} from '../../../packages/game-config/src/index';
import type { Battle } from '../../../packages/game-engine/src/index';
import {
  teams,
  type Connection,
  type EventSource,
  type FeedItem,
  type LiveEvent,
  type Settings,
  type Snapshot,
  type Supporter,
  type Team,
} from '../../../packages/shared/src/index';

import {
  CharacterService,
  CombatService,
  GiftMappingService,
  LeaderboardService,
  TeamService,
  isTeamCommand,
  type Scores,
} from './domain';

const eventLifetime = 72 * 60 * 60 * 1000;
const emptyTimes = (): Scores => ({ a: {}, b: {} });
type Viewer = Supporter & { switchedAt: number; lastComment: number; lastLike: number };
type Log = {
  at: number;
  eventId: string;
  status: string;
  source: EventSource;
  type: LiveEvent['eventType'];
};
type Streak = { count: number; at: number; finalized: boolean };
const identity = (event: LiveEvent, source: EventSource) =>
  JSON.stringify([source, event.liveSessionId, event.userId]);
export function validateSettings(input: unknown): Settings {
  const config = settingsSchema.parse(input);
  if (config.raidAllies.some((id) => !Object.hasOwn(characters, id)))
    throw new Error('Select an existing raid hero');
  config.raidAllies = [...new Set(config.raidAllies)].filter(
    (id) => id !== config.fighters.a.characterId,
  );
  for (const team of teams) {
    const fighter = config.fighters[team];
    const character = characters[fighter.characterId];
    if (
      !Object.hasOwn(characters, fighter.characterId) ||
      [...fighter.enabledAbilities, ...Object.keys(fighter.cooldowns)].some(
        (id) => !character.abilities.some((skill) => skill.id === id),
      )
    )
      throw new Error('Select a valid character and ability configuration');
    if (!fighter.techniqueCatalogVersion) {
      const hadFullLoadout = Object.values(character.giftAbilities).every((id) =>
        fighter.enabledAbilities.includes(id),
      );
      if (hadFullLoadout && !fighter.enabledAbilities.includes(character.technique))
        fighter.enabledAbilities.push(character.technique);
      fighter.techniqueCatalogVersion = 1;
    }
  }
  if (isTeamCommand(config.community.cheerCommand))
    throw new Error('The cheer command must differ from the team selection commands');
  const initialized = new Set(config.initializedGiftCharacters);
  const mappedCharacters = new Set(config.mappings.map((mapping) => mapping.characterId));
  for (const character of Object.values(characters)) {
    if (initialized.has(character.id)) continue;
    if (!mappedCharacters.has(character.id)) config.mappings.push(...defaultGiftMappings(character));
    initialized.add(character.id);
  }
  config.initializedGiftCharacters = [...initialized];
  if (config.mappings.length > 1000) throw new Error('The gift catalog can hold up to 1,000 mappings');
  const giftKeys = new Set<string>();
  for (const mapping of config.mappings) {
    if (
      !Object.hasOwn(characters, mapping.characterId) ||
      !characters[mapping.characterId].abilities.some((skill) => skill.id === mapping.abilityId)
    )
      throw new Error('Assign gift mappings to existing character abilities');
    const key = JSON.stringify([mapping.characterId, mapping.giftId ?? mapping.giftName.toLowerCase()]);
    if (giftKeys.has(key)) throw new Error('Gift IDs must be unique within each character catalog');
    giftKeys.add(key);
  }
  return config;
}

export class ArenaSession {
  battle: Battle;
  connection: Connection = { status: 'offline', username: '' };
  relayCursor?: { username: string; liveSessionId: string; cursor: string };
  logs: Log[] = [];
  private revision = 0;
  private feedId = 0;
  private feed: FeedItem[] = [];
  private viewers = new Map<string, Viewer>();
  private seen = new Map<string, number>();
  private streaks = new Map<string, Streak>();
  private scores = emptyTimes();
  private sessionScores = emptyTimes();
  private demoRoundScores = emptyTimes();
  private eventNow = 0;
  private demoIndex = 0;
  private roundChanged = false;
  private cachedTop?: {
    top: Snapshot['top'];
    roundTop: Snapshot['roundTop'];
    members: Snapshot['members'];
    contribution: Snapshot['contribution'];
  };
  presets = new Map<string, Settings>();

  constructor(
    settings = structuredClone(defaults),
    combat = new CombatService(),
    private readonly roster = new CharacterService(),
    private readonly teamService = new TeamService(),
    private readonly mappings = new GiftMappingService(),
    private readonly leaderboard = new LeaderboardService(),
  ) {
    this.battle = combat.create(settings);
    this.battle.onRound = (phase, round) => {
      if (phase === 'COUNTDOWN') {
        this.scores = emptyTimes();
        this.demoRoundScores = emptyTimes();
        this.addFeed({ kind: 'system', title: `Round ${round}`, detail: 'Get ready' });
      }
      if (phase === 'ROUND_END')
        this.addFeed({
          kind: 'system',
          title:
            this.battle.winner === 'draw'
              ? 'Round drawn'
              : this.settings.battleMode === 'raid'
                ? this.battle.winner === 'a'
                  ? 'Party defeated Eclipse Titan'
                  : 'Eclipse Titan wins'
                : `${this.character(this.battle.winner!).name} wins`,
        });
      this.roundChanged = true;
      this.cachedTop = undefined;
    };
    this.addFeed({ kind: 'system', title: 'Arena is ready', detail: 'Match initialized' });
  }
  get settings() {
    return this.battle.settings;
  }
  character(team: Team) {
    return this.roster.get(this.settings.fighters[team].characterId);
  }
  consumeRoundChange() {
    const result = this.roundChanged;
    this.roundChanged = false;
    return result;
  }
  configure(input: unknown) {
    const settings = validateSettings(input);
    const replaceFighter = teams.some(
      (team) => settings.fighters[team].characterId !== this.settings.fighters[team].characterId,
    );
    const raidChanged =
      settings.battleMode !== this.settings.battleMode ||
      (settings.battleMode === 'raid' && settings.raidAllies.join() !== this.settings.raidAllies.join());
    this.battle.configure(settings);
    if ((replaceFighter || raidChanged) && this.battle.phase !== 'WAITING') {
      this.battle.restart();
      this.addFeed({
        kind: 'system',
        title: raidChanged ? 'Battle mode or raid party updated' : 'Fighter roster updated',
        detail: 'A fresh round is starting.',
      });
    }
    this.cachedTop = undefined;
  }
  setConnection(status: Connection) {
    const previous = this.connection;
    const roomChanged = previous.sessionId !== status.sessionId;
    const replaceRoom = roomChanged && (status.status === 'online' || status.status === 'offline');
    this.connection = {
      ...status,
      sessionId: replaceRoom ? status.sessionId : (status.sessionId ?? this.connection.sessionId),
    };
    if (replaceRoom) {
      this.battle.newStream();
      this.feed = [];
      this.addFeed({
        kind: 'system',
        title: status.sessionId ? 'New TikTok LIVE room' : 'Returned to local arena',
        detail: 'Round and ability queue restarted',
      });
    }
    if (status.status !== previous.status)
      this.addFeed({
        kind: 'system',
        title:
          status.status === 'online'
            ? 'TikTok LIVE connected'
            : status.status === 'retrying'
              ? 'TikTok LIVE reconnecting'
              : `TikTok LIVE ${status.status}`,
      });
    this.cachedTop = undefined;
  }
  private addFeed(item: Omit<FeedItem, 'id' | 'at'>) {
    this.feed.unshift({ ...item, id: ++this.feedId, at: Date.now() });
    this.feed.length = Math.min(50, this.feed.length);
  }

  ingest(payload: unknown, source: EventSource, now = Date.now()) {
    const event = eventSchema.parse(payload);
    if (source === 'simulation' && this.connection.sessionId) return 'simulation paused during LIVE';
    if (Math.abs(now - event.timestamp) > eventLifetime)
      throw new Error('Event timestamp is outside the 72-hour receipt window');
    const eventKey = JSON.stringify([source, event.liveSessionId, event.eventId]);
    if (this.seen.has(eventKey)) return 'duplicate';
    this.seen.set(eventKey, now);
    if (now - this.eventNow > 60_000) {
      this.eventNow = now;
      for (const [key, at] of this.seen) if (now - at > eventLifetime) this.seen.delete(key);
      for (const [key, streak] of this.streaks)
        if (now - streak.at > eventLifetime) this.streaks.delete(key);
    }
    const status = this.applyEvent(event, source, now);
    this.logs.unshift({ at: now, eventId: event.eventId, source, status, type: event.eventType });
    if (this.logs.length > 180) this.logs.length = 180;
    return status;
  }

  private applyEvent(event: LiveEvent, source: EventSource, now: number) {
    const key = identity(event, source);
    const viewer = this.viewers.get(key);
    const username = event.username.replace(/\p{Cc}/gu, '').trim() || 'Viewer';
    if (event.eventType === 'connected' || event.eventType === 'disconnected') {
      if (source === 'tiktok')
        this.setConnection({
          ...this.connection,
          sessionId: event.liveSessionId,
          status: event.eventType === 'connected' ? 'online' : 'retrying',
        });
      else
        this.addFeed({
          kind: 'system',
          source,
          title:
            event.eventType === 'connected' ? 'Mock provider connected' : 'Mock provider disconnected',
        });
      return event.eventType;
    }
    const community = this.settings.community;
    if (event.eventType === 'comment') {
      const command = event.comment?.toLowerCase().trim();
      const team = this.teamService.resolve(
        command,
        { a: this.character('a'), b: this.character('b') },
        viewer?.team,
      );
      if (command === community.cheerCommand && viewer && now - viewer.lastComment > 1000) {
        viewer.lastComment = now;
        this.battle.addEnergy(viewer.team, community.cheerEnergy);
        return 'cheered';
      }
      if (!team) return 'comment';
      if (viewer?.team === team) return 'already on team';
      if (
        viewer &&
        !this.teamService.maySwitch(
          viewer.team,
          team,
          now - viewer.switchedAt,
          this.settings.switchCooldown,
        )
      )
        return 'switch cooldown';
      this.viewers.set(key, {
        id: key,
        username,
        avatarUrl: event.avatarUrl,
        team,
        gifts: viewer?.gifts ?? 0,
        score: viewer?.score ?? 0,
        switchedAt: now,
        lastComment: now,
        lastLike: 0,
      });
      this.cachedTop = undefined;
      this.addFeed({
        kind: 'team',
        title:
          this.settings.battleMode === 'raid'
            ? team === 'a'
              ? 'Joined the raid party'
              : 'Joined Eclipse Titan'
            : `Joined Team ${this.character(team).name}`,
        username,
        team,
        source,
      });
      return 'assigned';
    }
    if (event.eventType === 'join') {
      this.addFeed({ kind: 'community', username, title: 'Entered the arena', source });
      return 'joined';
    }
    const isGift = event.eventType === 'gift' || event.eventType === 'gift_streak';
    let count = event.repeatCount;
    if (isGift && event.streakId) {
      const streakKey = JSON.stringify([
        key,
        event.giftId ?? event.giftName?.toLowerCase(),
        event.streakId,
      ]);
      const prior = this.streaks.get(streakKey);
      if (prior?.finalized) return 'already completed streak';
      count = Math.max(count, prior?.count ?? 0);
      this.streaks.set(streakKey, { count, at: now, finalized: event.repeatEnd });
      if (!event.repeatEnd) return 'streak pending';
    }
    let supporter = viewer;
    if (!supporter && this.settings.fallback === 'balance' && isGift) {
      const members = this.rankings().members;
      supporter = {
        id: key,
        username,
        avatarUrl: event.avatarUrl,
        team: this.teamService.balance(members),
        gifts: 0,
        score: 0,
        switchedAt: now,
        lastLike: 0,
        lastComment: 0,
      };
      this.viewers.set(key, supporter);
      this.cachedTop = undefined;
    }
    if (!supporter) {
      if (event.eventType === 'follow' || event.eventType === 'share')
        this.addFeed({
          kind: 'community',
          username,
          source,
          title: event.eventType === 'follow' ? 'Followed the stream' : 'Shared the stream',
        });
      return 'no team';
    }
    const team = supporter.team;
    if (event.eventType === 'like') {
      if (now - supporter.lastLike < community.likeCooldownMs) return 'like rate limited';
      supporter.lastLike = now;
      this.battle.addEnergy(team, Math.min(community.likeEnergyLimit, event.likeCount ?? 1));
      return 'energy added';
    }
    if (event.eventType === 'follow' || event.eventType === 'share') {
      this.battle.addEnergy(
        team,
        event.eventType === 'follow' ? community.followEnergy : community.shareEnergy,
      );
      this.addFeed({
        kind: 'community',
        username,
        team,
        source,
        title: event.eventType === 'follow' ? 'Followed the stream' : 'Shared the stream',
      });
      return 'energy added';
    }
    if (!isGift) return 'recorded';
    const character = this.character(team);
    const mapping = this.mappings.resolve(this.settings, character.id, event);
    const skill = character.abilities.find((ability) => ability.id === mapping?.abilityId);
    const queued = Boolean(
      mapping &&
      skill &&
      this.battle.enqueue(
        this.battle.action(
          JSON.stringify([source, event.liveSessionId, event.eventId]),
          team,
          skill.id,
          username,
          {
            count,
            priority: mapping.animationPriority,
            multiplier: mapping.damageMultiplier,
            duration: mapping.buffDuration,
            heal: mapping.healingAmount,
            maximumStack: mapping.maximumStack,
            mappingCooldown: mapping.cooldown,
            mappingKey: JSON.stringify([source, team, character.id, mapping.giftId ?? mapping.giftName]),
            sound: mapping.soundEffect,
          },
        ),
      ),
    );
    const value = count * Math.max(1, event.diamondCount ?? 1);
    supporter.gifts += count;
    supporter.score += value;
    this.cachedTop = undefined;
    const scores = source === 'simulation' ? this.demoRoundScores : this.scores;
    const round = scores[team][key] ?? { gifts: 0, score: 0 };
    round.gifts += count;
    round.score += value;
    scores[team][key] = round;
    const running = this.sessionScores[team][key] ?? { gifts: 0, score: 0 };
    running.gifts += count;
    running.score += value;
    this.sessionScores[team][key] = running;
    this.addFeed({
      kind: 'gift',
      username,
      title: event.giftName ?? mapping?.giftName ?? 'Gift',
      detail:
        queued && skill
          ? team === 'b' && this.settings.battleMode === 'raid'
            ? titanSkills[titanGiftSkill(skill.kind, Boolean(skill.cinematic))].name
            : skill.name
          : 'No active mapping',
      source,
      team,
      quantity: count,
    });
    return queued ? 'queued' : 'unmapped';
  }

  mock(input: Partial<LiveEvent> = {}) {
    const id = input.userId ?? 'guest-01';
    return this.ingest(
      {
        eventId: randomUUID(),
        eventType: 'gift',
        userId: id,
        username: input.username ?? id,
        giftId: 'rose',
        repeatCount: 1,
        repeatEnd: true,
        timestamp: Date.now(),
        liveSessionId: 'local-demo',
        ...input,
      },
      'simulation',
    );
  }
  demo() {
    if (
      !this.settings.demo ||
      this.connection.status !== 'offline' ||
      this.connection.sessionId ||
      this.battle.paused ||
      this.battle.phase !== 'FIGHTING'
    )
      return;
    const viewers = [
      ['Skyline', 'a'],
      ['NeonFox', 'b'],
      ['MoonRider', 'a'],
      ['EmberSoul', 'b'],
      ['GhostWave', 'a'],
      ['NovaRush', 'b'],
    ] as const;
    const [username, team] = viewers[this.demoIndex % viewers.length];
    const selection = [5, 1, 0, 5, 1, 6, 3, 5, 7, 2, 6, 1][this.demoIndex % 12];
    this.demoIndex++;
    const gift = gifts[selection];
    if (!this.viewers.has(JSON.stringify(['simulation', 'local-demo', username])))
      this.mock({
        userId: username,
        username,
        eventType: 'comment',
        comment: `!team${team === 'a' ? 1 : 2}`,
      });
    this.mock({
      userId: username,
      username,
      giftId: gift.id,
      giftName: gift.name,
      diamondCount: selection + 1,
    });
  }
  resetLeaderboard() {
    for (const viewer of this.viewers.values()) {
      viewer.gifts = 0;
      viewer.score = 0;
    }
    this.scores = emptyTimes();
    this.demoRoundScores = emptyTimes();
    this.sessionScores = emptyTimes();
    this.cachedTop = undefined;
    this.battle.wins = { a: 0, b: 0 };
    this.battle.totalDamage = { a: 0, b: 0 };
  }
  private rankings() {
    if (this.cachedTop) return this.cachedTop;
    const isLive = Boolean(this.connection.sessionId);
    const scope: EventSource = isLive ? 'tiktok' : 'simulation';
    const roundScores = isLive ? this.scores : this.demoRoundScores;
    const participants = [...this.viewers.values()].filter(({ id }) => {
      const [kind, liveId] = JSON.parse(id);
      return kind === scope && liveId === (this.connection.sessionId ?? 'local-demo');
    });
    this.cachedTop = this.leaderboard.rank(this.settings, participants, roundScores, this.sessionScores);
    return this.cachedTop;
  }
  frame() {
    return {
      revision: ++this.revision,
      raid: this.battle.raidView,
      seconds: this.battle.seconds,
      fighters: { a: this.battle.view('a'), b: this.battle.view('b') },
      projectiles: this.battle.bolts,
    };
  }
  snapshot(): Snapshot {
    const { duration, vfx, volume, reducedFlash, safeRight, safeBottom, width, height, demo } =
      this.settings;
    return {
      ...this.frame(),
      phase: this.battle.phase,
      mapId: this.battle.mapId,
      round: this.battle.round,
      paused: this.battle.paused,
      damage: this.battle.damage,
      wins: this.battle.wins,
      totalDamage: this.battle.totalDamage,
      winner: this.battle.winner,
      ...this.rankings(),
      queue: this.battle.queue.map((item) =>
        this.settings.anonymous ? { ...item, sender: 'Viewer' } : item,
      ),
      feed: this.feed
        .slice(0, 20)
        .map((item) =>
          this.settings.anonymous && item.username ? { ...item, username: 'Viewer' } : item,
        ),
      connection: this.connection,
      settings: { duration, vfx, volume, reducedFlash, safeRight, safeBottom, width, height, demo },
      gifts: this.mappings.catalog(this.settings, { a: this.character('a'), b: this.character('b') }),
    };
  }

  checkpoint() {
    return {
      settings: this.settings,
      battle: this.battle.checkpoint(),
      connection: this.connection,
      relayCursor: this.relayCursor,
      viewers: [...this.viewers] as [string, Viewer][],
      seen: [...this.seen] as [string, number][],
      streaks: [...this.streaks] as [string, Streak][],
      scores: this.scores,
      sessionScores: this.sessionScores,
      demoRoundScores: this.demoRoundScores,
      demoIndex: this.demoIndex,
      feed: this.feed,
      feedId: this.feedId,
      presets: [...this.presets] as [string, Settings][],
    };
  }
  restore(state: ReturnType<ArenaSession['checkpoint']>) {
    this.battle.configure(validateSettings(state.settings));
    this.battle.restore(state.battle);
    this.connection = { ...state.connection, status: 'offline' };
    this.relayCursor = state.relayCursor;
    this.viewers = new Map(state.viewers);
    this.seen = new Map(state.seen);
    this.streaks = new Map(state.streaks);
    this.scores = state.scores;
    this.sessionScores = state.sessionScores ?? emptyTimes();
    if (!state.sessionScores)
      for (const [key, viewer] of this.viewers)
        this.sessionScores[viewer.team][key] = { score: viewer.score, gifts: viewer.gifts };
    this.demoRoundScores = state.demoRoundScores;
    this.demoIndex = state.demoIndex;
    this.feed = state.feed;
    this.feedId = state.feedId;
    this.presets = new Map(state.presets);
    this.cachedTop = undefined;
  }
}
