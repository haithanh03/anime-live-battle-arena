import {
  isTitanSkill,
  raidBossSize,
  raidHeroSize,
  titanGiftSkill,
  titanSkills,
  type TitanSkill,
  type TitanZone,
} from '../../shared/src/raid';
import Matter from 'matter-js';
import { arenaMaps, mapForRound, type MapId } from '../../shared/src/maps';
import { characters } from '../../game-config/src/index';
import {
  arenaSize,
  opposite,
  teams,
  type Ability,
  type CombatStatus,
  type HitTrait,
  type Settings,
  type Team,
  type Pair,
  type Point,
  type Effect,
  type FighterState,
  type FighterView,
  type Projectile,
  type Phase,
  type QueueEntry,
  type RaidAlly,
  type RaidView,
} from '../../shared/src/index';

const { Engine, Bodies, Body, Composite } = Matter;
export const STEP = 1000 / 60;
const TICK = STEP / 1000;
const { width, height, radius } = arenaSize;
const zero = (): Pair<number> => ({ a: 0, b: 0 });
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const distance = (first: Point, second: Point) => Math.hypot(first.x - second.x, first.y - second.y);
const unit = (from: Point, to: Point): Point => {
  const length = distance(from, to) || 1;
  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
};
export function segmentHits(from: Point, to: Point, target: Point, size: number) {
  const length = (to.x - from.x) ** 2 + (to.y - from.y) ** 2;
  const t = length
    ? clamp(
        ((target.x - from.x) * (to.x - from.x) + (target.y - from.y) * (to.y - from.y)) / length,
        0,
        1,
      )
    : 0;
  return distance(target, { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }) <= size;
}
export const calculateDamage = (base: number, defense: number, bonus: number, critical: boolean) =>
  Math.max(0, Math.round(base * (1 - defense) * (1 + bonus) * (critical ? 1.5 : 1)));
export const healTo = (hp: number, max: number, heal: number) => Math.min(max, hp + heal);

const BURN_INTERVAL = 0.62;
type TimedMotion = { until: number; multiplier: number };
type FighterStatuses = {
  burn?: { source: Team; damage: number; remaining: number; nextAt: number };
  slow?: TimedMotion;
  haste?: TimedMotion;
  mark?: { until: number };
};
type Fighter = {
  body: Matter.Body;
  health: number;
  energy: number;
  shield: number;
  shieldUntil: number;
  transformed: boolean;
  formUntil: number;
  invulnerableUntil: number;
  stunUntil: number;
  lastStun: number;
  hitUntil: number;
  autoAt: number;
  basicCasts: number;
  facing: number;
  cooldowns: Record<string, number>;
  combo: number;
  comboUntil: number;
  statuses: FighterStatuses;
};
export type Action = {
  id: string;
  team: Team;
  ability: string;
  count: number;
  priority: number;
  sender: string;
  multiplier: number;
  heal: number;
  duration: number;
  maximumStack: number;
  mappingCooldown: number;
  mappingKey?: string;
  sound?: string;
  automatic?: boolean;
  servedInBatch?: number;
};
type TitanCast = { id: TitanSkill; zones: TitanZone[]; multiplier: number; strikesAt: number };
const titanCycle: TitanSkill[] = ['eclipse-pulse', 'meteor-fall', 'solar-cleave', 'total-eclipse'];
type Whip = { from: Point; to: Point; started: number; tested: number };
type Active = {
  whip?: Whip;
  action: Action;
  skill: Ability;
  until: number;
  strikeAt: number;
  remaining: number;
  target: Point;
  dashHit: boolean;
  struck: boolean;
};
type Bolt = Projectile & {
  vx: number;
  vy: number;
  life: number;
  action: Action;
  ability: Ability;
  bouncesLeft?: number;
};
const describeSkill = ({ id, kind, visual }: Ability) => ({ abilityId: id, kind, visual });

export class Battle {
  private engine = Engine.create({ gravity: { x: 0, y: 0 } });
  private fighters!: Pair<Fighter>;
  private active: Pair<Active | null> = { a: null, b: null };
  private queues: Pair<Action[]> = { a: [], b: [] };
  private projectiles: Bolt[] = [];
  private projectilePool: Bolt[] = [];
  private projectileId = 0;
  private effectId = 0;
  private companions: (RaidAlly & { recoil: Point })[] = [];
  private raidVolleyAt = 0;
  private titanReady = 0;
  private titanTurn = 0;
  private titanCast?: TitanCast;
  private titanCooldowns: Partial<Record<TitanSkill, number>> = {};
  private time = 0;
  private phaseUntil = 0;
  private mappingReady = new Map<string, number>();
  mapId: MapId = 'grid';
  private pads: Matter.Body[] = [];
  phase: Phase = 'WAITING';
  round = 0;
  paused = false;
  winner: Team | 'draw' | null = null;
  wins = zero();
  damage = zero();
  totalDamage = zero();
  onEffect?: (effect: Effect) => void;
  onRound?: (phase: Phase, round: number) => void;

  constructor(
    public settings: Settings,
    private readonly random = Math.random,
  ) {
    Matter.Events.on(this.engine, 'collisionStart', ({ pairs }) => {
      const { a, b } = this.fighters;
      if (
        pairs.some(
          ({ bodyA, bodyB }) =>
            (bodyA === a.body && bodyB === b.body) || (bodyA === b.body && bodyB === a.body),
        )
      ) {
        this.emit('clash', 'a', this.point('a'), {
          x: (a.body.position.x + b.body.position.x) / 2,
          y: (a.body.position.y + b.body.position.y) / 2,
        });
      }
    });
    this.resetFighters();
  }

  private installMap(id: MapId) {
    for (const pad of this.pads) Composite.remove(this.engine.world, pad);
    this.mapId = id;
    this.pads = arenaMaps[id].pads.map((pad) =>
      Bodies.circle(
        pad.x,
        pad.y,
        pad.radius,
        { isStatic: true, restitution: 0.92, friction: 0, frictionStatic: 0 },
        48,
      ),
    );
    Composite.add(this.engine.world, this.pads);
  }

