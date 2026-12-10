import { isTitanSkill, raidHeroSize, raidBossSize } from '../../../packages/shared/src/raid';
import { drawTitanEffect } from './titan-effects';
import { visibleBounds } from './sprite-bounds';
import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { characters, defaults } from '../../../packages/game-config/src/index';
import {
  arenaSize,
  teams,
  type Effect,
  type Point,
  type Snapshot,
  type Team,
} from '../../../packages/shared/src/index';
import { latest, listenEffects } from './live';
import { spriteAtlasUrl } from './roster-art';
import { combatAudio } from './combat-audio';
import { TechniqueArt, preloadTechniqueArt } from './technique-art';
import { drawClash, drawMissileBody, drawSignature } from './signature-effects';
import { drawProjectileAccent, drawSkillAccent, drawStatuses } from './skill-effects';

const { width, height } = arenaSize;
const colors = { a: 0x6cffdf, b: 0xffae58 };
const energy = { a: 0x87fff1, b: 0x7cd9ff };
const tintOf = (effect: Effect) =>
  effect.color ? Phaser.Display.Color.HexStringToColor(effect.color).color : energy[effect.team];
type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  remaining: number;
  duration: number;
  color: number;
  size: number;
};
type Flash = { effect: Effect; age: number; duration: number };
type Afterimage = { obj: Phaser.GameObjects.Image; age: number };
type TextEntry = { obj: Phaser.GameObjects.Text; x: number; y: number; age: number };

