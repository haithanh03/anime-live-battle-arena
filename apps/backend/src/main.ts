import 'reflect-metadata';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import type { Request } from 'express';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Logger,
  Module,
  Post,
  Req,
  UnauthorizedException,
  BadRequestException,
  HttpException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Server } from 'socket.io';
import { z } from 'zod';
import { STEP } from '../../../packages/game-engine/src/index';
import type { LiveEvent, Snapshot } from '../../../packages/shared/src/index';
import { eventSchema } from '../../../packages/shared/src/validation';
import { ArenaSession } from './session';
import { Persistence } from './persistence';
import { MockLiveProvider, TikTokLiveProvider } from './providers';

import {
  AbilityModule,
  AbilityService,
  CharacterModule,
  CharacterService,
  CombatModule,
  CombatService,
  GiftMappingModule,
  GiftMappingService,
  LeaderboardModule,
  LeaderboardService,
  TeamModule,
  TeamService,
} from './domain';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);
const token = process.env.ADMIN_TOKEN;
const production = process.argv.includes('--production');
const isLoopback = (ip: string) => ['127.0.0.1', '::1', '::ffff:127.0.0.1', 'localhost'].includes(ip);
if ((production || !isLoopback(host)) && (!token || token.length < 24))
  throw new Error(
    'A strong ADMIN_TOKEN (24+ characters) is required in production or on a public bind address',
  );

class AuthService {
  private attempts = new Map<string, { count: number; until: number }>();
  verify(req: Request) {
    const client = req.socket.remoteAddress ?? '';
    const origin = req.get('origin');
    const configuredOrigin = process.env.PUBLIC_ORIGIN;
    if (origin) {
      const sameOrigin = configuredOrigin
        ? origin === configuredOrigin
        : (() => {
            try {
              return new URL(origin).host === req.get('host');
            } catch {
              return false;
            }
          })();
      if (!sameOrigin) throw new ForbiddenException('Same-origin requests are required');
    }
    if (!token && isLoopback(host) && isLoopback(client) && isLoopback(req.hostname)) return;
    const candidate = Buffer.from(req.get('authorization')?.slice(7) ?? '');
    const expected = Buffer.from(token ?? '');
    if (
      token &&
      req.get('authorization')?.startsWith('Bearer ') &&
      candidate.length === expected.length &&
      timingSafeEqual(candidate, expected)
    )
      return;
    const now = Date.now();
    if (this.attempts.size > 4096)
      for (const [ip, attempt] of this.attempts) if (attempt.until < now) this.attempts.delete(ip);
    if (this.attempts.size > 8192) this.attempts.delete(this.attempts.keys().next().value!);
    const record = this.attempts.get(client);
    const entry = record && record.until > now ? record : { count: 0, until: now + 60_000 };
    entry.count++;
    this.attempts.set(client, entry);
    if (entry.count > 12) throw new HttpException('Retry in one minute', 429);
    throw new UnauthorizedException('An admin token is required');
  }
}
const publicSnapshot = (snapshot: Snapshot): Snapshot => ({ ...snapshot, queue: [] });

class ArenaService {
  private logger = new Logger('Arena', { timestamp: true });
  private timers: NodeJS.Timeout[] = [];
  private lastSave?: Promise<void>;
  private previous = performance.now();
  private accumulator = 0;
  private matches = 0;
  private runId = randomUUID();
  constructor(
    readonly session: ArenaSession,
    readonly persistence: Persistence,
    readonly mock: MockLiveProvider,
    readonly tiktok: TikTokLiveProvider,
  ) {}
  async init(io: Server) {
    const prior = await this.persistence.read();
    if (prior) this.session.restore(prior);
    if (this.session.battle.phase === 'WAITING') this.session.battle.start();
    const demo = process.env.STREAM_DEMO;
    if (demo === 'true' || demo === 'false')
      this.session.configure({ ...this.session.settings, demo: demo === 'true' });
    this.session.battle.onEffect = (effect) => io.emit('game:effect', effect);
    io.on('connection', (socket) =>
      socket.emit('game:snapshot', publicSnapshot(this.session.snapshot())),
    );
    this.timers.push(
      setInterval(() => {
        const now = performance.now();
        this.accumulator += Math.min(200, now - this.previous);
        this.previous = now;
        while (this.accumulator >= STEP) {
          this.session.battle.tick();
          this.accumulator -= STEP;
          if (this.session.consumeRoundChange()) {
            const snapshot = this.session.snapshot();
            io.emit('game:snapshot', publicSnapshot(snapshot));
            if (snapshot.phase === 'ROUND_END') {
              this.matches++;
              void this.persistence
                .archive(`${this.runId}-${this.matches}-${snapshot.round}`, snapshot)
                .catch((error) => this.logger.error(error));
            }
          }
        }
      }, 8),
    );
    this.timers.push(
      setInterval(() => {
        if (io.engine.clientsCount) io.volatile.emit('game:frame', this.session.frame());
      }, 50),
    );
    this.timers.push(
      setInterval(() => {
        if (io.engine.clientsCount) io.emit('game:snapshot', publicSnapshot(this.session.snapshot()));
      }, 600),
    );
    this.timers.push(
      setInterval(() => {
        try {
          this.session.demo();
        } catch (error) {
          this.logger.error(error);
        }
      }, 4400),
    );
    this.timers.push(
      setInterval(() => {
        if (this.lastSave) return;
        this.lastSave = this.flush()
          .catch((error) => this.logger.error(error))
          .finally(() => {
            this.lastSave = undefined;
          });
      }, 4000),
    );
    if (prior?.connection.username && prior.connection.status !== 'offline' && this.tiktok.configured)
      this.tiktok.connect(prior.connection.username);
  }
  flush() {
    return this.persistence.save(this.session.checkpoint());
  }
  async health() {
    return {
      ok: true,
      round: this.session.battle.round,
      phase: this.session.battle.phase,
      pendingAbilities: this.session.battle.queue.length,
      archivedThisRun: this.matches,
      ...(await this.persistence.health()),
    };
  }
  async close() {
    for (const timer of this.timers) clearInterval(timer);
    this.tiktok.stop();
    await this.flush();
    await this.persistence.close();
  }
}