  private config(team: Team) {
    return characters[this.settings.fighters[team].characterId];
  }
  private ability(team: Team, id: string) {
    return this.config(team).abilities.find((ability) => ability.id === id);
  }
  private point(team: Team): Point {
    const { x, y } = this.fighters[team].body.position;
    return { x, y };
  }
  private collisionRadius(team: Team) {
    if (this.settings.battleMode !== 'raid') return radius;
    return team === 'b' ? raidBossSize / 2 : raidHeroSize / 2;
  }

  private maxHealth(team: Team) {
    const base = this.settings.fighters[team].health;
    if (team === 'a' || this.settings.battleMode !== 'raid') return base;
    return Math.round(base * (2.2 + this.settings.raidAllies.length * 0.92));
  }

  private partyKnockedOut() {
    return this.fighters.a.health <= 0 && this.companions.every((ally) => ally.health <= 0);
  }

  get raidView(): RaidView | undefined {
    if (this.settings.battleMode !== 'raid') return undefined;
    return {
      partySize: this.companions.length + 1,
      outcome:
        this.winner === 'a'
          ? 'boss-defeated'
          : this.winner === 'b'
            ? this.partyKnockedOut()
              ? 'party-knocked-out'
              : 'time-expired'
            : undefined,
      allies: this.companions
        .filter((ally) => ally.health > 0)
        .map(({ characterId, x, y, health, maxHealth }) => ({
          characterId,
          x,
          y,
          health,
          maxHealth,
        })),
      warning:
        this.titanCast && this.phase === 'FIGHTING'
          ? {
              ability: this.titanCast.id,
              zones: this.titanCast.zones,
              progress: clamp(
                1 - (this.titanCast.strikesAt - this.time) / titanSkills[this.titanCast.id].windup,
                0,
                1,
              ),
            }
          : undefined,
      enraged: this.fighters.b.health <= this.maxHealth('b') / 2,
    };
  }

  private bossAbility(ability: string): TitanSkill | undefined {
    if (isTitanSkill(ability)) return ability;
    const skill = this.ability('b', ability);
    return skill && titanGiftSkill(skill.kind, Boolean(skill.cinematic));
  }

  private takeTitanGift(): { id: TitanSkill; multiplier: number } | undefined {
    const queue = this.queues.b;
    for (const [index, action] of queue.entries()) {
      const id = this.bossAbility(action.ability);
      if (!id || (action.mappingKey && (this.mappingReady.get(action.mappingKey) ?? 0) > this.time))
        continue;
      if ((this.titanCooldowns[id] ?? 0) > this.time) continue;
      this.serveAction(queue, index);
      if (action.mappingKey)
        this.mappingReady.set(action.mappingKey, this.time + action.mappingCooldown);
      return { id, multiplier: action.multiplier };
    }
  }

  private updateTitan(boss: Point, leader: Point, living: typeof this.companions) {
    const targets: (Point | (typeof living)[number])[] =
      this.fighters.a.health > 0 ? [leader, ...living] : living;
    if (!targets.length) return;
    const enraged = this.fighters.b.health <= this.maxHealth('b') / 2;
    if (this.titanCast) {
      const { id, zones, strikesAt, multiplier } = this.titanCast;
      if (this.time < strikesAt) return;
      this.titanCast = undefined;
      this.titanReady = this.time + (enraged ? 2.55 : 4.3);
      const skill = titanSkills[id];
      const damage = Math.round(skill.damage * multiplier * (enraged ? 1.4 : 1));
      this.emit('strike', 'b', boss, zones[0] && 'center' in zones[0] ? zones[0].center : boss, {
        abilityId: id,
        label: skill.name,
        major: true,
        kind: 'slam',
        zones,
      });
      for (const target of targets) {
        const zoneHit = zones.find((zone) =>
          'center' in zone
            ? distance(zone.center, target) <= zone.radius
            : segmentHits(zone.from, zone.to, target, zone.width / 2),
        );
        if (!zoneHit || (target === leader && this.fighters.a.invulnerableUntil > this.time)) continue;
        const { dealt, blocked } =
          'health' in target
            ? this.damageCompanion(target, damage)
            : this.dealDamage('b', calculateDamage(damage, this.config('a').defense, 0, false));
        if (dealt) {
          const origin = 'center' in zoneHit ? zoneHit.center : zoneHit.from;
          const direction = unit(distance(origin, target) > 1 ? origin : boss, target);
          const force = skill.knockback * (enraged ? 1.2 : 1);
          const recoil = { x: direction.x * force, y: direction.y * force };
          if ('recoil' in target) target.recoil = recoil;
          else {
            const fighter = this.fighters.a;
            fighter.hitUntil = this.time + 0.34;
            fighter.stunUntil = Math.max(fighter.stunUntil, this.time + 0.3);
            Body.setVelocity(fighter.body, recoil);
          }
        }
        this.emit(
          'impact',
          'b',
          boss,
          { x: target.x, y: target.y },
          {
            damage: dealt,
            label: blocked && !dealt ? 'BLOCK' : undefined,
            color: '#ffd18a',
          },
        );
      }
      return;
    }
    if (this.time < this.titanReady) return;
    const gift = this.takeTitanGift();
    const id = gift?.id ?? titanCycle[this.titanTurn % titanCycle.length];
    if (!gift) this.titanTurn++;
    const skill = titanSkills[id];
    const target = targets.reduce((nearest, hero) =>
      distance(boss, hero) < distance(boss, nearest) ? hero : nearest,
    );
    const aim = unit(boss, target);
    let zones: TitanZone[];
    switch (id) {
      case 'eclipse-pulse':
        zones = [{ center: boss, radius: titanSkills[id].radius }];
        break;
      case 'solar-cleave':
        zones = [
          {
            from: boss,
            to: { x: boss.x + aim.x * 970, y: boss.y + aim.y * 970 },
            width: titanSkills[id].width,
          },
        ];
        break;
      case 'meteor-fall':
        zones = [{ center: { x: target.x, y: target.y }, radius: titanSkills[id].radius }];
        break;
      case 'total-eclipse':
        zones = [
          { center: boss, radius: titanSkills[id].radius },
          { center: { x: target.x, y: target.y }, radius: 236 },
        ];
        break;
    }
    this.titanCooldowns[id] = this.time + skill.cooldown;
    this.titanCast = {
      id,
      zones,
      multiplier: gift?.multiplier ?? 1,
      strikesAt: this.time + skill.windup,
    };
    this.emit(
      'cast',
      'b',
      boss,
      { x: target.x, y: target.y },
      {
        abilityId: id,
        label: skill.name,
        major: true,
        duration: skill.windup,
        zones,
      },
    );
  }

