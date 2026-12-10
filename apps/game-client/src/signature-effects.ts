import type Phaser from 'phaser';
import type { Effect, Projectile } from '../../../packages/shared/src/index';

type Graphics = Phaser.GameObjects.Graphics;
const ivory = 0xfff8df;
const tau = Math.PI * 2;

// All shapes below use local coordinates. The caller puts the origin on the caster,
// contact point or projectile so the same choreography works from either side.
function polygon(g: Graphics, color: number, alpha: number, coords: number[]) {
  g.fillStyle(color, alpha).beginPath().moveTo(coords[0], coords[1]);
  for (let i = 2; i < coords.length; i += 2) g.lineTo(coords[i], coords[i + 1]);
  g.closePath().fillPath();
}

function phoenix(g: Graphics, size: number, flap: number, alpha: number) {
  g.save().scaleCanvas(size, size);
  for (const side of [-1, 1]) {
    g.save().scaleCanvas(1, side);
    polygon(g, 0xff5235, alpha, [
      13,
      0,
      3,
      13,
      -24,
      32 + flap,
      -12,
      16,
      -32,
      23,
      -17,
      8,
      -30,
      9,
      -10,
      0,
    ]);
    polygon(g, 0xffcb66, alpha, [9, 1, -1, 8, -19, 20 + flap * 0.65, -7, 9, -15, 8]);
    g.restore();
  }
  polygon(g, ivory, alpha, [19, 0, 6, 5, -24, 0, 4, -5]);
  g.restore();
}

function crest(g: Graphics, size: number, alpha: number) {
  g.save().scaleCanvas(size, size);
  polygon(
    g,
    0x2784c9,
    alpha,
    [
      -52, 23, -32, 10, -12, -20, 1, -31, 18, -32, 31, -23, 34, -10, 24, -18, 13, -16, 8, -8, 12, 2, 31,
      13, 53, 22, 15, 20, -8, 26,
    ],
  );
  polygon(
    g,
    0xc7fff6,
    alpha,
    [-28, 10, -12, -22, 2, -34, 19, -35, 32, -25, 34, -10, 24, -20, 14, -20, 6, -14, 0, -16, -8, -11],
  );
  g.restore();
}

function eclipse(g: Graphics, size: number, alpha: number) {
  g.fillStyle(0xbb87fc, alpha).fillCircle(0, 0, size);
  g.fillStyle(0x21132f, alpha).fillCircle(size * 0.14, -size * 0.08, size * 0.91);
  g.lineStyle(1.6, 0xefd7ff, alpha).strokeEllipse(0, 0, size * 2.85, size * 0.55);
}

function fist(g: Graphics, size: number, alpha: number) {
  g.save().scaleCanvas(size, size);
  polygon(g, 0x173e42, alpha, [-24, -12, -6, -21, 14, -19, 24, -10, 22, 10, 12, 18, -12, 18, -24, 10]);
  polygon(g, 0xabedc9, alpha, [-20, -10, -5, -17, 12, -15, 20, -8, 18, 8, 9, 14, -11, 13, -20, 8]);
  for (let i = 0; i < 3; i++)
    g.lineStyle(2, 0x367c73, alpha).lineBetween(9 - i * 8, -15, 11 - i * 8, -5);
  g.restore();
}

export function drawClash(g: Graphics, event: Effect, p: number, alpha: number) {
  g.save()
    .translateCanvas(event.to.x, event.to.y)
    .rotateCanvas(Math.atan2(event.to.y - event.from.y, event.to.x - event.from.x));
  for (const side of [-1, 1]) {
    g.save().scaleCanvas(1, side);
    polygon(g, 0xffedb4, alpha, [
      -12,
      -1 - p * 24,
      2,
      -9 - p * 75,
      4,
      -25 - p * 70,
      12,
      -21 - p * 34,
      5,
      -2 - p * 24,
    ]);
    g.restore();
  }
  g.restore();
}

