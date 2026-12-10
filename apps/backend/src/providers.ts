import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { LiveEvent } from '../../../packages/shared/src/index';
import { eventSchema } from '../../../packages/shared/src/validation';
import type { ArenaSession } from './session';

export interface LiveProvider {
  connect(username: string): void;
  disconnect(): void;
}
export class MockLiveProvider implements LiveProvider {
  constructor(private readonly session: ArenaSession) {}
  connect(username: string) {
    this.session.mock({ eventType: 'connected', username });
  }
  disconnect() {
    this.session.mock({ eventType: 'disconnected', username: 'Mock LIVE' });
  }
  emit(event: Partial<LiveEvent>) {
    return this.session.mock(event);
  }
}
const batchSchema = z.object({
  liveSessionId: z.string().min(1).max(120),
  cursor: z.string().max(500),
  events: z.array(eventSchema).max(1000),
});
export class TikTokLiveProvider implements LiveProvider {
  private readonly logger = new Logger('TikTokLiveProvider', { timestamp: true });
  private controller?: AbortController;
  private readonly interval = 1200;
  constructor(
    private readonly session: ArenaSession,
    private readonly flush: () => Promise<void>,
  ) {}
  get configured() {
    return Boolean(process.env.TIKTOK_RELAY_URL && process.env.TIKTOK_RELAY_TOKEN);
  }
  connect(username: string) {
    if (!this.configured)
      throw new Error('Set TIKTOK_RELAY_URL and TIKTOK_RELAY_TOKEN for an authorized LIVE relay');
    const relay = new URL(process.env.TIKTOK_RELAY_URL!);
    if (
      relay.protocol !== 'https:' &&
      !(relay.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(relay.hostname))
    )
      throw new Error('The relay must use HTTPS or a loopback test address');
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.session.setConnection({ ...this.session.connection, status: 'connecting', username });
    void this.poll(relay, username, controller.signal);
  }
  stop() {
    this.controller?.abort();
  }
  disconnect() {
    this.stop();
    this.session.setConnection({ username: this.session.connection.username, status: 'offline' });
  }
  private async poll(relay: URL, username: string, signal: AbortSignal) {
    let room = this.session.connection.sessionId;
    const saved = this.session.relayCursor;
    let cursor = saved?.username === username ? saved.cursor : '';
    let failures = 0;
    relay.searchParams.set('username', username);
    while (!signal.aborted) {
      let wait = this.interval;
      try {
        relay.searchParams.set('cursor', cursor);
        const response = await fetch(relay, {
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
          headers: {
            authorization: `Bearer ${process.env.TIKTOK_RELAY_TOKEN}`,
            accept: 'application/json',
          },
        });
        if (!response.ok) throw new Error(`External relay returned ${response.status}`);
        const batch = batchSchema.parse(await response.json());
        if (signal.aborted) return;
        if (batch.events.some((event) => event.liveSessionId !== batch.liveSessionId))
          throw new Error('Relay mixed events from different rooms');
        if (batch.liveSessionId !== room || this.session.connection.status !== 'online')
          this.session.setConnection({ status: 'online', username, sessionId: batch.liveSessionId });
        room = batch.liveSessionId;
        for (const event of batch.events) {
          try {
            this.session.ingest(event, 'tiktok');
          } catch {
            this.logger.warn('Rejected an out-of-window relay event');
          }
        }
        if (
          batch.events.length ||
          cursor !== batch.cursor ||
          this.session.relayCursor?.liveSessionId !== room
        ) {
          const previous = this.session.relayCursor;
          this.session.relayCursor = { username, liveSessionId: room, cursor: batch.cursor };
          try {
            await this.flush();
          } catch (error) {
            if (!signal.aborted) this.session.relayCursor = previous;
            throw error;
          }
        }
        cursor = batch.cursor;
        failures = 0;
      } catch (error) {
        if (signal.aborted) return;
        failures++;
        wait =
          Math.min(30_000, this.interval * 2 ** Math.min(6, failures)) * (0.85 + Math.random() * 0.3);
        this.session.setConnection({
          status: 'retrying',
          username,
          sessionId: room,
          detail: 'Relay unavailable. Retrying automatically.',
        });
        this.logger.warn(error instanceof Error ? error.message : 'Relay unavailable');
      }
      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        const finish = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', finish);
          resolve();
        };
        const timer = setTimeout(finish, wait);
        signal.addEventListener('abort', finish, { once: true });
      });
    }
  }
}