const simulationSchema = z.object({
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
  eventId: z.string().max(120).optional(),
  userId: z.string().min(1).max(120),
  username: z.string().max(120).optional(),
  giftId: z.string().max(120).optional(),
  giftName: z.string().max(120).optional(),
  repeatCount: z.number().int().min(1).max(1000).optional(),
  repeatEnd: z.boolean().optional(),
  streakId: z.string().max(120).optional(),
  comment: z.string().max(300).optional(),
  likeCount: z.number().int().min(0).max(500).optional(),
  diamondCount: z.number().int().min(0).max(1000000).optional(),
});
const commandSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.enum(['start', 'pause', 'resume', 'restart', 'reset-leaderboard', 'disconnect']),
  }),
  z.object({
    action: z.literal('connect'),
    username: z
      .string()
      .trim()
      .regex(/^@?[a-zA-Z0-9_.]{2,30}$/),
  }),
  z.object({ action: z.literal('ability'), team: z.enum(['a', 'b']), ability: z.string().max(120) }),
  z.object({ action: z.enum(['save-preset', 'load-preset']), name: z.string().trim().min(1).max(70) }),
]);
async function expected<T>(task: () => T | Promise<T>) {
  try {
    return await task();
  } catch (error) {
    throw new BadRequestException(
      error instanceof z.ZodError
        ? error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; ')
        : error instanceof Error
          ? error.message
          : 'Invalid input',
    );
  }
}
@Controller('api')
class AdminController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ArenaService) private readonly arena: ArenaService,
    @Inject(CharacterService) private readonly roster: CharacterService,
    @Inject(AbilityService) private readonly abilities: AbilityService,
  ) {}
  @Get('health') health() {
    return this.arena.health();
  }
  @Get('admin') view(@Req() req: Request) {
    this.auth.verify(req);
    const { session, tiktok } = this.arena;
    return {
      settings: session.settings,
      snapshot: session.snapshot(),
      logs: session.logs,
      presets: [...session.presets.keys()],
      characters: this.roster.catalog,
      relayConfigured: tiktok.configured,
    };
  }
  @Post('admin/config')
  config(@Req() req: Request, @Body() body: unknown) {
    this.auth.verify(req);
    return expected(async () => {
      this.arena.session.configure(body);
      await this.arena.flush();
      return { success: true };
    });
  }
  @Post('admin/simulate')
  simulate(@Req() req: Request, @Body() body: unknown) {
    this.auth.verify(req);
    return expected(async () => {
      const events = z
        .array(simulationSchema)
        .min(1)
        .max(250)
        .parse(Array.isArray(body) ? body : [body]);
      // Validate the entire batch before applying it.
      const items = events.map((event) =>
        eventSchema.parse({
          giftId: 'rose',
          repeatCount: 1,
          repeatEnd: true,
          ...event,
          username: event.username ?? event.userId,
          eventId: event.eventId ?? randomUUID(),
          liveSessionId: 'local-demo',
          timestamp: Date.now(),
        }),
      );
      const result = items.map((event) => this.arena.mock.emit(event as Partial<LiveEvent>));
      await this.arena.flush();
      return { result };
    });
  }
  @Post('admin/command')
  command(@Req() req: Request, @Body() body: unknown) {
    this.auth.verify(req);
    return expected(async () => {
      const command = commandSchema.parse(body);
      const { session, tiktok } = this.arena;
      switch (command.action) {
        case 'start':
          session.battle.start();
          break;
        case 'pause':
          session.battle.paused = true;
          break;
        case 'resume':
          session.battle.start();
          break;
        case 'restart':
          session.battle.restart();
          break;
        case 'connect':
          tiktok.connect(command.username.replace(/^@/, ''));
          break;
        case 'disconnect':
          tiktok.disconnect();
          break;
        case 'reset-leaderboard':
          session.resetLeaderboard();
          break;
        case 'ability':
          if (!this.abilities.trigger(session.battle, command.team, command.ability))
            throw new Error('Ability is disabled or unavailable');
          break;
        case 'save-preset':
          session.presets.set(command.name, structuredClone(session.settings));
          break;
        case 'load-preset': {
          const saved = session.presets.get(command.name);
          if (!saved) throw new Error('Preset does not exist');
          session.configure(saved);
          break;
        }
      }
      await this.arena.flush();
      return { success: true };
    });
  }
}
@Module({ providers: [AuthService], exports: [AuthService] })
class AuthModule {}
@Module({ providers: [Persistence], exports: [Persistence] })
class PersistenceModule {}
@Module({
  imports: [CombatModule, CharacterModule, TeamModule, GiftMappingModule, LeaderboardModule],
  providers: [
    {
      provide: ArenaSession,
      useFactory: (
        combat: CombatService,
        roster: CharacterService,
        team: TeamService,
        gifts: GiftMappingService,
        leaderboard: LeaderboardService,
      ) => new ArenaSession(undefined, combat, roster, team, gifts, leaderboard),
      inject: [CombatService, CharacterService, TeamService, GiftMappingService, LeaderboardService],
    },
  ],
  exports: [ArenaSession],
})
class GameSessionModule {}
@Module({
  imports: [GameSessionModule],
  providers: [
    {
      provide: MockLiveProvider,
      useFactory: (session: ArenaSession) => new MockLiveProvider(session),
      inject: [ArenaSession],
    },
  ],
  exports: [MockLiveProvider],
})
class EventIngestionModule {}
@Module({
  imports: [GameSessionModule, PersistenceModule],
  providers: [
    {
      provide: TikTokLiveProvider,
      useFactory: (session: ArenaSession, persistence: Persistence) =>
        new TikTokLiveProvider(session, () => persistence.save(session.checkpoint())),
      inject: [ArenaSession, Persistence],
    },
  ],
  exports: [TikTokLiveProvider],
})
class TikTokLiveModule {}
@Module({
  imports: [GameSessionModule, PersistenceModule, EventIngestionModule, TikTokLiveModule],
  providers: [
    {
      provide: ArenaService,
      useFactory: (
        session: ArenaSession,
        persistence: Persistence,
        mock: MockLiveProvider,
        tiktok: TikTokLiveProvider,
      ) => new ArenaService(session, persistence, mock, tiktok),
      inject: [ArenaSession, Persistence, MockLiveProvider, TikTokLiveProvider],
    },
  ],
  exports: [ArenaService],
})
class RealtimeModule {}
@Module({
  imports: [AuthModule, RealtimeModule, CharacterModule, AbilityModule],
  controllers: [AdminController],
})
class AdminModule {}

const app = await NestFactory.create<NestExpressApplication>(AdminModule);
const express = app.getHttpAdapter().getInstance();
app.useBodyParser('json', { limit: '512kb' });
express.disable('x-powered-by');
app.use((req: Request, res: { setHeader: (name: string, value: string) => void }, next: () => void) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
const vite = production
  ? undefined
  : await (
      await import('vite')
    ).createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'spa' });
if (vite)
  express.use((req: Request, res: import('express').Response, next: () => void) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) next();
    else vite.middlewares(req, res, next);
  });
else {
  app.useStaticAssets(resolve('dist'), { index: false, maxAge: '1h' });
  for (const path of ['/', '/game', '/admin'])
    express.get(path, (_req: Request, res: { sendFile: (path: string) => void }) =>
      res.sendFile(resolve('dist/index.html')),
    );
}
await app.init();
const io = new Server(app.getHttpServer(), { maxHttpBufferSize: 1024 });
const arena = app.get(ArenaService);
await arena.init(io);
await app.listen(port, host);
new Logger('Startup').log(`Local http://${host}:${port}/game · admin /admin`);
let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    try {
      await arena.close();
      await io.close();
      await vite?.close();
      await app.close();
    } finally {
      process.exit(0);
    }
  });