export function drawSignature(g: Graphics, event: Effect, p: number, intensity: number): boolean {
  const { type, abilityId: id, from, to } = event;
  const alpha = Math.pow(1 - p, 0.65) * intensity;
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  if ((type === 'strike' || type === 'cast') && id === 'skybreaker') {
    g.save().translateCanvas(to.x, to.y);
    if (type === 'cast') {
      const y = -230 * (1 - p * p);
      g.lineStyle(3, 0x99efd0, intensity * 0.7).strokeEllipse(0, 0, 220 - p * 100, 42);
      g.translateCanvas(0, y).rotateCanvas(Math.PI / 2);
      fist(g, 1 + p * 1.9, intensity * (0.35 + p * 0.6));
    } else {
      for (let i = 0; i < 8; i++) {
        g.save().rotateCanvas((i * tau) / 8);
        polygon(g, i % 2 ? ivory : 0x87d5b5, alpha, [
          27 + p * 36,
          -6,
          55 + p * 91,
          -3,
          80 + p * 85,
          0,
          41 + p * 58,
          5,
        ]);
        g.restore();
      }
      g.rotateCanvas(Math.PI / 2);
      fist(g, 2.8 - p, alpha);
    }
    g.restore();
  } else if (type === 'cast' && (id === 'flare-orb' || id === 'spirit' || id === 'supercell')) {
    g.save().translateCanvas(from.x, from.y - 63 - p * 24);
    drawMissile(g, id, 12 + 31 * p, p, intensity * (0.5 + p * 0.5));
    g.restore();
  } else if (id === 'solar-drop' && (type === 'cast' || type === 'strike')) {
    g.save().translateCanvas(to.x, to.y);
    if (type === 'cast') {
      g.lineStyle(2, 0xffac62, intensity * 0.8).strokeEllipse(0, 0, 112, 30);
      g.translateCanvas(-105 * (1 - p * p), -195 * (1 - p * p)).rotateCanvas(1.1);
      drawMissile(g, 'cinder', 18 + 8 * p, p, intensity);
    } else {
      for (let i = -2; i <= 2; i++) {
        const x = i * (16 + 19 * p);
        polygon(g, i % 2 ? 0xff8a43 : 0xffcb66, alpha, [
          x - 13,
          7,
          x * 1.3 - 7,
          -24,
          x * 1.6,
          -(90 - Math.abs(i) * 21) * (1.2 - p),
          x + 12,
          4,
        ]);
      }
    }
    g.restore();
  } else if (type === 'strike' && (id === 'reef-surge' || id === 'breakwater' || id === 'tidal-crush')) {
    const beam = id === 'reef-surge';
    g.save().translateCanvas(beam ? from.x : to.x, beam ? from.y : to.y);
    if (beam) {
      g.rotateCanvas(angle).translateCanvas(span * p, 0);
      crest(g, 1.15, alpha);
    } else {
      const count = id === 'tidal-crush' ? 5 : 2;
      for (let i = 0; i < count; i++) {
        const direction = (i * tau) / count + (count === 5 ? p * 0.85 : 0);
        const reach = (count === 5 ? 132 : 81) * p;
        g.save().translateCanvas(Math.cos(direction) * reach, Math.sin(direction) * reach * 0.64);
        g.scaleCanvas(Math.cos(direction) < 0 ? -1 : 1, 1);
        crest(g, (count === 5 ? 1.45 : 1) * (0.8 + 0.5 * Math.sin(p * Math.PI)), alpha);
        g.restore();
      }
    }
    g.restore();
  } else if ((id === 'moonfall' || id === 'nightfall') && (type === 'cast' || type === 'strike')) {
    const beam = id === 'nightfall';
    g.save().translateCanvas(beam ? from.x : to.x, beam ? from.y : to.y);
    if (type === 'cast' || !beam) {
      g.translateCanvas(0, type === 'cast' ? -90 * (1 - p) : 0).rotateCanvas(-0.25 - p * 0.45);
      eclipse(
        g,
        type === 'cast' ? 14 + 42 * p : 59 * (1 - p * 0.6),
        type === 'cast' ? intensity : alpha,
      );
    } else {
      g.rotateCanvas(angle);
      for (let i = 0; i < 5; i++) {
        const x = ((i + 0.4) * span) / 5;
        g.save()
          .translateCanvas(x, 0)
          .rotateCanvas((i % 2 ? -1 : 1) * (0.5 + 0.4 * p));
        polygon(g, 0x9b5ed9, alpha, [-38, -62, -9, -31, 29, 58, 0, 23]);
        polygon(g, 0xffdeff, alpha, [-30, -51, 4, -2, 26, 51, -3, 4]);
        g.restore();
      }
    }
    g.restore();
  } else if (type === 'strike' && id === 'storm-lance') {
    g.save().translateCanvas(from.x, from.y).rotateCanvas(angle);
    polygon(g, 0x64e4da, alpha, [
      0,
      -4,
      span * 0.34,
      -16,
      span * 0.32,
      0,
      span * 0.75,
      -11,
      span,
      0,
      span * 0.61,
      15,
      span * 0.64,
      2,
      span * 0.29,
      16,
    ]);
    g.lineStyle(3, ivory, alpha).lineBetween(0, 0, span, 0);
    g.restore();
  } else if (type === 'transform' && event.theme) {
    g.save().translateCanvas(from.x, from.y);
    const bloom = Math.sin(Math.PI * p);
    switch (event.theme) {
      case 'flame':
        g.rotateCanvas(-Math.PI / 2);
        phoenix(g, 2.3 + bloom * 1.9, 13 * Math.sin(p * tau), alpha);
        break;
      case 'shadow':
        g.translateCanvas(0, -58 - p * 35).rotateCanvas(-0.3 + p * 0.6);
        eclipse(g, 24 + bloom * 37, alpha);
        break;
      case 'tide':
        for (const side of [-1, 1]) {
          g.save()
            .scaleCanvas(side, 1)
            .translateCanvas(38 + p * 69, 29 - bloom * 32);
          crest(g, 1 + bloom * 0.8, alpha);
          g.restore();
        }
        break;
      case 'ki':
        for (let i = -3; i <= 3; i++) {
          const x = 19 * i;
          polygon(g, i % 2 ? 0xffc454 : ivory, alpha * 0.88, [
            x - 10,
            42,
            x - 4,
            -21,
            x * 1.5,
            -(132 - Math.abs(i) * 21) * (0.6 + bloom),
            x + 11,
            5,
          ]);
        }
        break;
      case 'rubber':
        for (let i = 0; i < 8; i++) {
          const a = (i * tau) / 8 + p;
          const x = Math.cos(a) * (61 + 47 * p),
            y = Math.sin(a) * (56 + 39 * p);
          g.fillStyle(0xd0f4dc, alpha * 0.9).fillCircle(x, y, 13 + bloom * 10);
          g.fillStyle(ivory, alpha).fillCircle(x - 8, y - 6, 10 + bloom * 5);
        }
        break;
      case 'storm':
        g.rotateCanvas(p * 4);
        drawMissile(g, 'supercell', 68 + 39 * bloom, p, alpha);
        break;
    }
    g.restore();
  } else if (type === 'dash' && event.theme) {
    g.save().translateCanvas(from.x, from.y).rotateCanvas(angle);
    for (let i = 0; i < 4; i++) {
      const x = span * (0.1 + 0.22 * i) * (0.65 + 0.35 * p);
      g.save().translateCanvas(x, 0);
      switch (event.theme) {
        case 'rubber':
          g.lineStyle(4, 0xb2f3c7, alpha).strokeEllipse(0, 0, 19 + 16 * p, 52 - i * 5);
          break;
        case 'ki':
          polygon(g, 0xffdfa3, alpha, [-29, 29, 4, -34, 12, -38, -10, 19]);
          break;
        case 'flame':
          polygon(g, 0xff914f, alpha, [-36, 12, -16, -3, -25, -20, 2, -6, 13, 9, 4, 17]);
          break;
        case 'tide':
          crest(g, 0.48 + i * 0.09, alpha);
          break;
        case 'shadow':
          eclipse(g, 13 + i * 3, alpha);
          break;
        case 'storm':
          g.lineStyle(4, 0xa0fff0, alpha).beginPath().arc(0, 0, 26, -1.24, 1.24).strokePath();
          break;
      }
      g.restore();
    }
    g.restore();
  } else return false;
  return true;
}