  private damageCompanion(hero: RaidAlly, damage: number) {
    const dealt = Math.min(
      hero.health,
      calculateDamage(damage, characters[hero.characterId].defense, 0, false),
    );
    hero.health -= dealt;
    this.damage.b += dealt;
    this.totalDamage.b += dealt;
    return { dealt, blocked: 0 };
  }

  private updateRaid() {
    if (this.settings.battleMode !== 'raid' || this.fighters.b.health <= 0) return;
    const boss = this.point('b');
    const living = this.companions.filter((ally) => ally.health > 0);
    const center = { x: clamp(boss.x, 210, width - 210), y: clamp(boss.y, 195, height - 195) };
    for (const [index, ally] of living.entries()) {
      const angle = this.time * 0.52 + (index * Math.PI * 2) / living.length;
      const x = center.x + 155 * Math.cos(angle);
      const y = center.y + 138 * Math.sin(angle);
      ally.x = clamp(ally.x + (x - ally.x) * 0.045 + ally.recoil.x, 58, width - 58);
      ally.y = clamp(ally.y + (y - ally.y) * 0.045 + ally.recoil.y, 58, height - 58);
      ally.recoil.x *= 0.9;
      ally.recoil.y *= 0.9;
    }
    if (this.time >= this.raidVolleyAt) {
      this.raidVolleyAt = this.time + 1.85;
      let volleyDamage = 0;
      if (
        this.fighters.a.health > 0 &&
        this.settings.fighters.a.enabledAbilities.includes(this.config('a').giftAbilities.normal)
      ) {
        volleyDamage += this.raidStrike(
          this.config('a').id,
          this.point('a'),
          boss,
          this.settings.fighters.a.damage,
        );
      }
      for (const ally of living) {
        if (this.fighters.b.health <= 0) break;
        volleyDamage += this.raidStrike(
          ally.characterId,
          { x: ally.x, y: ally.y },
          boss,
          characters[ally.characterId].damage,
        );
      }
      if (volleyDamage) this.emit('impact', 'a', boss, boss, { damage: volleyDamage });
    }
    if (this.fighters.b.health > 0) this.updateTitan(boss, this.point('a'), living);
  }

  private raidStrike(characterId: string, from: Point, boss: Point, damage: number) {
    const hero = characters[characterId];
    const { dealt } = this.dealDamage('a', Math.round(damage * 6.8));
    const art = { heroId: hero.id, theme: hero.theme, color: hero.color };
    this.emit('strike', 'a', from, boss, {
      ...art,
      abilityId: 'raid-assist',
      kind: 'beam',
      label: hero.name,
    });
    return dealt;
  }

  private resetFighters() {
    if (this.fighters)
      for (const team of teams) Composite.remove(this.engine.world, this.fighters[team].body);
    const build = (team: Team): Fighter => {
      const config = this.config(team);
      const body = Bodies.circle(
        team === 'a' ? 165 : 510,
        team === 'a' ? 407 : 232,
        this.collisionRadius(team),
        {
          restitution: config.restitution,
          friction: 0,
          frictionStatic: 0,
          frictionAir: 0,
        },
        64,
      );
      Body.setMass(body, config.mass * (this.settings.battleMode === 'raid' && team === 'b' ? 2.1 : 1));
      Body.setInertia(body, Infinity);
      Composite.add(this.engine.world, body);
      return {
        body,
        health: this.maxHealth(team),
        energy: config.energy,
        shield: 0,
        shieldUntil: 0,
        transformed: false,
        formUntil: 0,
        invulnerableUntil: 0,
        stunUntil: 0,
        lastStun: -10,
        hitUntil: 0,
        basicCasts: 0,
        autoAt: this.time + 3 + (team === 'a' ? 0.6 : 1),
        facing: team === 'a' ? 1 : -1,
        cooldowns: {},
        combo: 0,
        comboUntil: 0,
        statuses: {},
      };
    };
    this.fighters = { a: build('a'), b: build('b') };
    this.companions =
      this.settings.battleMode === 'raid'
        ? this.settings.raidAllies.map((characterId, i) => ({
            characterId,
            health: characters[characterId].health,
            maxHealth: characters[characterId].health,
            x: 88 + 55 * i,
            y: 488 + (i % 2) * 56,
            recoil: { x: 0, y: 0 },
          }))
        : [];
    this.raidVolleyAt = this.time + 3.45;
    this.titanReady = this.time + 5;
    this.titanTurn = 0;
    this.titanCast = undefined;
    this.titanCooldowns = {};
    this.active = { a: null, b: null };
    this.projectilePool.push(...this.projectiles);
    this.projectiles = [];
    this.damage = zero();
    this.winner = null;
  }

  private change(phase: Phase, duration: number) {
    this.phase = phase;
    this.phaseUntil = this.time + duration;
    this.onRound?.(phase, this.round);
  }

  start() {
    if (this.phase === 'WAITING') this.nextRound();
    this.paused = false;
  }
  restart() {
    this.nextRound();
    this.paused = false;
  }
  newStream() {
    this.round = 0;
    this.wins = zero();
    this.totalDamage = zero();
    this.queues = { a: [], b: [] };
    this.mappingReady.clear();
    this.restart();
  }
  configure(settings: Settings) {
    const changes = teams.filter(
      (team) => this.settings.fighters[team].characterId !== settings.fighters[team].characterId,
    );
    const modeChanged = this.settings.battleMode !== settings.battleMode;
    this.settings = settings;
    if (modeChanged && settings.battleMode === 'duel')
      this.queues.b = this.queues.b.filter((action) => !isTitanSkill(action.ability));
    if (modeChanged || changes.length || this.phase === 'WAITING') {
      this.resetFighters();
      for (const team of changes) this.queues[team] = [];
      this.mappingReady.clear();
      return;
    }
    for (const team of teams)
      this.fighters[team].health = Math.min(this.fighters[team].health, this.maxHealth(team));
  }
  private nextRound() {
    // Queued gifts carry over. An action already cast belongs to the completed round.
    this.resetFighters();
    this.round++;
    this.installMap(mapForRound(this.settings.arenaMap, this.round));
    this.change('COUNTDOWN', 3);
  }
  get seconds() {
    return this.phase === 'WAITING'
      ? this.settings.duration
      : Math.ceil(Math.max(0, this.phaseUntil - this.time));
  }

