import type { TitanSkill, TitanZone } from './raid';
import type { MapId } from './maps';
import type { Settings } from './validation';
export type { GiftMapping, LiveEvent, Settings } from './validation';

export const teams = ['a', 'b'] as const;
export type Team = (typeof teams)[number];
export const opposite = (team: Team): Team => (team === 'a' ? 'b' : 'a');
export type Pair<T> = Record<Team, T>;
export type Point = { x: number; y: number };
export const arenaSize = { width: 680, height: 650, radius: 75 };
export const states = [
  'IDLE',
  'MOVING',
  'ATTACKING',
  'CASTING',
  'DASHING',
  'HIT',
  'STUNNED',
  'TRANSFORMING',
  'RECOVERING',
  'DEAD',
] as const;
export type FighterState = (typeof states)[number];
export type Phase = 'WAITING' | 'COUNTDOWN' | 'FIGHTING' | 'ROUND_END' | 'INTERMISSION' | 'NEXT_ROUND';
export type EventSource = 'simulation' | 'tiktok';
export type AbilityKind =
  'stretch' | 'projectile' | 'dash' | 'slam' | 'beam' | 'transform' | 'heal' | 'shield';
export type AbilityVisual = 'slash' | 'burst';
export type CombatTheme = 'rubber' | 'ki' | 'flame' | 'tide' | 'shadow' | 'storm';
export type CombatStatus = 'burn' | 'slow' | 'mark' | 'haste';
export type HitTrait =
  | { type: 'burn'; damage: number; ticks: number }
  | { type: 'slow' | 'haste'; duration: number; speedMultiplier: number }
  | { type: 'mark'; duration: number };
export type GiftRole =
  'normal' | 'rapid' | 'heal' | 'guard' | 'heavy' | 'special' | 'ultimate' | 'awakening';
export type CharacterSprite = {
  atlas: { file: string; width: number; height: number };
  x: number;
  y: number;
  size: number;
  facing: 1 | -1;
};
export type Ability = {
  id: string;
  name: string;
  kind: AbilityKind;
  damage: number;
  range: number;
  cooldown: number;
  windup: number;
  interval: number;
  hits: number;
  priority: number;
  knockback: number;
  stun: number;
  description: string;
  size?: number;
  cinematic?: boolean;
  energy?: number;
  formOnly?: boolean;
  sound?: string;
  power?: number;
  duration?: number;
  dashSpeed?: number;
  visual?: AbilityVisual;
  onHit?: HitTrait;
  detonateMark?: number;
  tracking?: number;
  wallBounces?: number;
  evade?: number;
  cleanse?: boolean;
};
export type Character = {
  id: string;
  name: string;
  title: string;
  sprite: CharacterSprite;
  color: string;
  effectColor?: string;
  theme: CombatTheme;
  baseForm: string;
  health: number;
  damage: number;
  speed: number;
  attackEvery: number;
  defense: number;
  crit: number;
  mass: number;
  friction: number;
  restitution: number;
  energy: number;
  passive: { name: string; knockbackTaken: number; energyPerDamage: number };
  transformation: {
    name: string;
    damage: number;
    speed: number;
    duration: number;
    aura: string;
    clouds?: boolean;
    abilities: string[];
  };
  animation: { idle: number; hit: number };
  technique: string;
  giftAbilities: Record<GiftRole, string>;
  abilities: Ability[];
};
export const communityDefaults = {
  cheerCommand: '!cheer',
  cheerEnergy: 8,
  likeEnergyLimit: 100,
  likeCooldownMs: 650,
  followEnergy: 20,
  shareEnergy: 32,
};
export type FighterView = Point & {
  team: Team;
  characterId: string;
  health: number;
  maxHealth: number;
  energy: number;
  shield: number;
  form: string;
  empowered: boolean;
  bonus: number;
  facing: number;
  state: FighterState;
  combo: number;
  statuses?: CombatStatus[];
};
export type Projectile = Point & {
  id: number;
  team: Team;
  size: number;
  color: string;
  style: 'orb' | 'sphere';
  theme?: CombatTheme;
  heading?: number;
  abilityId?: string;
};
export type Effect = {
  id: number;
  type:
    | 'cast'
    | 'strike'
    | 'impact'
    | 'heal'
    | 'shield'
    | 'transform'
    | 'dash'
    | 'victory'
    | 'status'
    | 'clash'
    | 'ricochet';
  team: Team;
  from: Point;
  to: Point;
  kind?: AbilityKind;
  label?: string;
  damage?: number;
  major?: boolean;
  critical?: boolean;
  sound?: string;
  duration?: number;
  color?: string;
  visual?: AbilityVisual;
  theme?: CombatTheme;
  abilityId?: string;
  status?: CombatStatus | 'cleanse' | 'detonate';
  heroId?: string;
  zones?: TitanZone[];
};
export type Supporter = {
  id: string;
  username: string;
  avatarUrl?: string;
  team: Team;
  gifts: number;
  score: number;
};
export type FeedItem = {
  id: number;
  kind: 'gift' | 'team' | 'system' | 'community';
  team?: Team;
  username?: string;
  title: string;
  detail?: string;
  at: number;
  source?: EventSource;
  quantity?: number;
};
export type QueueEntry = {
  id: string;
  team: Team;
  ability: string;
  count: number;
  priority: number;
  sender: string;
};
export type Connection = {
  status: 'offline' | 'connecting' | 'online' | 'retrying';
  username: string;
  sessionId?: string;
  detail?: string;
};
export type RaidAlly = Point & { characterId: string; health: number; maxHealth: number };
export type RaidView = {
  allies: RaidAlly[];
  partySize: number;
  outcome?: 'boss-defeated' | 'party-knocked-out' | 'time-expired';
  warning?: { ability: TitanSkill; zones: TitanZone[]; progress: number };
  enraged: boolean;
};
export type Snapshot = {
  raid?: RaidView;
  mapId: MapId;
  revision: number;
  phase: Phase;
  seconds: number;
  round: number;
  paused: boolean;
  fighters: Pair<FighterView>;
  projectiles: Projectile[];
  damage: Pair<number>;
  contribution: Pair<number>;
  wins: Pair<number>;
  totalDamage: Pair<number>;
  winner: Team | 'draw' | null;
  members: Pair<number>;
  queue: QueueEntry[];
  top: Pair<Supporter[]>;
  roundTop: Pair<Supporter[]>;
  feed: FeedItem[];
  connection: Connection;
  settings: Pick<
    Settings,
    | 'duration'
    | 'vfx'
    | 'volume'
    | 'reducedFlash'
    | 'safeRight'
    | 'safeBottom'
    | 'width'
    | 'height'
    | 'demo'
  >;
  gifts: { id: string; name: string; a: string; b: string }[];
};
export type Frame = Pick<Snapshot, 'revision' | 'seconds' | 'fighters' | 'projectiles' | 'raid'>;
