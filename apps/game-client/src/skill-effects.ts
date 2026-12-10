import Phaser from 'phaser';
import type {
  CombatStatus,
  CombatTheme,
  Effect,
  Point,
  Projectile,
} from '../../../packages/shared/src/index';

type Graphics = Phaser.GameObjects.Graphics;
type Accent = {
  from: Point;
  to: Point;
  angle: number;
  progress: number;
  opacity: number;
  major: boolean;
  tint: number;
  event: Effect;
};

const white = 0xf7fbff;
const polar = (center: Point, angle: number, distance: number): Point => ({
  x: center.x + Math.cos(angle) * distance,
  y: center.y + Math.sin(angle) * distance,
});

function path(g: Graphics, points: Point[], width: number, color: number, alpha: number) {
  g.lineStyle(width, color, alpha).beginPath().moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) g.lineTo(point.x, point.y);
  g.strokePath();
}

function arc(
  g: Graphics,
  center: Point,
  radius: number,
  start: number,
  end: number,
  color: number,
  alpha: number,
  width = 2,
) {
  g.lineStyle(width, color, alpha).beginPath().arc(center.x, center.y, radius, start, end).strokePath();
}

function ring(g: Graphics, center: Point, radius: number, color: number, alpha: number, width = 2) {
  g.lineStyle(width, color, alpha).strokeCircle(center.x, center.y, radius);
}

function lightning(g: Graphics, from: Point, to: Point, tint: number, opacity: number, parity: number) {
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const points = [from];
  const count = Math.max(3, Math.min(9, Math.floor(length / 37)));
  for (let i = 1; i < count; i++) {
    const offset =
      (i % 2 === parity ? 1 : -1) * Math.min(20, length * 0.16) * Math.sin((i / count) * Math.PI * 0.91);
    points.push({
      x: from.x + (dx * i) / count - (dy / length) * offset,
      y: from.y + (dy * i) / count + (dx / length) * offset,
    });
  }
  points.push(to);
  path(g, points, 8, tint, opacity * 0.55);
  path(g, points, 2.4, white, opacity);
}