function drawMissile(g: Graphics, id: string, size: number, spin: number, alpha: number) {
  g.save().scaleCanvas(size / 20, size / 20);
  switch (id) {
    case 'flare-orb':
      phoenix(g, 1, Math.sin(spin * 9) * 9, alpha);
      break;
    case 'spirit':
      g.fillStyle(0x94dfff, alpha * 0.78).fillCircle(0, 0, 19);
      g.fillStyle(ivory, alpha).fillCircle(-4, -3, 10);
      g.rotateCanvas(spin * 2.5);
      g.lineStyle(1.8, ivory, alpha).strokeEllipse(0, 0, 63, 16);
      g.rotateCanvas(1.2).lineStyle(1.4, 0x7af0ff, alpha).strokeEllipse(0, 0, 55, 19);
      break;
    case 'supercell':
      g.rotateCanvas(spin * 5);
      for (let i = 0; i < 3; i++) {
        g.rotateCanvas(tau / 3);
        polygon(g, 0x82efdf, alpha, [-4, -3, -21, -9, -20, -19, -9, -26, -12, -16, 8, -8]);
      }
      g.fillStyle(ivory, alpha).fillCircle(0, 0, 7);
      break;
    case 'riptide':
      polygon(g, 0x65dbeb, alpha, [-49, 2, -19, -3, -5, -13, 9, -12, 17, -4, 15, 7, 5, 13, -10, 9]);
      g.lineStyle(2.8, 0xe1fffb, alpha).beginPath().arc(4, 0, 10, -1.3, 0.5).strokePath();
      break;
    case 'cinder':
      polygon(g, 0xff6b38, alpha, [-48, -5, -20, -11, -30, -23, 8, -12, 21, -2, 12, 9, -32, 12, -16, 3]);
      polygon(g, ivory, alpha, [-18, -3, 6, -7, 13, -1, 7, 5]);
      break;
    case 'gust-bolt':
      polygon(g, 0x96ffee, alpha, [-29, -22, -1, -16, 21, -2, 3, 13, -31, 20, -10, 2]);
      polygon(g, ivory, alpha, [-12, -13, 15, -1, -11, 12, 0, 0]);
      break;
    case 'rapid':
      polygon(g, 0xffce8c, alpha, [-40, -7, 11, -5, 21, 0, 10, 5, -40, 7, -20, 0]);
      break;
    case 'spark-barrage':
      g.rotateCanvas(spin * 7);
      polygon(g, 0xffac52, alpha, [-17, 0, -3, -5, 1, -20, 6, -4, 18, 0, 5, 6, 0, 16, -5, 4]);
      break;
    case 'thunder-volley':
      polygon(g, ivory, alpha, [-30, 5, -4, -9, -4, -2, 25, -6, -7, 12, -5, 4]);
      break;
    default:
      polygon(g, 0xffcb75, alpha, [-43, 0, -6, -14, 25, 0, -5, 14]);
      polygon(g, ivory, alpha, [-17, 0, -4, -7, 16, 0, -4, 7]);
  }
  g.restore();
}

export function drawMissileBody(g: Graphics, bolt: Projectile, x: number, y: number, time: number) {
  g.save()
    .translateCanvas(x, y)
    .rotateCanvas(bolt.heading ?? 0);
  drawMissile(g, bolt.abilityId ?? '', bolt.size, time + bolt.id, 0.96);
  g.restore();
}
