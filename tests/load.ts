import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
const url = process.env.ARENA_URL ?? 'http://127.0.0.1:4173';
const headers = {
  'content-type': 'application/json',
  ...(process.env.ARENA_TOKEN ? { authorization: `Bearer ${process.env.ARENA_TOKEN}` } : {}),
};
const post = async (path: string, body: unknown) => {
  const response = await fetch(`${url}/api/admin/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
  return response.json();
};
const viewerId = `load-${crypto.randomUUID()}`;
await post('simulate', {
  userId: viewerId,
  username: 'Load runner',
  eventType: 'comment',
  comment: '!team1',
});
const aimPerSecond = 125,
  block = 25,
  seconds = 10;
const latencies: number[] = [];
let accepted = 0;
const histogram = monitorEventLoopDelay({ resolution: 10 });
histogram.enable();
const start = performance.now();
for (let batch = 0; batch < (seconds * aimPerSecond) / block; batch++) {
  await delay(Math.max(0, batch * 200 - (performance.now() - start)));
  await Promise.all(
    Array.from({ length: block }, async (_, index) => {
      const at = performance.now();
      const result = await post('simulate', {
        userId: viewerId,
        eventId: `${viewerId}-${batch * block + index}`,
        eventType: 'gift',
        giftId: 'rose',
      });
      if (result.result[0] !== 'queued') throw new Error(`Unaccepted event: ${result.result[0]}`);
      accepted++;
      latencies.push(performance.now() - at);
    }),
  );
}
const elapsed = (performance.now() - start) / 1000;
histogram.disable();
const duplicate = await post('simulate', {
  userId: viewerId,
  eventId: `${viewerId}-0`,
  eventType: 'gift',
  giftId: 'rose',
});
if (duplicate.result[0] !== 'duplicate') throw new Error('Duplicate event unexpectedly accepted');
latencies.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      accepted,
      attempted: seconds * aimPerSecond,
      activeSeconds: +elapsed.toFixed(2),
      eventsPerSecond: +(accepted / elapsed).toFixed(1),
      medianMs: +latencies[Math.floor(latencies.length * 0.5)].toFixed(2),
      p95Ms: +latencies[Math.floor(latencies.length * 0.95)].toFixed(2),
      maxMs: +latencies.at(-1)!.toFixed(2),
      driverEventLoopP95Ms: +(histogram.percentile(95) / 1e6).toFixed(2),
      duplicate: duplicate.result[0],
    },
    null,
    2,
  ),
);
