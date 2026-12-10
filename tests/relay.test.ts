import { afterEach, describe, expect, it, vi } from 'vitest';
import { TikTokLiveProvider } from '../apps/backend/src/providers';
import { ArenaSession } from '../apps/backend/src/session';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('authorized LIVE relay contract', () => {
  it('connects a room, normalizes delivery, and retries while retaining the room', async () => {
    vi.useFakeTimers();
    vi.stubEnv('TIKTOK_RELAY_URL', 'http://127.0.0.1:8999/events');
    vi.stubEnv('TIKTOK_RELAY_TOKEN', 'fixture-token');
    const room = 'verified-provider-room';
    const common = {
      liveSessionId: room,
      userId: 'live-viewer',
      username: 'CloudFan',
      timestamp: Date.now(),
    };
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          liveSessionId: room,
          cursor: '42',
          events: [
            { ...common, eventId: 'comment-1', eventType: 'comment', comment: '!team1' },
            { ...common, eventId: 'gift-1', eventType: 'gift', giftId: 'galaxy' },
          ],
        }),
      )
      .mockRejectedValueOnce(new Error('fixture connection lost'))
      .mockResolvedValue(
        Response.json({
          liveSessionId: room,
          cursor: '43',
          events: [{ ...common, eventId: 'gift-1', eventType: 'gift', giftId: 'galaxy' }],
        }),
      );
    vi.stubGlobal('fetch', fetcher);
    const arena = new ArenaSession(),
      flush = vi.fn(async () => {});
    const provider = new TikTokLiveProvider(arena, flush);
    try {
      provider.connect('example_creator');
      await vi.advanceTimersByTimeAsync(10);
      expect(arena.connection).toMatchObject({ status: 'online', sessionId: room });
      expect(arena.battle.queue).toMatchObject([{ ability: 'giant', count: 1 }]);
      expect(arena.snapshot().top.a[0].username).toBe('CloudFan');
      expect(arena.mock({ eventType: 'comment', comment: '!team1' })).toBe(
        'simulation paused during LIVE',
      );
      await vi.advanceTimersByTimeAsync(1200);
      expect(arena.connection).toMatchObject({ status: 'retrying', sessionId: room });
      await vi.advanceTimersByTimeAsync(2900);
      expect(arena.connection.status).toBe('online');
      expect(arena.battle.queue[0].count).toBe(1);
      expect(fetcher.mock.calls[1][1].headers.authorization).toBe('Bearer fixture-token');
      expect(flush).toHaveBeenCalledTimes(2);
    } finally {
      provider.disconnect();
    }
    expect(arena.connection.status).toBe('offline');
    expect(arena.battle.queue).toHaveLength(0);
  });
});