  addEnergy(team: Team, amount: number) {
    const fighter = this.fighters[team];
    const threshold = this.settings.energyThreshold;
    fighter.energy = Math.min(threshold * 2, fighter.energy + amount);
    if (fighter.energy < threshold || this.queues[team].some((item) => item.id === 'energy-transform'))
      return;
    const transform = this.config(team).abilities.find((ability) => ability.kind === 'transform');
    if (transform && this.enqueue(this.action('energy-transform', team, transform.id, 'Team energy')))
      fighter.energy -= threshold;
  }

  action(
    id: string,
    team: Team,
    ability: string,
    sender: string,
    options: Partial<Action> = {},
  ): Action {
    const skill = this.ability(team, ability);
    return {
      id,
      team,
      ability,
      sender,
      count: 1,
      priority: skill?.priority ?? (isTitanSkill(ability) ? 3 : 1),
      multiplier: 1,
      heal: skill?.kind === 'heal' ? (skill.power ?? 0) : 0,
      duration: 0,
      maximumStack: 1,
      mappingCooldown: 0,
      ...options,
    };
  }

  enqueue(action: Action): boolean {
    const queue = this.queues[action.team];
    const titan =
      action.team === 'b' && this.settings.battleMode === 'raid' && isTitanSkill(action.ability);
    if (
      !titan &&
      (!this.settings.fighters[action.team].enabledAbilities.includes(action.ability) ||
        !this.ability(action.team, action.ability))
    )
      return false;
    if (
      queue.some((current) => current.id === action.id) ||
      this.active[action.team]?.action.id === action.id
    )
      return false;
    const merge =
      action.priority <= 2 &&
      action.mappingKey &&
      queue.find(
        (saved) =>
          saved.mappingKey === action.mappingKey &&
          saved.sender === action.sender &&
          saved.priority === action.priority &&
          saved.ability === action.ability &&
          saved.multiplier === action.multiplier &&
          saved.maximumStack === action.maximumStack &&
          saved.heal === action.heal &&
          saved.duration === action.duration &&
          saved.sound === action.sound &&
          saved.mappingCooldown === action.mappingCooldown,
      );
    if (merge) merge.count += action.count;
    else this.insert(queue, action);
    return true;
  }
  private insert(queue: Action[], action: Action) {
    const index = queue.findIndex((saved) => saved.priority < action.priority);
    if (index < 0) queue.push(action);
    else queue.splice(index, 0, action);
  }
  private serveAction(queue: Action[], index: number) {
    const pending = queue[index];
    pending.count--;
    pending.servedInBatch = (pending.servedInBatch ?? 0) + 1;
    if (!pending.count) queue.splice(index, 1);
    else if (pending.servedInBatch >= pending.maximumStack) {
      pending.servedInBatch = 0;
      queue.splice(index, 1);
      this.insert(queue, pending);
    }
  }
  get queue(): QueueEntry[] {
    return teams.flatMap((team) =>
      this.queues[team].slice(0, 100).map(({ id, ability, count, priority, sender }) => ({
        id,
        team,
        ability:
          (team === 'b' && this.settings.battleMode === 'raid'
            ? this.bossAbility(ability)
            : undefined) ?? ability,
        count,
        priority,
        sender,
      })),
    );
  }

  private begin(team: Team, action: Action, skill: Ability) {
    const fighter = this.fighters[team];
    const character = this.config(team);
    if (fighter.transformed && character.transformation.abilities.includes(skill.id)) {
      skill = {
        ...skill,
        range: skill.range * 1.15,
        size: skill.size === undefined ? undefined : skill.size * 1.15,
      };
    }
    fighter.energy = Math.max(0, fighter.energy - (skill.energy ?? 0));
    const target = this.point(opposite(team));
    const until =
      this.time +
      skill.windup +
      (skill.hits - 1) * skill.interval +
      (skill.kind === 'dash' ? 0.55 : 0.28);
    fighter.cooldowns[skill.id] =
      this.time + (this.settings.fighters[team].cooldowns[skill.id] ?? skill.cooldown);
    if (action.mappingKey) this.mappingReady.set(action.mappingKey, this.time + action.mappingCooldown);
    this.active[team] = {
      action,
      skill,
      until,
      strikeAt: this.time + skill.windup,
      remaining: skill.hits,
      target,
      dashHit: false,
      struck: false,
    };
    this.emit('cast', team, this.point(team), target, {
      ...describeSkill(skill),
      label: skill.name,
      major: skill.cinematic,
      duration: skill.windup,
    });
  }

