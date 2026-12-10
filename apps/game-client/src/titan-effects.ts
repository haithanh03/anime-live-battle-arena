import type Phaser from 'phaser';
import type { Point } from '../../../packages/shared/src/index';

import type { TitanSkill, TitanZone } from '../../../packages/shared/src/raid';

const palettes: Record<TitanSkill, [number, number]> = {
  'eclipse-pulse': [0xff803c, 0xffdf77],
  'meteor-fall': [0xf33d39, 0xffad55],
  'solar-cleave': [0xffb53b, 0xfff2b8],
  'total-eclipse': [0xab63f9, 0xf9c5ff],
};

export function drawTitanEffect(
  g: Phaser.GameObjects.Graphics,
  skill: TitanSkill,
  zones: TitanZone[],
  charging: boolean,
  p: number,
  intensity: number,
) {
  const [outer, inner] = palettes[skill];
  const fade = (1 - p) * intensity;
  for (const zone of zones) {
    if ('width' in zone) {
      const angle = Math.atan2(zone.to.y - zone.from.y, zone.to.x - zone.from.x);
      const length = Math.hypot(zone.to.x - zone.from.x, zone.to.y - zone.from.y);
      g.save().translateCanvas(zone.from.x, zone.from.y).rotateCanvas(angle);
      if (charging) {
        g.fillStyle(outer, 0.16 * intensity).fillRect(0, -zone.width / 2, length, zone.width);
        g.lineStyle(3, inner, 0.76 * intensity).strokeRect(0, -zone.width / 2, length, zone.width);
        g.fillStyle(inner, 0.24 * intensity).fillRect(0, -3, p * length, 6);
      } else {
        const half = zone.width * (0.5 - 0.36 * p);
        g.fillStyle(outer, fade * 0.72).fillRect(0, -half, length, half * 2);
        g.fillStyle(inner, fade * 0.94).fillRect(0, -half * 0.34, length, half * 0.68);
        for (const side of [-1, 1]) {
          g.lineStyle(8, inner, fade).lineBetween(0, side * half, length, side * half * 0.75);
        }
      }
      g.restore();
      continue;
    }
    const { center, radius } = zone;
    const { x, y } = center;
    if (charging) {
      g.fillStyle(outer, (0.065 + p * 0.16) * intensity).fillCircle(x, y, radius);
      g.lineStyle(3, inner, intensity * 0.85).strokeCircle(x, y, radius);
      g.lineStyle(2, outer, intensity)
        .beginPath()
        .arc(x, y, radius - 7, -Math.PI / 2, Math.PI * (2 * p - 0.5))
        .strokePath();
      if (skill === 'meteor-fall' && p > 0.45) {
        const fall = ((p - 0.45) / 0.55) ** 2;
        const head = { x: x + 145 * (1 - fall), y: y - 280 * (1 - fall) };
        g.lineStyle(32, outer, fall * intensity).lineBetween(head.x + 49, head.y - 92, head.x, head.y);
        g.fillStyle(inner, fall * intensity).fillCircle(head.x, head.y, 31);
      }
      continue;
    }
    const reach = radius * (0.28 + p * 0.72);
    g.fillStyle(outer, fade * 0.34).fillCircle(x, y, radius);
    g.lineStyle(4, inner, fade * 0.75).strokeCircle(x, y, radius);
    g.lineStyle(10, outer, fade * 0.58).strokeCircle(x, y, Math.max(8, reach - 38));
    if (skill === 'total-eclipse') {
      g.fillStyle(0x200c38, fade * 0.83).fillCircle(x, y, radius * (0.53 - p * 0.18));
      g.lineStyle(9, inner, fade).strokeCircle(x, y, radius * (0.53 - p * 0.18));
    }
    g.lineStyle(19, outer, fade).strokeCircle(x, y, reach);
    g.lineStyle(5, inner, fade).strokeCircle(x, y, reach);
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6 + p * 0.19;
      const point = (r: number): Point => ({ x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r });
      const start = point(Math.max(12, reach - 31));
      const end = point(Math.min(radius, reach + 16));
      g.lineStyle(i % 3 === 0 ? 7 : 3, inner, fade).lineBetween(start.x, start.y, end.x, end.y);
    }
    if (skill === 'meteor-fall') {
      const meteorY = y - 145 * p;
      g.lineStyle(25 * (1 - p) + 2, inner, fade).lineBetween(x - 68, meteorY - 112, x, y);
      g.fillStyle(outer, fade).fillCircle(x, y, 52 * (1 - p));
    }
  }
}