const styles: Record<CombatTheme, (g: Graphics, f: Accent) => void> = {
  rubber(g, { event, from, to, angle, progress, opacity, tint, major }) {
    if (event.type === 'strike' && event.kind === 'stretch') {
      const extension = Math.sin(progress * Math.PI);
      for (let i = 0; i < 3; i++) {
        const origin = polar(from, angle, 54 + i * 27 + 22 * extension);
        arc(g, origin, 14 + i * 5, angle - 0.83, angle + 0.83, white, opacity * 0.54, 2.5);
      }
    }
    if (event.type === 'impact' && event.kind === 'dash') {
      const bend = polar(
        { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        angle + Math.PI / 2,
        18 * (1 - progress),
      );
      path(g, [from, bend, to], 11, tint, opacity * 0.74);
      path(g, [from, bend, to], 3, white, opacity * 0.71);
      arc(g, to, 21 + progress * 31, angle - 2.3, angle + 0.88, tint, opacity, 4);
    }
    if ((event.type === 'impact' && event.kind === 'slam') || event.type === 'transform') {
      const core = event.type === 'transform' ? from : to;
      for (let i = 0; i < 7; i++) {
        const point = polar(
          core,
          (i * Math.PI * 2) / 7 + progress * 0.8,
          30 + progress * (major ? 124 : 78),
        );
        g.fillStyle(0xe7fff5, opacity * 0.34).fillCircle(point.x, point.y, 6 + 17 * progress);
        ring(g, point, 8 + progress * 19, tint, opacity * 0.5);
      }
    }
  },
  ki(g, { event, from, to, angle, progress, opacity, tint, major }) {
    if (event.type === 'cast') {
      const span = major ? 150 : 90;
      const center = polar(from, angle, 55);
      for (let ray = 0; ray < 7; ray++) {
        const orbit = ray * 0.9 - progress * 1.9;
        path(
          g,
          [
            polar(center, orbit, 18 + (1 - progress) * span),
            polar(center, orbit, 13 + (1 - progress) * 20),
          ],
          2,
          tint,
          opacity,
        );
      }
      ring(g, center, 13 + progress * 20, white, opacity * 0.75, 3);
    } else if (event.type === 'strike' && event.kind === 'beam') {
      const side = (point: Point, offset: number) => polar(point, angle + Math.PI / 2, offset);
      for (const offset of [-1, 1]) {
        const start = side(polar(from, angle, 45), offset * 12);
        const end = side(to, offset * (24 + 28 * progress));
        path(g, [start, side(polar(from, angle, 120), 41 * offset), end], 2, tint, opacity);
      }
    } else if (event.type === 'transform') {
      for (let i = 0; i < 4; i++)
        arc(
          g,
          from,
          55 + progress * (35 + i * 19),
          i * 1.55 + progress * 3,
          i * 1.55 + 1 + progress * 3,
          tint,
          opacity * 0.82,
          4,
        );
    }
  },
  flame(g, { event, from, to, progress, opacity, tint, major }) {
    const core = event.type === 'cast' && event.kind !== 'slam' ? from : to;
    const charging = event.type === 'cast';
    const reach = (major ? 155 : 99) * (charging ? 0.86 - 0.46 * progress : 0.37 + progress * 0.64);
    for (let i = 0; i < (major ? 12 : 7); i++) {
      const roll = i * 1.05 + progress * (charging ? 4 : 2);
      const spark = polar(core, roll, reach + Math.sin(i * 2.4) * 18);
      const origin = polar(core, roll - 0.24, reach * 0.62);
      path(
        g,
        [origin, polar(core, roll - 0.19, reach * 0.89), spark],
        major ? 5 : 3,
        tint,
        opacity * 0.91,
      );
      g.fillStyle(0xffd188, opacity * 0.92).fillCircle(spark.x, spark.y, major ? 3.4 : 2.4);
    }
    if (event.type === 'strike' && event.kind === 'slam') {
      arc(g, to, 53 + progress * 31, 0, Math.PI * 2, 0xffbd75, opacity, 5);
      const tip = {
        x: to.x + Math.sin(progress * 16) * 16,
        y: to.y - Math.max(20, 164 * (1 - progress)),
      };
      path(g, [to, { x: to.x - 12, y: to.y - 47 }, tip], 13, tint, opacity * 0.66);
    }
  },
  tide(g, { event, from, to, angle, progress, opacity, tint, major }) {
    if (event.type === 'strike' && event.kind === 'beam') {
      for (let i = 0; i < 3; i++) {
        const p = (progress + i / 3) % 1;
        const center = {
          x: Phaser.Math.Linear(from.x, to.x, p),
          y: Phaser.Math.Linear(from.y, to.y, p),
        };
        arc(g, center, 31 + 13 * p, angle - 1.25, angle + 1.25, tint, opacity * 0.8, 9);
        arc(g, center, 35 + 13 * p, angle - 1.18, angle + 1.0, white, opacity * 0.85, 2);
      }
    } else {
      const reach = event.type === 'shield' ? 71 : 35 + progress * (major ? 152 : 92);
      for (let i = 0; i < 3; i++) {
        g.lineStyle(i === 0 ? 5 : 2, i === 1 ? white : tint, opacity * (0.8 - 0.17 * i)).strokeEllipse(
          to.x,
          to.y + i * 8,
          (reach - i * 8) * 2,
          (reach - i * 8) * (event.type === 'shield' ? 1.7 : 0.88),
        );
      }
      for (let i = 0; i < 5; i++) {
        const foam = polar(to, i * 1.2 + progress * 2, reach * 0.8);
        g.fillStyle(0xd9feff, opacity * 0.55).fillCircle(foam.x, foam.y + 12, 2 + i * 0.7);
      }
    }
  },
  shadow(g, { event, from, to, angle, progress, opacity, tint, major }) {
    const portal = event.type === 'dash' ? from : to;
    const reach = (major ? 114 : 67) * (0.78 + 0.52 * progress);
    if (event.type === 'dash') {
      g.fillStyle(0x1c1031, opacity * 0.52).fillEllipse(from.x, from.y, 96, 147);
      g.lineStyle(3, tint, opacity * 0.86).strokeEllipse(from.x, from.y, 100 + progress * 35, 153);
    } else if (event.type === 'strike' && event.kind === 'beam') {
      for (let i = 0; i < 3; i++) {
        const phase = (0.24 + progress + i * 0.2) % 1;
        const p = {
          x: Phaser.Math.Linear(from.x, to.x, phase),
          y: Phaser.Math.Linear(from.y, to.y, phase),
        };
        arc(g, p, 24 + progress * 22, angle - 1.16, angle + 1.16, white, opacity, 3);
      }
    } else {
      for (let i = 0; i < 2; i++) {
        const start = angle + progress * 3.3 + Math.PI * i;
        arc(g, portal, reach, start, start + 1.58, tint, opacity * 0.92, 9);
        arc(g, portal, reach + 2, start + 0.19, start + 1.38, white, opacity * 0.65, 2.5);
      }
    }
  },
  storm(g, { event, from, to, progress, opacity, tint, major, angle }) {
    if (event.type === 'strike' && event.kind === 'beam') {
      lightning(g, from, to, tint, opacity, event.id % 2);
    } else if (event.type === 'dash' || event.type === 'ricochet') {
      lightning(g, from, to, tint, opacity * 0.82, event.id % 2);
      arc(g, to, 26 + progress * 57, angle - 1.25, angle + 1.25, white, opacity, 3);
    } else {
      for (let i = 0; i < (major ? 5 : 3); i++) {
        const arm = i * 2.2 + progress * 1.4;
        lightning(
          g,
          polar(to, arm, 27),
          polar(to, arm, (major ? 105 : 66) * (0.62 + progress)),
          tint,
          opacity * 0.72,
          i % 2,
        );
      }
    }
  },
};

export function drawSkillAccent(
  g: Graphics,
  event: Effect,
  progress: number,
  intensity: number,
  reduced: boolean,
) {
  if (!event.theme || (event.type === 'cast' && (event.duration ?? 0) < 0.32)) return;
  if (event.type === 'strike' && ['heal', 'shield', 'transform', 'dash'].includes(event.kind ?? ''))
    return;
  const quiet = !event.major && (event.type === 'impact' || event.type === 'strike') && !event.status;
  const opacity = (1 - progress) ** 0.65 * intensity * (reduced ? 0.56 : quiet ? 0.51 : 0.93);
  if (opacity < 0.02) return;
  const { from, to } = event;
  styles[event.theme](g, {
    from,
    to,
    event,
    progress,
    opacity,
    major: Boolean(event.major),
    angle: Math.atan2(to.y - from.y, to.x - from.x),
    tint: Phaser.Display.Color.HexStringToColor(event.color ?? '#c3e4ff').color,
  });
}

export function drawProjectileAccent(
  g: Graphics,
  bolt: Projectile,
  position: Point,
  time: number,
  intensity: number,
) {
  if (!bolt.theme || bolt.heading === undefined || intensity <= 0) return;
  const tint = Phaser.Display.Color.HexStringToColor(bolt.color).color;
  const heading = bolt.heading;
  const tail = polar(position, heading + Math.PI, Math.min(84, 23 + bolt.size * 1.15));
  if (bolt.theme === 'storm') {
    lightning(g, tail, position, tint, intensity * 0.63, bolt.id % 2);
  } else if (bolt.theme === 'flame' || bolt.theme === 'ki') {
    path(g, [tail, position], Math.max(3, bolt.size * 0.64), tint, intensity * 0.56);
    const count = bolt.style === 'sphere' ? 4 : 2;
    for (let i = 0; i < count; i++) {
      const mote = polar(
        polar(position, heading + Math.PI, 7 + i * 10),
        heading + Math.PI / 2,
        Math.sin(time * 16 + i * 1.4) * bolt.size * 0.44,
      );
      g.fillStyle(i % 2 ? white : tint, intensity * 0.8).fillCircle(
        mote.x,
        mote.y,
        2.1 + bolt.size * 0.1,
      );
    }
  } else if (bolt.theme === 'tide') {
    arc(g, position, bolt.size * 1.42, heading - 1.23, heading + 1.23, white, intensity * 0.68, 2);
  }
}

export function drawStatuses(
  g: Graphics,
  statuses: CombatStatus[],
  at: Point,
  seconds: number,
  intensity: number,
) {
  for (const status of statuses) {
    const opacity = intensity * 0.66;
    switch (status) {
      case 'burn':
        for (let i = 0; i < 6; i++) {
          const position = polar(at, i * 1.06 + seconds * 1.6, 69 + i * 2);
          const lift = (seconds * 43 + i * 8) % 31;
          path(g, [position, { x: position.x - 7, y: position.y - lift - 6 }], 3, 0xff8c66, opacity);
        }
        break;
      case 'slow':
        g.lineStyle(3, 0x79dfff, opacity).strokeEllipse(at.x, at.y + 39, 145, 47);
        g.lineStyle(1.5, white, opacity * 0.63).strokeEllipse(at.x, at.y + 46, 116, 29);
        break;
      case 'mark': {
        const mark = { x: at.x, y: at.y - 66 + 3 * Math.sin(seconds * 5) };
        arc(g, mark, 13, 0.19, 5.22, 0xe9b7ff, opacity, 4);
        g.fillStyle(0xf0d9ff, opacity).fillCircle(mark.x + 12, mark.y - 10, 3);
        break;
      }
      case 'haste':
        arc(g, at, 70, seconds * 6, seconds * 6 + 1.11, 0x9fffe4, opacity, 3);
        arc(g, at, 76, seconds * 6 + 2.7, seconds * 6 + 3.7, white, opacity, 2);
        break;
    }
  }
}
