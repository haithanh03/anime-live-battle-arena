import { z } from 'zod';
import { mapIds } from './maps';
import { communityDefaults } from './index';

const text = z.string().trim().min(1).max(120);
const count = z.number().int().min(0).max(1_000_000);
export const eventSchema = z
  .object({
    eventId: text,
    eventType: z.enum([
      'gift',
      'gift_streak',
      'comment',
      'like',
      'follow',
      'share',
      'join',
      'connected',
      'disconnected',
    ]),
    userId: text,
    username: text,
    avatarUrl: z
      .url()
      .refine((value) => /^https?:/i.test(value))
      .optional(),
    giftId: text.optional(),
    giftName: text.optional(),
    diamondCount: count.optional(),
    repeatCount: z.number().int().min(1).max(1000).default(1),
    repeatEnd: z.boolean().default(true),
    streakId: text.optional(),
    timestamp: z.number().int().positive(),
    liveSessionId: text,
    comment: z.string().max(300).optional(),
    likeCount: count.optional(),
  })
  .superRefine((event, ctx) => {
    if (
      (event.eventType === 'gift' || event.eventType === 'gift_streak') &&
      !event.giftId &&
      !event.giftName
    )
      ctx.addIssue({ code: 'custom', message: 'A gift must include a catalog ID or name' });
    if ((event.eventType === 'gift_streak' || !event.repeatEnd) && !event.streakId)
      ctx.addIssue({ code: 'custom', message: 'Cumulative streak events require a stable streak ID' });
  });
export type LiveEvent = z.output<typeof eventSchema>;

export const mappingSchema = z.object({
  giftId: text.optional(),
  giftName: text,
  characterId: text,
  abilityId: text,
  damageMultiplier: z.number().min(0).max(5),
  healingAmount: z.number().min(0).max(1000),
  buffDuration: z.number().min(0).max(120),
  cooldown: z.number().min(0).max(120),
  animationPriority: z.number().int().min(1).max(5),
  maximumStack: z.number().int().min(1).max(100),
  soundEffect: text.optional(),
  enabled: z.boolean(),
});
const fighterSchema = z.object({
  characterId: text,
  health: z.number().int().min(1).max(100_000),
  damage: z.number().min(1).max(500),
  attackEvery: z.number().min(0.15).max(30),
  transformationDamage: z.number().min(0).max(2),
  transformationSpeed: z.number().min(0).max(2),
  transformationDuration: z.number().min(0).max(300),
  enabledAbilities: z.array(text).max(50),
  techniqueCatalogVersion: z.literal(1).optional(),
  cooldowns: z.record(text, z.number().min(0).max(120)),
});
export const settingsSchema = z.object({
  battleMode: z.enum(['duel', 'raid']).default('duel'),
  raidAllies: z.array(text).max(5).default([]),
  arenaMap: z.enum(['rotate', ...mapIds]).default('rotate'),
  duration: z.number().int().min(5).max(3600),
  intermission: z.number().int().min(1).max(300),
  maxDamageBonus: z.number().min(0).max(2),
  switchCooldown: z.number().min(0).max(3600),
  energyThreshold: z.number().int().min(10).max(10000),
  fallback: z.enum(['ignore', 'balance']),
  community: z
    .object({
      cheerCommand: z.string().regex(/^![a-z][a-z0-9-]{0,29}$/),
      cheerEnergy: z.number().int().min(0).max(500),
      likeEnergyLimit: z.number().int().min(0).max(500),
      likeCooldownMs: z.number().int().min(200).max(30_000),
      followEnergy: z.number().int().min(0).max(500),
      shareEnergy: z.number().int().min(0).max(500),
    })
    .default(communityDefaults),
  volume: z.number().min(0).max(1),
  vfx: z.number().min(0).max(1),
  reducedFlash: z.boolean(),
  anonymous: z.boolean(),
  avatars: z.boolean(),
  safeBottom: z.number().int().min(0).max(18),
  safeRight: z.number().int().min(0).max(18),
  width: z.number().int().min(180).max(2160),
  height: z.number().int().min(320).max(3840),
  demo: z.boolean(),
  fighters: z.object({ a: fighterSchema, b: fighterSchema }),
  initializedGiftCharacters: z.array(text).max(500).default(['rook', 'volt']),
  mappings: z.array(mappingSchema).max(1000),
});
export type Settings = z.infer<typeof settingsSchema>;
export type GiftMapping = z.infer<typeof mappingSchema>;