class ArenaScene extends Phaser.Scene {
  private graphics!: Phaser.GameObjects.Graphics;
  private art!: TechniqueArt;
  private front!: Phaser.GameObjects.Graphics;
  private blastFloor!: Phaser.GameObjects.Graphics;
  private fighters!: Record<
    Team,
    { sprite: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text; x: number; y: number }
  >;
  private particles: Particle[] = [];
  private particlePool: Particle[] = [];
  private flashes: Flash[] = [];
  private floating: TextEntry[] = [];
  private textPool: Phaser.GameObjects.Text[] = [];
  private afterimages: Afterimage[] = [];
  private ghostPool: Phaser.GameObjects.Image[] = [];
  private cinematic!: Phaser.GameObjects.Text;
  private spriteBounds = new Map<string, ReturnType<typeof visibleBounds>>();
  private allies = new Map<string, Phaser.GameObjects.Image>();
  private raidSwings = new Map<string, number>();
  private cinematicAge = 0;
  private lastRound = 0;
  private boltPositions = new Map<number, Point>();
  private unlisten?: () => void;
  constructor(
    private readonly options: () => { settings?: Snapshot['settings']; round: number; muted: boolean },
  ) {
    super('Battle');
  }
  preload() {
    this.load.image('eclipse-titan', spriteAtlasUrl('eclipse-titan.png'));
    preloadTechniqueArt(this);
    const atlases = new Set(Object.values(characters).map(({ sprite }) => sprite.atlas.file));
    for (const atlas of atlases) this.load.image(atlas, spriteAtlasUrl(atlas));
  }
  create() {
    this.game.canvas.setAttribute('aria-label', 'Animated battle arena');
    for (const character of Object.values(characters)) {
      const { atlas, x, y, size } = character.sprite;
      this.textures.get(atlas.file).add(character.id, 0, x, y, size, size);
    }
    for (const character of Object.values(characters))
      this.spriteBounds.set(
        character.id,
        visibleBounds(this.textures.getFrame(character.sprite.atlas.file, character.id)),
      );
    this.spriteBounds.set('eclipse-titan', visibleBounds(this.textures.getFrame('eclipse-titan')));
    this.graphics = this.add.graphics().setDepth(1);
    this.blastFloor = this.add.graphics().setDepth(2);
    this.front = this.add.graphics().setDepth(10);
    this.art = new TechniqueArt(this);
    const fighter = (x: number, y: number, team: Team) => {
      const character = characters[defaults.fighters[team].characterId];
      const sprite = this.add
        .image(x, y, character.sprite.atlas.file, character.id)
        .setDepth(4)
        .setDisplaySize(168, 168);
      const label = this.add
        .text(x, y + 58, '1000', {
          fontFamily: 'Barlow Condensed, sans-serif',
          fontStyle: 'bold',
          fontSize: '32px',
          color: '#f7f9fe',
          stroke: '#080d15',
          strokeThickness: 5,
        })
        .setOrigin(0.5)
        .setDepth(12);
      return { sprite, label, x, y };
    };
    this.fighters = { a: fighter(165, 407, 'a'), b: fighter(510, 232, 'b') };
    this.cinematic = this.add
      .text(width / 2, 71, '', {
        fontFamily: 'Barlow Condensed, sans-serif',
        fontStyle: 'bold italic',
        fontSize: '44px',
        color: '#fafffb',
        stroke: '#0b1320',
        strokeThickness: 6,
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(15)
      .setVisible(false);
    this.unlisten = listenEffects((effect) => this.effect(effect));
    this.events.once('shutdown', () => this.unlisten?.());
  }
  private effect(effect: Effect) {
    const { settings } = this.options();
    const major = effect.major || effect.type === 'transform';
    const reduced = settings?.reducedFlash;
    if (effect.type === 'strike' && effect.heroId) this.raidSwings.set(effect.heroId, 0.34);
    if (effect.type === 'strike' && effect.zones && !reduced && settings?.vfx !== 0) {
      this.cameras.main.shake(
        280,
        (effect.abilityId === 'total-eclipse' ? 0.012 : 0.007) * (settings?.vfx ?? 0.85),
      );
    }
    if (!this.options().muted) combatAudio.play(effect);
    if (((effect.type === 'cast' && effect.major) || effect.type === 'transform') && effect.label) {
      this.cinematicAge = 0;
      this.cinematic.setText(effect.label.toUpperCase()).setVisible(true).setAlpha(1);
    }
    if (effect.type === 'dash') {
      const sprite = this.fighters[effect.team].sprite;
      for (let index = 0; index < 3 && this.afterimages.length < 12; index++) {
        const gap = index * 0.12;
        const ghost = this.ghostPool.pop() ?? this.add.image(0, 0, sprite.texture.key).setDepth(3);
        ghost
          .setTexture(sprite.texture.key, sprite.frame.name)
          .setFlipX(sprite.flipX)
          .setDisplaySize(162, 162)
          .setPosition(
            Phaser.Math.Linear(effect.from.x, effect.to.x, gap),
            Phaser.Math.Linear(effect.from.y, effect.to.y, gap) - 8,
          )
          .setTint(tintOf(effect))
          .setAlpha(0.28)
          .setVisible(true);
        this.afterimages.push({ obj: ghost, age: index * 0.05 });
      }
    }
    this.flashes.push({
      effect,
      age: 0,
      duration:
        effect.type === 'cast'
          ? (effect.duration ?? 0.72)
          : effect.zones
            ? 1.05
            : effect.abilityId === 'raid-assist'
              ? 0.6
              : effect.type === 'clash'
                ? 0.18
                : major
                  ? 0.85
                  : effect.type === 'impact'
                    ? 0.52
                    : 0.38,
    });
    if (this.flashes.length > 100) this.flashes.shift();
    if (['impact', 'heal', 'transform', 'victory', 'dash', 'shield'].includes(effect.type)) {
      const count = Math.round((major ? 17 : 6) * (settings?.vfx ?? 0.8) * (reduced ? 0.4 : 1));
      const pool = this.particlePool;
      const tint = tintOf(effect);
      for (let i = 0; i < count && this.particles.length < 220; i++) {
        const angle = Math.random() * Math.PI * 2,
          speed = 18 + Math.random() * (major ? 235 : 140);
        const duration = 0.22 + Math.random() * 0.45;
        const particle = {
          x: effect.to.x,
          y: effect.to.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          remaining: duration,
          duration,
          color: i % 4 === 0 ? 0xf4fffb : tint,
          size: 1.5 + Math.random() * (major ? 6 : 4),
        };
        this.particles.push(Object.assign(pool.pop() ?? particle, particle));
      }
    }
    if (effect.type === 'impact' || effect.type === 'heal') {
      if (effect.type === 'heal' && !effect.damage) return;
      const positive = effect.type === 'heal';
      const text =
        this.textPool.pop() ??
        this.add
          .text(0, 0, '', {
            fontFamily: 'Barlow Condensed, sans-serif',
            fontStyle: 'bold',
            fontSize: '42px',
            color: '#ffffff',
            stroke: '#0b1421',
            strokeThickness: 6,
          })
          .setOrigin(0.5)
          .setDepth(14);
      text
        .setText(
          effect.label ??
            `${positive ? '+' : '−'}${effect.damage}${effect.status === 'detonate' ? ' ✦' : ''}`,
        )
        .setColor(
          positive
            ? '#84ffe1'
            : effect.status === 'burn'
              ? '#ff9a68'
              : effect.status === 'detonate'
                ? '#e7c5ff'
                : effect.critical
                  ? '#ffd491'
                  : '#f8f9fa',
        )
        .setVisible(true)
        .setAlpha(1);
      this.floating.push({ obj: text, x: effect.to.x + 12, y: effect.to.y - 50, age: 0 });
    }
    if (effect.type === 'impact' && major && !reduced)
      this.cameras.main.shake(180, 0.0028 * (settings?.vfx ?? 0.85));
  }
  private line(
    g: Phaser.GameObjects.Graphics,
    from: Point,
    to: Point,
    width: number,
    color: number,
    alpha: number,
  ) {
    g.lineStyle(width, color, alpha).lineBetween(from.x, from.y, to.x, to.y);
  }
  private ring(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    r: number,
    color: number,
    alpha: number,
    width = 2,
  ) {
    g.lineStyle(width, color, alpha).strokeCircle(x, y, r);
  }
  private renderFlash({ effect: e, age, duration }: Flash) {
    const g = this.front,
      ratio = age / duration,
      alpha = 1 - ratio,
      tint = tintOf(e);
    const strength = this.options().settings?.vfx ?? 0.85;
    const reduced = Boolean(this.options().settings?.reducedFlash);
    const intensity = strength * (reduced ? 0.55 : 1);
    if (e.zones && e.abilityId && isTitanSkill(e.abilityId)) {
      if (e.type === 'strike')
        drawTitanEffect(this.blastFloor, e.abilityId, e.zones, false, ratio, intensity);
      return;
    }
    if (e.type === 'clash') {
      drawClash(g, e, ratio, alpha * intensity * 0.48);
      return;
    }
    if (e.type === 'cast' && e.kind !== 'slam') {
      const fighter = this.fighters[e.team];
      e = { ...e, from: { x: fighter.x, y: fighter.y } };
    }
    if (this.art.effect(g, e, ratio, intensity)) return;
    if (drawSignature(g, e, ratio, intensity)) return;
    const major = Boolean(e.major);
    if (
      e.type === 'cast' &&
      (major || e.kind === 'beam' || e.kind === 'slam' || e.kind === 'transform')
    ) {
      const target = e.kind === 'slam' ? e.to : e.from;
      const radius = e.kind === 'slam' ? (major ? 155 : 100) : 78;
      for (let ring = 0; ring < 3; ring++)
        this.ring(
          this.graphics,
          target.x,
          target.y,
          radius + ((ratio + ring / 3) % 1) * 25,
          tint,
          0.28 * strength * (1 - ratio),
          ring === 0 ? 3 : 1,
        );
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4 + age * 2.2;
        this.graphics
          .fillStyle(tint, alpha * 0.65 * strength)
          .fillCircle(target.x + Math.cos(angle) * radius, target.y + Math.sin(angle) * radius, 2.6);
      }
    }
    if (e.type === 'cast' && e.kind === 'slam' && e.visual !== 'burst' && ratio > 0.35) {
      const descent = (ratio - 0.35) / 0.65;
      const y = e.to.y - (1 - descent ** 1.8) * (major ? 275 : 176);
      const size = major ? 64 : 45;
      this.line(
        g,
        { x: e.to.x, y: y - 125 },
        { x: e.to.x, y },
        size,
        0x64bfb2,
        descent * 0.36 * strength,
      );
      g.fillStyle(0x9be1cc, descent * 0.91 * strength).fillRoundedRect(
        e.to.x - size,
        y - size * 0.65,
        size * 2,
        size * 1.4,
        18,
      );
      g.lineStyle(4, 0xdaffd9, descent * 0.83 * strength).strokeRoundedRect(
        e.to.x - size,
        y - size * 0.65,
        size * 2,
        size * 1.4,
        18,
      );
    }
    if (e.type === 'strike' && ['stretch', 'slam', 'beam'].includes(e.kind ?? '')) {
      if (e.kind === 'stretch') {
        const span = Math.sin(ratio * Math.PI) ** 0.7;
        const end = {
          x: Phaser.Math.Linear(e.from.x, e.to.x, span),
          y: Phaser.Math.Linear(e.from.y, e.to.y, span),
        };
        if (e.visual === 'slash') {
          const angle = Math.atan2(e.to.y - e.from.y, e.to.x - e.from.x);
          const radius = Math.max(24, Phaser.Math.Distance.BetweenPoints(e.from, end));
          const sweep = angle - 0.8 + ratio * 0.6;
          g.lineStyle(18, tint, alpha * strength)
            .beginPath()
            .arc(e.from.x, e.from.y, radius, sweep, sweep + 1.25)
            .strokePath();
          g.lineStyle(4, 0xf9eaff, alpha * strength)
            .beginPath()
            .arc(e.from.x, e.from.y, radius + 4, sweep, sweep + 1.12)
            .strokePath();
        } else {
          this.line(g, e.from, end, 26, 0x17262c, 0.95);
          this.line(g, e.from, end, 17, 0x8edcc8, 0.95);
          this.line(g, e.from, end, 7, 0xe3f9dd, 0.8);
          g.fillStyle(0x6fcdb6).fillCircle(end.x, end.y, 20);
          g.fillStyle(0xe7f8ce).fillCircle(end.x - 2, end.y - 3, 14);
          this.ring(g, end.x, end.y, 19, 0x10282a, 0.8, 3);
        }
      }
      if (e.kind === 'beam') {
        this.line(g, e.from, e.to, 72, tint, alpha * 0.32 * strength);
        this.line(g, e.from, e.to, 44, tint, alpha * 0.76 * strength);
        this.line(g, e.from, e.to, 18, 0xf0ffff, alpha * strength);
      }
      if (e.kind === 'slam' && e.visual === 'burst') {
        const reach = (major ? 130 : 82) * (0.35 + 0.65 * ratio);
        const flare = { x: e.to.x, y: e.to.y - (major ? 175 : 114) * alpha };
        this.line(g, e.to, flare, 37 + 18 * alpha, tint, alpha * 0.65 * strength);
        this.line(g, e.to, flare, 14 + 8 * alpha, 0xfff7ed, alpha * strength);
        this.ring(g, e.to.x, e.to.y, reach, tint, alpha * 0.92 * strength, 9);
        this.ring(g, e.to.x, e.to.y, reach * 0.79, 0xfff9ed, alpha * strength, 3);
      } else if (e.kind === 'slam') {
        const y = e.to.y;
        const size = major ? 66 : 46;
        this.line(
          g,
          { x: e.to.x, y: y - 155 },
          { x: e.to.x, y },
          size,
          0x64bfb2,
          alpha * 0.37 * strength,
        );
        g.fillStyle(0x84dec6, alpha * 0.93).fillRoundedRect(
          e.to.x - size,
          y - size * 0.65,
          size * 2,
          size * 1.4,
          18,
        );
        g.lineStyle(5, 0xdaffd9, alpha).strokeRoundedRect(
          e.to.x - size,
          y - size * 0.65,
          size * 2,
          size * 1.4,
          18,
        );
        for (let i = -1; i <= 1; i++)
          this.line(
            g,
            { x: e.to.x + i * size * 0.45, y: y - size * 0.57 },
            { x: e.to.x + i * size * 0.45, y: y - size * 0.12 },
            4,
            0x1a6a63,
            alpha,
          );
      }
    }
    if (['impact', 'transform', 'victory', 'heal', 'shield'].includes(e.type)) {
      this.ring(
        g,
        e.to.x,
        e.to.y,
        (major ? 42 : 14) + ratio * (major ? 150 : 60),
        e.type === 'heal' ? 0x8dfcd0 : tint,
        alpha * 0.7 * strength,
        major ? 5 : 3,
      );
      this.ring(
        g,
        e.to.x,
        e.to.y,
        (major ? 18 : 8) + ratio * (major ? 110 : 40),
        0xecffff,
        alpha * 0.4 * strength,
        2,
      );
      if (e.type === 'impact')
        g.fillStyle(tint, alpha * 0.26 * strength).fillCircle(
          e.to.x,
          e.to.y,
          Math.max(0, major ? 64 - 40 * ratio : 30 - 12 * ratio),
        );
    }
    if (e.type === 'dash') {
      this.line(g, e.from, e.to, 20, tint, alpha * 0.4 * strength);
      this.line(
        g,
        { x: e.from.x - 10, y: e.from.y + 20 },
        { x: e.to.x - 20, y: e.to.y + 20 },
        4,
        tint,
        alpha * 0.7 * strength,
      );
    }
    drawSkillAccent(g, e, ratio, strength, Boolean(this.options().settings?.reducedFlash));
  }
  update(time: number, delta: number) {
    if (!latest || !this.fighters) return;
    const options = this.options();
    const settings = options.settings;
    const dt = Math.min(delta / 1000, 0.05);
    const reset = this.lastRound !== options.round;
    this.lastRound = options.round;
    if (reset) this.raidSwings.clear();
    for (const [id, left] of this.raidSwings) {
      if (left <= dt) this.raidSwings.delete(id);
      else this.raidSwings.set(id, left - dt);
    }
    const leaderDown = Boolean(latest.raid && latest.fighters.a.health <= 0);
    this.graphics.clear();
    this.front.clear();
    this.blastFloor.clear();
    this.art.beginFrame();
    const warning = latest.raid?.warning;
    if (warning) {
      const strength = (settings?.vfx ?? 0.85) * (settings?.reducedFlash ? 0.64 : 1);
      drawTitanEffect(this.blastFloor, warning.ability, warning.zones, true, warning.progress, strength);
    }
    this.cinematicAge += dt;
    if (this.cinematicAge >= 1.4) this.cinematic.setVisible(false);
    else if (this.cinematic.visible)
      this.cinematic
        .setAlpha(Math.min(1, 2.25 - this.cinematicAge * 1.6))
        .setY(62 + Math.min(1, this.cinematicAge / 0.2) * 12);
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const echo = this.afterimages[i];
      echo.age += dt;
      if (echo.age > 0.43 || leaderDown) {
        echo.obj.setVisible(false);
        this.ghostPool.push(echo.obj);
        this.afterimages.splice(i, 1);
      } else echo.obj.setAlpha(0.29 * (1 - echo.age / 0.43) * (settings?.vfx ?? 0.85));
    }
    for (const [index, team] of teams.entries()) {
      const fighter = latest.fighters[team],
        visual = this.fighters[team];
      const visible = team !== 'a' || !leaderDown;
      visual.sprite.setVisible(visible);
      visual.label.setVisible(visible);
      if (!visible) continue;
      const config = characters[fighter.characterId];
      const hit = fighter.state === 'HIT';
      const t = time / 1000;
      const tween = reset ? 1 : 1 - Math.exp(-30 * dt);
      const previousX = visual.x,
        previousY = visual.y;
      visual.x = Phaser.Math.Linear(visual.x, fighter.x, tween);
      visual.y = Phaser.Math.Linear(visual.y, fighter.y, tween);
      const { x, y } = visual;
      const pulse = Math.sin(t * 3.1 + index * 2);
      const g = this.graphics;
      const tint = colors[team];
      const dx = previousX - x,
        dy = previousY - y;
      const step = Math.hypot(dx, dy);
      if (!reset && !settings?.reducedFlash && step > 460 * dt && dt > 0) {
        const length = Math.min(94, (step / dt) * 0.09);
        g.save().translateCanvas(x, y).rotateCanvas(Math.atan2(dy, dx));
        for (const offset of [-24, 0, 24]) {
          g.fillStyle(tint, (settings?.vfx ?? 0.85) * 0.36).fillTriangle(
            30,
            offset - 4,
            30,
            offset + 4,
            40 + length - Math.abs(offset),
            offset,
          );
        }
        g.restore();
      }
      for (let i = 4; i >= 1; i--)
        g.fillStyle(tint, (fighter.empowered ? 0.051 : 0.026) * (5 - i)).fillCircle(x, y, 66 + i * 11);
      g.fillStyle(0x000610, 0.46).fillEllipse(x, y + 54, 128, 45);
      g.lineStyle(1.2, tint, 0.17).strokeEllipse(x, y + 53, 134, 47);
      g.lineStyle(2, tint, 0.52).strokeEllipse(x, y + 53, 120, 37);
      g.lineStyle(5, tint, 0.85)
        .beginPath()
        .arc(x, y + 53, 57, 0.28 + index, 1.24 + index)
        .strokePath();
      for (let ring = 0; fighter.empowered && ring < 7; ring++) {
        const angle = (ring * 6.283) / 7 + t * 1.6;
        const aura = Phaser.Display.Color.HexStringToColor(config.transformation.aura).color;
        g.fillStyle(aura, 0.18 + 0.1 * Math.sin(t + ring)).fillCircle(
          x + Math.cos(angle) * (74 + pulse * 4),
          y + Math.sin(angle) * (72 + pulse * 4),
          config.transformation.clouds ? 23 : 12 + ring * 2,
        );
      }
      if (fighter.shield) this.ring(g, x, y, 83 + pulse * 3, 0x86e4ff, 0.72, 3);
      const bob = Math.sin(t * 4.2 * config.animation.idle + index) * 3.5;
      const charging = fighter.state === 'CASTING' || fighter.state === 'TRANSFORMING';
      const dashing = fighter.state === 'DASHING';
      const volley = Math.sin((Math.PI * (this.raidSwings.get(config.id) ?? 0)) / 0.34);
      const lean =
        (dashing ? 8 : charging ? -6 : hit ? -5 : team === 'a' ? 16 * volley : 0) * fighter.facing;
      const boss = team === 'b' && Boolean(latest.raid);
      if (boss && latest.raid?.enraged) {
        this.ring(this.graphics, x, y, 111 + pulse * 3, 0xd49aff, 0.55, 4);
      }
      const visualSize = latest.raid ? (boss ? raidBossSize : raidHeroSize) : hit ? 161 : 168;
      const bounds = latest.raid ? this.spriteBounds.get(boss ? 'eclipse-titan' : config.id) : undefined;
      if (boss) {
        if (visual.sprite.texture.key !== 'eclipse-titan') visual.sprite.setTexture('eclipse-titan');
      } else if (visual.sprite.frame.name !== config.id)
        visual.sprite.setTexture(config.sprite.atlas.file, config.id);
      visual.sprite
        .setPosition(x + lean, y + bob - 8 + (charging ? 6 : 0))
        .setOrigin(bounds?.originX ?? 0.5, bounds?.originY ?? 0.5)
        .setDisplaySize(
          visualSize * (bounds?.width ?? 1) * (dashing ? 1.12 : hit ? 0.91 : 1),
          visualSize * (bounds?.height ?? 1) * (charging ? 0.91 : dashing ? 0.94 : 1),
        )
        .setFlipX(fighter.facing !== (boss ? -1 : config.sprite.facing))
        .setRotation(
          hit
            ? -config.animation.hit * fighter.facing
            : charging
              ? -0.11 * fighter.facing
              : pulse * 0.045,
        )
        .setAlpha(fighter.state === 'DEAD' ? 0.5 : 1);
      if (fighter.statuses?.length)
        drawStatuses(this.front, fighter.statuses, { x, y }, t, settings?.vfx ?? 0.85);
      const label = String(Math.ceil(fighter.health));
      visual.label.setText(label).setPosition(x, y + 54);
      const badge = Math.max(54, visual.label.width + 25);
      this.front.fillStyle(0x080e18, 0.96).fillRoundedRect(x - badge / 2, y + 36, badge, 37, 12);
      this.front.lineStyle(2, tint, 0.89).strokeRoundedRect(x - badge / 2, y + 36, badge, 37, 12);
    }
    const party = latest.raid?.allies ?? [];
    const alive = new Set(party.map((ally) => ally.characterId));
    for (const [id, sprite] of this.allies) {
      if (alive.has(id)) continue;
      sprite.destroy();
      this.allies.delete(id);
      this.raidSwings.delete(id);
    }
    for (const ally of party) {
      const hero = characters[ally.characterId];
      const bounds = this.spriteBounds.get(hero.id)!;
      let sprite = this.allies.get(hero.id);
      if (!sprite) {
        sprite = this.add
          .image(ally.x, ally.y, hero.sprite.atlas.file, hero.id)
          .setDepth(5)
          .setOrigin(bounds.originX, bounds.originY)
          .setDisplaySize(raidHeroSize * bounds.width, raidHeroSize * bounds.height);
        this.allies.set(hero.id, sprite);
      }
      const boss = latest.fighters.b;
      const facing = boss.x >= ally.x ? 1 : -1;
      const volley = Math.sin((Math.PI * (this.raidSwings.get(hero.id) ?? 0)) / 0.34);
      const angle = Math.atan2(boss.y - ally.y, boss.x - ally.x);
      const snap = reset ? 1 : 1 - Math.exp(-27 * dt);
      sprite
        .setPosition(
          Phaser.Math.Linear(sprite.x, ally.x + Math.cos(angle) * 19 * volley, snap),
          Phaser.Math.Linear(sprite.y, ally.y + Math.sin(angle) * 19 * volley, snap),
        )
        .setFlipX(facing !== hero.sprite.facing)
        .setRotation(volley * facing * 0.12);
      const y = Math.min(sprite.y + 55, height - 9);
      const tint = Phaser.Display.Color.HexStringToColor(hero.color).color;
      this.graphics.fillStyle(0x080e18, 0.75).fillEllipse(sprite.x, y - 3, 96, 30);
      this.front.fillStyle(0x080e18, 0.97).fillRoundedRect(sprite.x - 38, y - 2, 76, 12, 4);
      this.front
        .fillStyle(tint, 1)
        .fillRect(sprite.x - 35, y + 1, (70 * ally.health) / ally.maxHealth, 6);
    }
    const visualBolts = new Map<number, Point>();
    for (const projectile of latest.projectiles) {
      const previous = this.boltPositions.get(projectile.id) ?? projectile;
      const x = Phaser.Math.Linear(previous.x, projectile.x, 1 - Math.exp(-28 * dt));
      const y = Phaser.Math.Linear(previous.y, projectile.y, 1 - Math.exp(-28 * dt));
      visualBolts.set(projectile.id, { x, y });
      const g = this.front;
      const strength = (settings?.vfx ?? 0.85) * (settings?.reducedFlash ? 0.55 : 1);
      drawProjectileAccent(g, projectile, { x, y }, time / 1000, strength);
      if (!this.art.projectile(projectile, { x, y }, time / 1000))
        drawMissileBody(g, projectile, x, y, time / 1000);
    }
    this.boltPositions = visualBolts;
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const flash = this.flashes[i];
      flash.age +=
        dt *
        (flash.effect.major && flash.effect.type !== 'cast' && settings && !settings.reducedFlash
          ? 0.8
          : 1);
      const actor = flash.effect.heroId;
      const actorDown =
        actor && !alive.has(actor) && (actor !== latest.fighters.a.characterId || leaderDown);
      if (flash.age >= flash.duration || (actorDown && flash.effect.type === 'strike'))
        this.flashes.splice(i, 1);
      else this.renderFlash(flash);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.remaining -= dt;
      if (p.remaining <= 0) {
        this.particlePool.push(p);
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const alpha = p.remaining / p.duration;
      if (p.size > 5) {
        const bend = { x: p.x - p.vx * 0.035, y: p.y - p.vy * 0.035 + 4 };
        this.line(this.front, p, bend, 2, p.color, alpha);
        this.line(
          this.front,
          bend,
          { x: bend.x - p.vx * 0.024, y: bend.y - p.vy * 0.024 - 7 },
          1.5,
          p.color,
          alpha,
        );
      } else this.front.fillStyle(p.color, alpha).fillCircle(p.x, p.y, p.size);
    }
    this.art.endFrame();
    for (let i = this.floating.length - 1; i >= 0; i--) {
      const { obj, x, y } = this.floating[i];
      const age = (this.floating[i].age += dt);
      if (age > 0.95) {
        obj.setVisible(false);
        this.textPool.push(obj);
        this.floating.splice(i, 1);
      } else obj.setPosition(x, y - age * 65).setAlpha(Math.min(1, 1.8 - age * 1.65));
    }
  }
}
export function Arena({
  settings,
  round,
  muted,
}: {
  settings?: Snapshot['settings'];
  round: number;
  muted: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const options = useRef({ settings, round, muted });
  options.current = { settings, round, muted };
  useEffect(() => {
    if (!host.current) return;
    const game = new Phaser.Game({
      type: Phaser.CANVAS,
      parent: host.current,
      width,
      height,
      transparent: true,
      banner: false,
      audio: { noAudio: true },
      input: { mouse: false, touch: false, keyboard: false },
      fps: { target: 60 },
      scene: new ArenaScene(() => options.current),
    });
    return () => game.destroy(true);
  }, []);
  return <div className="arena-canvas" ref={host} />;
}
