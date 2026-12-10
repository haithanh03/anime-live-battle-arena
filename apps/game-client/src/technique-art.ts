import type Phaser from 'phaser';
import { characters } from '../../../packages/game-config/src/index';
import type { CombatTheme, Effect, Point, Projectile } from '../../../packages/shared/src/index';
import atlasUrl from '../../../assets/effects/techniques.png';

const atlas = 'painted-attacks';
const frames: CombatTheme[] = ['rubber', 'ki', 'flame', 'tide', 'shadow', 'storm'];
const techniques = new Set(Object.values(characters).map((character) => character.technique));

export function preloadTechniqueArt(scene: Phaser.Scene) {
  scene.load.spritesheet(atlas, atlasUrl, { frameWidth: 512, frameHeight: 512 });
}

// Each frame reuses images in drawing order. Even a burst of rapid attacks leaves no
// trail of live tweens or textures after its socket events and projectiles expire.
export class TechniqueArt {
  private images: Phaser.GameObjects.Image[] = [];
  private used = 0;

  constructor(private scene: Phaser.Scene) {}

  beginFrame() {
    this.used = 0;
  }

  endFrame() {
    for (let i = this.used; i < this.images.length && this.images[i].visible; i++)
      this.images[i].setVisible(false);
  }

  private stamp(
    theme: CombatTheme,
    x: number,
    y: number,
    size: number,
    angle: number,
    alpha: number,
    stretch = 1,
  ) {
    const left = Math.cos(angle) < 0;
    const tilt = left ? Math.atan2(-Math.sin(angle), -Math.cos(angle)) : angle;
    let image = this.images[this.used++];
    if (!image) {
      image = this.scene.add.image(0, 0, atlas).setDepth(11);
      this.images.push(image);
    }
    image
      .setFrame(frames.indexOf(theme))
      .setPosition(x, y)
      .setDisplaySize(size * stretch, size)
      .setRotation(tilt)
      .setFlipX(left)
      .setAlpha(alpha)
      .setVisible(true);
  }

  projectile(bolt: Projectile, at: Point, seconds: number) {
    if (!bolt.theme || !bolt.abilityId) return false;
    const signature = techniques.has(bolt.abilityId);
    const large = bolt.style === 'sphere';
    // Keep short rapid volleys as narrow streaks so the gap between shots stays visible.
    if (!signature && !large && !['blast', 'cinder', 'riptide', 'gust-bolt'].includes(bolt.abilityId))
      return false;
    const wave = Math.sin(seconds * 13 + bolt.id);
    const size = large ? 132 : signature ? 87 : 52;
    const angle = bolt.theme === 'storm' ? wave * 0.13 : (bolt.heading ?? 0);
    this.stamp(bolt.theme, at.x, at.y, size * (1 + wave * 0.028), angle, 1, 1 + 0.07 * wave);
    return true;
  }

  effect(g: Phaser.GameObjects.Graphics, e: Effect, p: number, opacity: number) {
    if (!e.theme || !e.abilityId || opacity <= 0 || e.status === 'burn') return false;
    const signature = techniques.has(e.abilityId);
    const angle = Math.atan2(e.to.y - e.from.y, e.to.x - e.from.x);
    const fade = Math.min(1, (1 - p) * 3.4) * opacity;
    const ink = (at: Point, size: number, rotation = angle, alpha = fade, stretch = 1) =>
      this.stamp(e.theme!, at.x, at.y, size, rotation, alpha, stretch);
    if (e.abilityId === 'raid-assist') {
      const reach = Math.min(1, p * 1.7);
      const at = {
        x: e.from.x + (e.to.x - e.from.x) * reach,
        y: e.from.y + (e.to.y - e.from.y) * reach,
      };
      const start = {
        x: e.from.x + (e.to.x - e.from.x) * reach * 0.68,
        y: e.from.y + (e.to.y - e.from.y) * reach * 0.68,
      };
      g.lineStyle(10, Number.parseInt((e.color ?? '#adf6ff').slice(1), 16), fade * 0.75).lineBetween(
        start.x,
        start.y,
        at.x,
        at.y,
      );
      ink(at, 71, angle, fade, 1.22);
      return true;
    }
    if (e.type === 'cast' && signature) {
      // A growing silhouette forms just outside the body, in the direction of release.
      const offset = 59 + 11 * p;
      ink(
        { x: e.from.x + Math.cos(angle) * offset, y: e.from.y + Math.sin(angle) * offset },
        34 + 57 * p,
        angle,
        opacity * (0.32 + 0.65 * p),
        0.84 + p * 0.16,
      );
      return true;
    }
    if (e.type === 'strike' && e.kind === 'stretch') {
      const reach = Math.sin((Math.min(1, p / 0.47) * Math.PI) / 2) * (p < 0.54 ? 1 : (1 - p) / 0.46);
      const side = e.abilityId === 'gatling' ? ((e.id % 3) - 1) * 24 : 0;
      const at = {
        x: e.from.x + (e.to.x - e.from.x) * reach - Math.sin(angle) * side,
        y: e.from.y + (e.to.y - e.from.y) * reach + Math.cos(angle) * side,
      };
      if (e.theme === 'shadow') {
        ink(at, signature ? 150 : 91, angle + (p - 0.45) * 1.6, fade);
      } else {
        g.lineStyle(signature ? 19 : 12, 0x388d7a, fade).lineBetween(e.from.x, e.from.y, at.x, at.y);
        g.lineStyle(5, 0xc7f5d8, fade).lineBetween(e.from.x, e.from.y, at.x, at.y);
        ink(at, signature ? 120 : 81, angle, fade, 1 + 0.28 * Math.sin(Math.PI * p));
      }
      return true;
    }
    if (e.type === 'impact' && (signature || e.major)) {
      const recoil = 14 + 37 * p;
      const at = { x: e.to.x - Math.cos(angle) * recoil, y: e.to.y - Math.sin(angle) * recoil };
      ink(at, (e.major ? 155 : 112) * (0.78 + 0.34 * Math.sin(Math.PI * p)), angle, fade);
      return true;
    }
    if (e.type === 'strike' && e.kind === 'slam') {
      const down = e.theme === 'rubber' ? Math.PI / 2 : 0;
      ink({ x: e.to.x, y: e.to.y - 40 * (1 - p) }, (e.major ? 173 : 123) * (1 + 0.1 * p), down);
    }
    return false;
  }
}