  private schedule(team: Team) {
    const fighter = this.fighters[team];
    const queue = this.queues[team];
    const current = this.active[team];
    if (
      current?.action.automatic &&
      !current.struck &&
      queue[0]?.priority > current.action.priority &&
      current.strikeAt - this.time > 0.075
    )
      this.active[team] = null;
    if (this.active[team] || fighter.health <= 0 || fighter.stunUntil > this.time) return;
    const cinematic =
      teams.some((key) => this.active[key]?.skill.cinematic) ||
      this.projectiles.some((projectile) => projectile.ability.cinematic);
    let chosen = -1;
    for (let index = 0; index < queue.length; index++) {
      const action = queue[index];
      const skill = this.ability(team, action.ability);
      if (!skill || fighter.energy < (skill.energy ?? 0) || (skill.formOnly && !fighter.transformed))
        continue;
      if (
        fighter.cooldowns[action.ability] > this.time ||
        (cinematic && skill.cinematic) ||
        (action.mappingKey && (this.mappingReady.get(action.mappingKey) ?? 0) > this.time)
      )
        continue;
      chosen = index;
      break;
    }
    if (chosen >= 0) {
      const pending = queue[chosen];
      const skill = this.ability(team, pending.ability)!;
      this.serveAction(queue, chosen);
      this.begin(team, { ...pending, count: 1 }, skill);
      return;
    }
    if (this.settings.battleMode === 'raid') return;
    const character = this.config(team);
    const normal = this.ability(team, character.giftAbilities.normal)!;
    const enabled = this.settings.fighters[team].enabledAbilities;
    if (fighter.autoAt > this.time || !enabled.includes(normal.id)) return;
    const technique = this.ability(team, character.technique)!;
    const separation = distance(this.point(team), this.point(opposite(team)));
    const useTechnique =
      fighter.basicCasts >= 2 &&
      enabled.includes(technique.id) &&
      !(fighter.cooldowns[technique.id] > this.time) &&
      separation <= technique.range + radius;
    const skill = useTechnique ? technique : normal;
    if (
      fighter.cooldowns[skill.id] > this.time ||
      separation > skill.range + this.collisionRadius(opposite(team))
    )
      return;
    fighter.basicCasts = useTechnique ? 0 : Math.min(2, (fighter.basicCasts ?? 0) + 1);
    fighter.autoAt = this.time + this.settings.fighters[team].attackEvery + this.random() * 0.32;
    this.begin(
      team,
      this.action('automatic', team, skill.id, 'Arena', { automatic: true, priority: 1 }),
      skill,
    );
  }

  private emit(type: Effect['type'], team: Team, from: Point, to: Point, extra: Partial<Effect> = {}) {
    const character = this.config(team);
    this.onEffect?.({
      id: ++this.effectId,
      type,
      team,
      from,
      to,
      color:
        this.settings.battleMode === 'raid' && team === 'b'
          ? '#ffc072'
          : (character.effectColor ?? character.color),
      theme: this.settings.battleMode === 'raid' && team === 'b' ? 'shadow' : character.theme,
      ...extra,
    });
  }
  private dealDamage(team: Team, damage: number) {
    const opponent = this.fighters[opposite(team)];
    if (opponent.shieldUntil <= this.time) opponent.shield = 0;
    const blocked = Math.min(opponent.shield, damage);
    opponent.shield -= blocked;
    const armor =
      this.settings.battleMode === 'raid' && team === 'a'
        ? opponent.health <= this.maxHealth('b') / 2
          ? 0.77
          : 0.84
        : 1;
    const dealt = Math.min(opponent.health, Math.round((damage - blocked) * armor));
    opponent.health -= dealt;
    this.damage[team] += dealt;
    this.totalDamage[team] += dealt;
    return { blocked, dealt };
  }

  private applyHitTrait(team: Team, trait: HitTrait, skill: Ability, multiplier: number) {
    const recipient = trait.type === 'haste' ? team : opposite(team);
    const statuses = this.fighters[recipient].statuses;
    const alreadyActive = Boolean(statuses[trait.type]);
    switch (trait.type) {
      case 'burn': {
        const old = statuses.burn;
        const damage = Math.round(trait.damage * multiplier);
        if (damage <= 0) return;
        statuses.burn = {
          source: team,
          damage: Math.max(old?.damage ?? 0, damage),
          remaining: Math.max(old?.remaining ?? 0, trait.ticks),
          nextAt: old?.nextAt ?? this.time + BURN_INTERVAL,
        };
        break;
      }
      case 'mark':
        statuses.mark = { until: this.time + trait.duration };
        break;
      case 'slow':
      case 'haste': {
        const old = statuses[trait.type];
        const strongest = trait.type === 'slow' ? Math.min : Math.max;
        statuses[trait.type] = {
          until: Math.max(old?.until ?? 0, this.time + trait.duration),
          multiplier: strongest(old?.multiplier ?? 1, trait.speedMultiplier),
        };
        break;
      }
    }
    if (!alreadyActive)
      this.emit('status', team, this.point(team), this.point(recipient), {
        ...describeSkill(skill),
        status: trait.type,
      });
  }

  private updateStatuses(team: Team) {
    const fighter = this.fighters[team];
    const statuses = fighter.statuses;
    for (const key of ['slow', 'haste', 'mark'] as const)
      if (statuses[key] && statuses[key].until <= this.time) delete statuses[key];

    const burn = statuses.burn;
    if (!burn || burn.nextAt > this.time || fighter.health <= 0) return;
    burn.remaining--;
    burn.nextAt += BURN_INTERVAL;
    if (burn.remaining <= 0) delete statuses.burn;
    const { dealt } = this.dealDamage(burn.source, burn.damage);
    if (dealt)
      this.emit('impact', burn.source, this.point(burn.source), this.point(team), {
        status: 'burn',
        damage: dealt,
      });
  }

  private cleanse(team: Team, skill: Ability) {
    const statuses = this.fighters[team].statuses;
    if (!statuses.burn && !statuses.slow && !statuses.mark) return;
    delete statuses.burn;
    delete statuses.slow;
    delete statuses.mark;
    const point = this.point(team);
    this.emit('status', team, point, point, { ...describeSkill(skill), status: 'cleanse' });
  }

