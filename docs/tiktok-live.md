# TikTok LIVE relay

TikTok's public webhook event reference does not list real-time LIVE gifts, chat, and likes. Obtain a feed with the appropriate permissions through a TikTok-approved integration or authorized relay for your account. The arena uses the relay contract below. [TikTok webhook event reference](https://developers.tiktok.com/docs/en/webhooks-events)

1. Configure `TIKTOK_RELAY_URL` and `TIKTOK_RELAY_TOKEN` on the arena server.
2. Use **Control room → TikTok LIVE connection** to enter the streamer username and connect.
3. In **Gift mappings**, replace the sample IDs with the actual catalog IDs provided by your relay. Leave the ID empty only when you intentionally match by name. Add a mapping for each fighter that should respond.
4. Confirm a real team selection and gift in the feed and leaderboard before capturing the live match.

## Transport

The server sends `GET <relay-url>?username=<handle>&cursor=<cursor>` with an `Authorization: Bearer <token>` header. Use HTTPS. The adapter also accepts loopback HTTP for development. A successful response has an opaque cursor for the next request, the room identifier, and up to 1,000 events from that room. Deliver ordered batches and use durable cursors. Return an empty event list when the room is healthy and there is nothing new. Use an error status when the stream or relay is unavailable.

```json
{
  "liveSessionId": "provider-room-2026-11-30",
  "cursor": "after-392",
  "events": [
    {
      "eventId": "message-391",
      "eventType": "comment",
      "userId": "viewer-214",
      "username": "CloudFan",
      "comment": "!team1",
      "timestamp": 1795971600000,
      "liveSessionId": "provider-room-2026-11-30"
    },
    {
      "eventId": "message-392",
      "eventType": "gift_streak",
      "userId": "viewer-214",
      "username": "CloudFan",
      "giftId": "regional-catalog-id",
      "giftName": "Rose",
      "diamondCount": 1,
      "repeatCount": 3,
      "repeatEnd": true,
      "streakId": "provider-streak-188",
      "timestamp": 1795971600000,
      "liveSessionId": "provider-room-2026-11-30"
    }
  ]
}
```

Use current Unix timestamps in milliseconds. Supported event types are `gift`, `gift_streak`, `comment`, `like`, `follow`, `share`, `join`, `connected`, and `disconnected`. `avatarUrl` is optional. Like events can include `likeCount`. `diamondCount` is the per-unit value used for supporter points. It is never presented as a price.

Assign one stable event ID for each delivered message. Give every cumulative update of a streak the same `streakId`, with `repeatEnd: false` until the final total. Send the complete cumulative count on the final update. An ordinary single gift can omit the streak ID and the repeat fields. The arena scopes receipts to the room and source and deduplicates completed streaks independently of message receipts.

The adapter polls roughly every 1.2 seconds while healthy and retries with jittered exponential backoff after a failure. It advances the cursor after storing the matching checkpoint. A process restart resumes from the cursor recorded in the latest checkpoint. Persisted event receipts make replays idempotent within the 72-hour receipt window. A new room starts a fresh match. A brief interruption in the same room preserves the battle and viewer team assignments. Simulation is suspended while a LIVE room is selected.

The fixture test exercises the adapter contract, reconnection, and deduplication. No account or authorized relay was available for a real TikTok LIVE session during verification.
