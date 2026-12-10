import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import type { Snapshot } from '../../../packages/shared/src/index';
import type { ArenaSession } from './session';

type Checkpoint = ReturnType<ArenaSession['checkpoint']>;
type Result = Pick<
  Snapshot,
  'round' | 'winner' | 'damage' | 'contribution' | 'roundTop' | 'wins' | 'totalDamage' | 'connection'
>;
export class Persistence {
  private readonly logger = new Logger('Persistence', { timestamp: true });
  private readonly db = process.env.DATABASE_URL ? new PrismaClient() : undefined;
  private readonly redis = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null })
    : undefined;
  private queue?: Queue<Result & { id: string }>;
  private worker?: Worker<Result & { id: string }>;
  private pending = Promise.resolve();
  private readonly directory = resolve(process.env.ARENA_DATA_DIR ?? 'runtime');
  private memory = process.env.ARENA_MEMORY === 'true';
  constructor() {
    this.redis?.on('error', (error) => this.logger.error(error.message));
    if (this.redis && this.db) {
      this.queue = new Queue('arena-round-results', {
        connection: this.redis,
        defaultJobOptions: {
          attempts: 8,
          backoff: { type: 'exponential', delay: 1500 },
          removeOnComplete: 500,
        },
      });
      this.worker = new Worker('arena-round-results', async (job) => this.archiveDatabase(job.data), {
        connection: this.redis,
      });
      this.queue.on('error', (error) => this.logger.error(error.message));
      this.worker.on('error', (error) => this.logger.error(error.message));
    }
  }
  async read(): Promise<Checkpoint | undefined> {
    if (this.memory) return;
    if (this.db)
      return (await this.db.checkpoint.findUnique({ where: { id: 'arena' } }))?.data as
        Checkpoint | undefined;
    try {
      return JSON.parse(await readFile(resolve(this.directory, 'arena.json'), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  save(checkpoint: Checkpoint) {
    if (this.memory) return Promise.resolve();
    const data = JSON.stringify(checkpoint);
    return this.serialize(async () => {
      if (this.db) {
        const value = JSON.parse(data) as Prisma.InputJsonValue;
        await this.db.checkpoint.upsert({
          where: { id: 'arena' },
          create: { id: 'arena', data: value },
          update: { data: value },
        });
        return;
      }
      await mkdir(this.directory, { recursive: true });
      await writeFile(resolve(this.directory, 'arena.next'), data, { mode: 0o600 });
      await rename(resolve(this.directory, 'arena.next'), resolve(this.directory, 'arena.json'));
    });
  }
  private serialize(run: () => Promise<unknown>) {
    const next = this.pending.then(async () => {
      await run();
    });
    this.pending = next.catch((error) =>
      this.logger.error(error instanceof Error ? error.message : String(error)),
    );
    return next;
  }
  private async archiveDatabase(result: Result & { id: string }) {
    const data = JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue;
    await this.db?.roundResult.upsert({
      where: { id: result.id },
      create: { id: result.id, data },
      update: {},
    });
  }
  async archive(id: string, snapshot: Snapshot) {
    if (this.memory) return;
    const { round, winner, damage, contribution, roundTop, wins, totalDamage, connection } = snapshot;
    const result = { id, round, winner, damage, contribution, roundTop, wins, totalDamage, connection };
    if (this.queue) {
      await this.queue.add('round', result, { jobId: id });
      return;
    }
    if (this.db) {
      await this.archiveDatabase(result);
      return;
    }
    await this.serialize(async () => {
      await mkdir(this.directory, { recursive: true });
      await writeFile(resolve(this.directory, `round-${id}.json`), JSON.stringify(result), {
        mode: 0o600,
      });
    });
  }
  async health() {
    if (this.db) await this.db.$queryRaw`SELECT 1`;
    const queue =
      this.queue && this.redis?.status === 'ready'
        ? await this.queue.getJobCounts('waiting', 'failed', 'active')
        : undefined;
    return {
      storage: this.memory ? 'memory' : this.db ? 'postgres' : 'file',
      redis: this.redis?.status ?? 'disabled',
      queue,
    };
  }
  async close() {
    await this.pending;
    await this.worker?.close();
    await this.queue?.close();
    this.redis?.disconnect();
    await this.db?.$disconnect();
  }
}