  private applyDamage(team: Team, action: Action, skill: Ability, impact: Point) {
    const target = opposite(team);
    const attacker = this.fighters[team];
    const opponent = this.fighters[target];
    if (opponent.health <= 0 || opponent.invulnerableUntil > this.time) return;
    const base =
      (skill.id === this.config(team).giftAbilities.normal
        ? this.settings.fighters[team].damage
        : (skill.damage * this.settings.fighters[team].damage) / this.config(team).damage) *
      action.multiplier;
    const critical = this.random() < this.config(team).crit;
    const markBonus = opponent.statuses.mark ? (skill.detonateMark ?? 0) : 0;
    const damage = calculateDamage(
      base * (1 + markBonus),
      this.config(target).defense,
      this.bonus(team),
      critical,
    );
    const { blocked, dealt } = this.dealDamage(team, damage);
    const detonated = Boolean(dealt && markBonus);
    if (detonated) delete opponent.statuses.mark;
    if (dealt && skill.onHit && opponent.health > 0)
      this.applyHitTrait(team, skill.onHit, skill, action.multiplier);
    this.addEnergy(team, dealt * this.config(team).passive.energyPerDamage);
    attacker.combo = attacker.comboUntil >= this.time ? attacker.combo + 1 : 1;
    attacker.comboUntil = this.time + 1.8;
    opponent.hitUntil = this.time + 0.19;
    opponent.invulnerableUntil = this.time + (skill.hits > 1 ? 0.075 : 0.15);
    const diminishing = this.time - opponent.lastStun < 1.8 ? 0.35 : 1;
    opponent.stunUntil = Math.max(opponent.stunUntil, this.time + skill.stun * diminishing);
    opponent.lastStun = this.time;
    const push = unit(
      distance(impact, this.point(target)) > 10 ? impact : this.point(team),
      this.point(target),
    );
    const force = (skill.knockback * this.config(target).passive.knockbackTaken) / opponent.body.mass;
    const retainedMotion = force < 0 ? 0 : 1;
    Body.setVelocity(opponent.body, {
      x: retainedMotion * opponent.body.velocity.x + push.x * force,
      y: retainedMotion * opponent.body.velocity.y + push.y * force,
    });
    this.emit('impact', team, this.point(team), this.point(target), {
      ...describeSkill(skill),
      damage: dealt,
      label: blocked && !dealt ? 'BLOCK' : undefined,
      major: skill.cinematic || skill.kind === 'slam',
      critical,
      status: detonated ? 'detonate' : undefined,
    });
  }

  private strike(team: Team, active: Active) {
    const { skill, action } = active;
    const from = this.point(team);
    const target = this.point(opposite(team));
    const direction = unit(from, target);
    const end = {
      x: from.x + direction.x * Math.min(distance(from, target), skill.range),
      y: from.y + direction.y * Math.min(distance(from, target), skill.range),
    };
    const fighter = this.fighters[team];
    const aim = unit(from, active.target);
    const beamEnd = { x: from.x + aim.x * skill.range, y: from.y + aim.y * skill.range };
    const visualEnd = skill.kind === 'slam' ? active.target : skill.kind === 'beam' ? beamEnd : end;
    this.emit('strike', team, from, visualEnd, {
      ...describeSkill(skill),
      label: skill.name,
      major: skill.cinematic,
      sound: action.sound,
    });
    switch (skill.kind) {
      case 'stretch':
        active.whip = { from, to: end, started: this.time, tested: 0 };
        break;
      case 'slam':
        if (distance(active.target, target) <= skill.range + this.collisionRadius(opposite(team)))
          this.applyDamage(team, action, skill, active.target);
        break;
      case 'projectile': {
        const size = skill.size ?? 10;
        const start = { x: from.x + direction.x * 38, y: from.y + direction.y * 38 };
        const speed = skill.cinematic ? 11 : 15;
        const bolt: Bolt = {
          id: ++this.projectileId,
          team,
          ...start,
          vx: direction.x * speed,
          vy: direction.y * speed,
          size,
          life: skill.range / speed,
          action,
          ability: skill,
          style: skill.cinematic ? 'sphere' : 'orb',
          theme: this.config(team).theme,
          bouncesLeft: skill.wallBounces,
          color: this.config(team).effectColor ?? this.config(team).color,
        };
        this.projectiles.push(Object.assign(this.projectilePool.pop() ?? bolt, bolt));
        break;
      }
      case 'beam': {
        if (
          segmentHits(from, beamEnd, target, this.collisionRadius(opposite(team)) + (skill.size ?? 20))
        )
          this.applyDamage(team, action, skill, target);
        break;
      }
      case 'dash':
        Body.setVelocity(fighter.body, {
          x: direction.x * (skill.dashSpeed ?? 21),
          y: direction.y * (skill.dashSpeed ?? 21),
        });
        if (skill.evade)
          fighter.invulnerableUntil = Math.max(fighter.invulnerableUntil, this.time + skill.evade);
        this.emit('dash', team, from, end, { ...describeSkill(skill) });
        break;
      case 'heal': {
        const after = healTo(fighter.health, this.maxHealth(team), action.heal);
        this.emit('heal', team, from, from, {
          ...describeSkill(skill),
          damage: after - fighter.health,
          label: skill.name,
        });
        if (skill.cleanse) this.cleanse(team, skill);
        fighter.health = after;
        break;
      }
      case 'shield':
        fighter.shield = Math.max(fighter.shield, skill.power ?? 0);
        fighter.shieldUntil = this.time + (action.duration || skill.duration || 0);
        this.emit('shield', team, from, from, { ...describeSkill(skill), label: skill.name });
        break;
      case 'transform': {
        const duration = action.duration || this.settings.fighters[team].transformationDuration;
        fighter.transformed = true;
        fighter.formUntil = duration ? this.time + duration : 0;
        this.emit('transform', team, from, from, {
          ...describeSkill(skill),
          label: this.config(team).transformation.name,
          major: true,
        });
        break;
      }
    }
  }
  private updateAction(team: Team) {
    const active = this.active[team];
    if (!active) return;
    if (active.until <= this.time || this.fighters[team].health <= 0) {
      this.active[team] = null;
      return;
    }
    const whip = active.whip;
    if (whip) {
      const progress = Math.min(1, (this.time - whip.started) / 0.19);
      const shape = (t: number) => Math.sin((t * Math.PI) / 2) ** 0.7;
      const position = (t: number) => ({
        x: whip.from.x + (whip.to.x - whip.from.x) * shape(t),
        y: whip.from.y + (whip.to.y - whip.from.y) * shape(t),
      });
      const current = position(progress);
      if (
        segmentHits(
          position(whip.tested),
          current,
          this.point(opposite(team)),
          this.collisionRadius(opposite(team)) + 14,
        )
      ) {
        active.whip = undefined;
        this.applyDamage(team, active.action, active.skill, current);
      } else if (progress === 1) active.whip = undefined;
      else whip.tested = progress;
    }
    if (active.remaining && active.strikeAt <= this.time && this.fighters[team].health > 0) {
      this.strike(team, active);
      active.struck = true;
      active.remaining--;
      active.strikeAt += active.skill.interval;
    }
  }
  private move(team: Team) {
    const fighter = this.fighters[team];
    const { body } = fighter;
    if (fighter.shieldUntil <= this.time) fighter.shield = 0;
    if (fighter.transformed && fighter.formUntil && fighter.formUntil <= this.time)
      fighter.transformed = false;
    if (fighter.comboUntil < this.time) fighter.combo = 0;
    if (fighter.health <= 0) {
      Body.setVelocity(body, { x: 0, y: 0 });
      body.isSensor = true;
      return;
    }
    const target =
      team === 'b' && this.settings.battleMode === 'raid' && this.fighters.a.health <= 0
        ? (this.companions.find((ally) => ally.health > 0) ?? this.point('a'))
        : this.point(opposite(team));
    const point = this.point(team);
    fighter.facing = target.x >= point.x ? 1 : -1;
    const active = this.active[team];
    if (
      fighter.stunUntil > this.time ||
      (active?.skill.kind === 'dash' && active.struck && !active.dashHit)
    )
      return;
    const cruise =
      this.config(team).speed *
      0.93 *
      (fighter.transformed ? 1 + this.settings.fighters[team].transformationSpeed : 1) *
      (fighter.statuses.slow?.multiplier ?? 1) *
      (fighter.statuses.haste?.multiplier ?? 1);
    const current = Math.hypot(body.velocity.x, body.velocity.y);
    // Launch once. During free travel only the magnitude recovers after an impulse.
    // The solver supplies all subsequent changes of heading, including grazing contacts.
    if (current < 0.001) {
      const launch = Math.atan2(target.y - point.y, target.x - point.x) + (team === 'a' ? 0.22 : -0.16);
      Body.setVelocity(body, { x: Math.cos(launch) * cruise, y: Math.sin(launch) * cruise });
      return;
    }
    const terrain = arenaMaps[this.mapId];
    const pace = current + (cruise - current) * (current > cruise ? (terrain.coast ?? 0.065) : 0.026);
    let drift = 0;
    for (const lane of terrain.currents ?? []) {
      const depth = Math.max(0, 1 - Math.abs(point.y - lane.centerY) / lane.halfWidth);
      drift += lane.direction * depth * 0.048;
    }
    Body.setVelocity(body, {
      x: (body.velocity.x * pace) / current + drift,
      y: (body.velocity.y * pace) / current,
    });
  }

