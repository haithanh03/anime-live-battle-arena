import type { AbilityKind, Point } from './index';

export const titanSkills = {
  'eclipse-pulse': {
    name: 'Eclipse Pulse',
    description: 'A wide shockwave around the Titan.',
    damage: 156,
    windup: 1.1,
    cooldown: 6,
    radius: 340,
    knockback: 16,
  },
  'meteor-fall': {
    name: 'Meteor Fall',
    description: 'A meteor crashes into a marked circle.',
    damage: 256,
    windup: 0.95,
    cooldown: 7,
    radius: 195,
    knockback: 21,
  },
  'solar-cleave': {
    name: 'Solar Cleave',
    description: 'A beam cuts across a wide strip of the arena.',
    damage: 219,
    windup: 1,
    cooldown: 6,
    width: 182,
    knockback: 18,
  },
  'total-eclipse': {
    name: 'Total Eclipse',
    description: 'Two overlapping blasts cover the Titan and its target.',
    damage: 220,
    windup: 1.45,
    cooldown: 16,
    radius: 330,
    knockback: 24,
  },
} as const;
export type TitanSkill = keyof typeof titanSkills;
export type TitanZone = { center: Point; radius: number } | { from: Point; to: Point; width: number };
export const raidHeroSize = 116;
export const raidBossSize = 232;

export function titanGiftSkill(kind: AbilityKind, ultimate: boolean): TitanSkill {
  if (ultimate || kind === 'transform') return 'total-eclipse';
  if (kind === 'slam') return 'meteor-fall';
  if (kind === 'beam' || kind === 'projectile' || kind === 'stretch' || kind === 'dash')
    return 'solar-cleave';
  return 'eclipse-pulse';
}

export function isTitanSkill(id: string): id is TitanSkill {
  return Object.hasOwn(titanSkills, id);
}
