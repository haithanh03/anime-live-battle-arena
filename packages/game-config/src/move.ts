import type { Ability } from '../../shared/src/index';

export const move = (
  id: string,
  name: string,
  kind: Ability['kind'],
  damage: number,
  options: Partial<Ability> = {},
): Ability => ({
  id,
  name,
  kind,
  damage,
  range: 275,
  cooldown: 1.3,
  windup: 0.19,
  interval: 0.21,
  hits: 1,
  priority: 1,
  knockback: 4,
  stun: 0.12,
  description: name,
  ...options,
});