  private updateProjectiles() {
    for (let index = this.projectiles.length - 1; index >= 0; index--) {
      const bolt = this.projectiles[index];
      if (this.settings.battleMode === 'raid' && this.fighters[bolt.team].health <= 0) {
        this.projectiles.splice(index, 1);
        this.projectilePool.push(bolt);
        continue;
      }
      const from = { x: bolt.x, y: bolt.y };
      const target = this.point(opposite(bolt.team));
      const turn = bolt.ability.tracking ?? 0;
      if (turn) {
        const speed = Math.hypot(bolt.vx, bolt.vy) || 1;
        const current = { x: bolt.vx / speed, y: bolt.vy / speed };
        const aim = unit(from, target);
        const direction = unit(
          { x: 0, y: 0 },
          {
            x: current.x * (1 - turn) + aim.x * turn,
            y: current.y * (1 - turn) + aim.y * turn,
          },
        );
        bolt.vx = direction.x * speed;
        bolt.vy = direction.y * speed;
      }
      bolt.x += bolt.vx;
      bolt.y += bolt.vy;
      bolt.life--;
      const collided = segmentHits(
        from,
        bolt,
        target,
        this.collisionRadius(opposite(bolt.team)) + bolt.size,
      );
      if (collided) this.applyDamage(bolt.team, bolt.action, bolt.ability, { x: bolt.x, y: bolt.y });
      const outsideX = bolt.x < 0 || bolt.x > width;
      const outsideY = bolt.y < 0 || bolt.y > height;
      if (!collided && bolt.life > 0 && (outsideX || outsideY) && (bolt.bouncesLeft ?? 0) > 0) {
        bolt.bouncesLeft = (bolt.bouncesLeft ?? 0) - 1;
        if (outsideX) bolt.vx *= -1;
        if (outsideY) bolt.vy *= -1;
        bolt.x = clamp(bolt.x, 0, width);
        bolt.y = clamp(bolt.y, 0, height);
        this.emit('ricochet', bolt.team, from, { x: bolt.x, y: bolt.y }, describeSkill(bolt.ability));
        continue;
      }
      if (collided || bolt.life <= 0 || outsideX || outsideY) {
        this.projectiles.splice(index, 1);
        this.projectilePool.push(bolt);
      }
    }
  }

  tick() {
    if (this.paused || this.phase === 'WAITING') return;
    this.time += TICK;
    if (this.phase === 'COUNTDOWN' && this.time >= this.phaseUntil)
      this.change('FIGHTING', this.settings.duration);
    if (this.phase === 'ROUND_END' && this.time >= this.phaseUntil)
      this.change('INTERMISSION', this.settings.intermission);
    if (this.phase === 'INTERMISSION' && this.time >= this.phaseUntil) this.change('NEXT_ROUND', 0.24);
    if (this.phase === 'NEXT_ROUND' && this.time >= this.phaseUntil) this.nextRound();
    if (this.phase !== 'FIGHTING') return;
    const before = { a: this.point('a'), b: this.point('b') };
    for (const team of teams) this.updateStatuses(team);
    for (const team of teams) {
      if (this.settings.battleMode !== 'raid' || team === 'a') {
        this.schedule(team);
        this.updateAction(team);
      }
      this.move(team);
    }
    Engine.update(this.engine, STEP);
    for (const team of teams) {
      const { body } = this.fighters[team];
      const point = this.point(team);
      const edgeRadius = this.collisionRadius(team);
      if (
        point.x < edgeRadius ||
        point.x > width - edgeRadius ||
        point.y < edgeRadius ||
        point.y > height - edgeRadius
      ) {
        // Mirror the overrun as well as the normal velocity so shallow wall hits keep sliding.
        const edge = {
          x: clamp(point.x, edgeRadius, width - edgeRadius),
          y: clamp(point.y, edgeRadius, height - edgeRadius),
        };
        const vx = body.velocity.x,
          vy = body.velocity.y;
        Body.setPosition(body, { x: 2 * edge.x - point.x, y: 2 * edge.y - point.y });
        Body.setVelocity(body, {
          x: edge.x === point.x ? vx : (edge.x === edgeRadius ? 1 : -1) * Math.abs(vx),
          y: edge.y === point.y ? vy : (edge.y === edgeRadius ? 1 : -1) * Math.abs(vy),
        });
      }
      const active = this.active[team];
      if (
        this.fighters[team].health > 0 &&
        active?.skill.kind === 'dash' &&
        active.struck &&
        !active.dashHit &&
        segmentHits(
          before[team],
          this.point(team),
          this.point(opposite(team)),
          this.collisionRadius(team) + this.collisionRadius(opposite(team)) + 2,
        )
      ) {
        active.dashHit = true;
        this.applyDamage(team, active.action, active.skill, this.point(team));
      }
    }
    this.updateProjectiles();
    this.updateRaid();
    const { a, b } = this.fighters;
    if (this.partyKnockedOut() || b.health <= 0 || this.time >= this.phaseUntil) {
      this.winner =
        this.settings.battleMode === 'raid'
          ? b.health <= 0
            ? 'a'
            : 'b'
          : a.health === b.health
            ? 'draw'
            : a.health > b.health
              ? 'a'
              : 'b';
      if (this.winner !== 'draw') {
        this.wins[this.winner]++;
        const point =
          this.winner === 'a' && a.health <= 0
            ? (this.companions.find((ally) => ally.health > 0) ?? this.point('a'))
            : this.point(this.winner);
        this.emit('victory', this.winner, point, point, { major: true });
      }
      this.change('ROUND_END', 4);
    }
  }

  private bonus(team: Team) {
    return this.fighters[team].transformed
      ? Math.min(this.settings.maxDamageBonus, this.settings.fighters[team].transformationDamage)
      : 0;
  }
  private state(team: Team): FighterState {
    const f = this.fighters[team],
      active = this.active[team];
    if (f.health <= 0) return 'DEAD';
    if (this.phase !== 'FIGHTING' || this.paused) return 'IDLE';
    if (f.hitUntil > this.time) return 'HIT';
    if (f.stunUntil > this.time) return 'STUNNED';
    if (!active) return 'MOVING';
    if (active.skill.kind === 'transform') return 'TRANSFORMING';
    if (!active.struck) return 'CASTING';
    if (active.skill.kind === 'dash') return 'DASHING';
    return active.remaining ? 'ATTACKING' : 'RECOVERING';
  }
  view(team: Team): FighterView {
    const f = this.fighters[team],
      config = this.config(team);
    return {
      ...this.point(team),
      team,
      characterId: config.id,
      health: f.health,
      maxHealth: this.maxHealth(team),
      energy: Math.min(1, f.energy / this.settings.energyThreshold),
      shield: f.shield,
      form: f.transformed ? config.transformation.name : config.baseForm,
      empowered: f.transformed,
      bonus: this.bonus(team),
      facing: f.facing,
      state: this.state(team),
      combo: f.combo,
      statuses: Object.keys(f.statuses) as CombatStatus[],
    };
  }
  get bolts(): Projectile[] {
    return this.projectiles.map(({ id, x, y, team, size, color, style, theme, vx, vy, ability }) => ({
      id,
      x,
      y,
      team,
      size,
      color,
      style,
      theme,
      abilityId: ability.id,
      heading: Math.atan2(vy, vx),
    }));
  }

  checkpoint() {
    const save = (team: Team) => {
      const { body, ...status } = this.fighters[team];
      return { ...status, point: this.point(team), velocity: { ...body.velocity } };
    };
    return {
      fighters: { a: save('a'), b: save('b') },
      active: this.active,
      queues: this.queues,
      projectiles: this.projectiles,
      projectileId: this.projectileId,
      effectId: this.effectId,
      companions: this.companions,
      raidVolleyAt: this.raidVolleyAt,
      titanReady: this.titanReady,
      titanTurn: this.titanTurn,
      titanCast: this.titanCast,
      titanCooldowns: this.titanCooldowns,
      time: this.time,
      phaseUntil: this.phaseUntil,
      phase: this.phase,
      mappingReady: [...this.mappingReady] as [string, number][],
      round: this.round,
      mapId: this.mapId,
      paused: this.paused,
      winner: this.winner,
      wins: this.wins,
      damage: this.damage,
      totalDamage: this.totalDamage,
    };
  }
  restore(saved: ReturnType<Battle['checkpoint']>) {
    for (const team of teams) {
      const { point, velocity, ...status } = saved.fighters[team];
      const body = this.fighters[team].body;
      Object.assign(this.fighters[team], status);
      Body.setPosition(body, point);
      Body.setVelocity(body, velocity);
    }
    Object.assign(this, {
      ...saved,
      fighters: this.fighters,
      mappingReady: new Map(saved.mappingReady),
      companions: (saved.companions ?? []).map((ally) => {
        const maxHealth = characters[ally.characterId].health;
        return {
          ...ally,
          maxHealth,
          health: ally.health ?? maxHealth,
          recoil: ally.recoil ?? { x: 0, y: 0 },
        };
      }),
      raidVolleyAt: saved.raidVolleyAt ?? saved.time + 0.5,
      titanReady: saved.titanReady ?? saved.time + 2,
      titanTurn: saved.titanTurn ?? 0,
      titanCooldowns: saved.titanCooldowns ?? {},
      titanCast: saved.titanCast,
    });
    if (this.settings.battleMode === 'raid') {
      this.fighters.a.health = Math.min(this.fighters.a.health, this.maxHealth('a'));
      this.active.b = null;
      this.projectiles = this.projectiles.filter((bolt) => bolt.team !== 'b');
    }
    this.installMap(saved.mapId ?? 'grid');
  }
}
