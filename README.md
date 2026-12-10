# Anime Live Battle Arena

A vertical, audience-driven battle game. Choose two of six original fighters for an automatic match. Viewers choose a team in chat, charge an awakening with community activity, and trigger team-specific abilities with gifts.

## Run locally

Use Node.js 22.12 or newer and pnpm 10.28.2. Run the following from this directory.

```sh
pnpm install --frozen-lockfile && pnpm db:generate && pnpm dev
```

| View                          | Local address                          |
| ----------------------------- | -------------------------------------- |
| Arena and spectator panels    | http://127.0.0.1:4173/game             |
| Clean vertical browser source | http://127.0.0.1:4173/game?broadcast=1 |
| Control room                  | http://127.0.0.1:4173/admin            |
| Readiness and queues          | http://127.0.0.1:4173/api/health       |

The loopback build starts an automatic match with demo viewers. It saves settings, scores, the current round, pending actions, and event receipts under `runtime/`. The control room accepts local requests from the loopback origin. Set `ADMIN_TOKEN` in `.env` to require a token.

### Try a gift

Open the arena and control room in separate tabs. In **Simulator**, enter a viewer name, select a team and a gift, and press **Send gift**. The sender and action appear in the arena, and the gift earns supporter points. The ability can miss if the opposing fighter avoids its hitbox. Lion and Galaxy make the cast and impact easier to see.

- Use `!team1` or `!team2` to join. The aliases `!luffy` and `!goku` select Team 1 and Team 2. A command like `!nyx` selects the team currently fielding that fighter. When both teams use the same fighter, use the team numbers.
- Use `!switch` after the switch cooldown. Likes and `!cheer` fill team energy. The cheer command and thresholds are editable in the control room.
- Use keys **1–8** for Team 1 and **Shift+1–8** for Team 2 from the control room when focus is outside the controls.
- Turn off **Run automated demo events** to test with only the events you submit.
- Duplicate events, cumulative streaks, simultaneous gifts, and mock connection events are available in the simulator.

## Choose a fighter

Open **Control room → Fighters**. Pick a fighter for each team, then select **Save configuration** to start the new matchup. Gifts follow each fighter's loadout. For example, Lion triggers **Supernova** for Ember or **Tidal Crush** for Tide.

| Fighter | Combat mechanic                                                  | Ultimate        |
| ------- | ---------------------------------------------------------------- | --------------- |
| Rook    | Elastic punches and a dash that pulls the opponent               | Skybreaker Fist |
| Volt    | Seeking ki bolts and a sustained energy beam                     | Spirit Sphere   |
| Ember   | Solar hits that set the target burning                           | Supernova       |
| Tide    | Slowing waves, heavier shields, and a heal that cleanses debuffs | Tidal Crush     |
| Nyx     | Lunar marks that Moonfall and Nightfall consume for bonus damage | Nightfall       |
| Zephyr  | Ricocheting projectiles and haste on contact                     | Supercell       |

Use **Simulator → Trigger an ability** to test any equipped move. Select the speaker icon in the arena to hear the character-specific cues. Bigger skills have separate charge, release, and impact sounds. The **Fighters** tab describes each skill and lets you edit its cooldown.

## Boss raid

Choose **Match settings → Battle mode → Boss raid**. Team 1's fighter leads. Leave the allies unchecked for solo play or select up to five companions. Saving a new mode or party starts a fresh round. **Duel** restores the two-fighter matchup.

Heroes share an automatic attack cadence and strike Eclipse Titan together. Each hero has an individual health bar and leaves the arena when knocked out. Titan’s area attacks knock surviving heroes away from the impact. The raid continues while any hero is alive. Titan uses Eclipse Pulse, Meteor Fall, Solar Cleave and Total Eclipse. The arena marks their damage zones in advance. Titan gains armor and attacks faster and harder below half health. Defeat the Titan before the timer expires or all heroes are knocked out. Viewers can support the leader with `!team1` or trigger Titan's attacks with `!team2`.

## Capture the game

In OBS, create a browser source with the clean capture URL and set its width to **1080** and height to **1920**. Match the canvas and output dimensions for a vertical stream. Set the browser source FPS to 60 if your machine can sustain it. Leave **Shutdown source when not visible** off if you switch between OBS scenes. The server advances combat independently of every browser source. [OBS Browser Source reference](https://obsproject.com/kb/Browser-Source)

Add `&transparent=1` for a transparent outer stage background, or add `&audio=1` to enable sound in a capture environment that permits autoplay. If the browser suspends audio, interact with the source once to unlock it. The default safe area reserves 8% on the right and bottom. Preview your stream with platform overlays visible and adjust both margins in **Match settings**.

In TikTok LIVE Studio, use the clean URL in a browser or link source when your account and installed version offer one. You can also open the normal game route, make the arena fullscreen, and capture that browser window. Keep the control room in a separate window.

## Deploy with PostgreSQL and Redis

Copy `.env.example` to `.env`. Set `ADMIN_TOKEN` and `POSTGRES_PASSWORD` to different strong secrets. A 64-character hex secret works for either value. Then run:

```sh
docker compose up --build
```

Compose starts PostgreSQL, Redis, and the arena, applies the migration, and publishes a loopback port by default. The optional default preset seed runs with `docker compose exec arena npm run db:seed`. Set a separate `ARENA_BIND` only when a different host binding is needed. Use a TLS reverse proxy for remote access and preserve the `/socket.io/` upgrade path. Set `PUBLIC_ORIGIN` to the public origin and keep PostgreSQL and Redis on the internal network.

Run one authoritative arena instance per database and Redis namespace. Back up the PostgreSQL volume. The Redis volume preserves pending round-archive jobs. For a bare Node deployment, set `DATABASE_URL`, `REDIS_URL`, and `ADMIN_TOKEN`, then run `pnpm db:generate`, `pnpm db:migrate`, `pnpm build`, and `pnpm start`.

## Connect TikTok LIVE

The real adapter consumes normalized events from an authorized relay. The local game and the relay contract can be tested without a TikTok account. A production connection requires an authorized provider for the streamer's account and region. See [the relay contract](docs/tiktok-live.md) for authentication, examples, and catalog setup.

## Verify

```sh
pnpm lint
pnpm build
pnpm test
pnpm exec playwright install chromium
pnpm e2e
```

For an existing Chrome installation, set `CHROME_PATH` before running Playwright. Run `pnpm load` against an isolated arena with `ARENA_MEMORY=true` and `STREAM_DEMO=false`. Use `ARENA_URL` and `ARENA_TOKEN` when the test server uses a different URL or requires an admin token. The test adds events and scores to its target arena.

### Measured locally

On the production build with in-memory storage, all 1,250 simulated gifts were accepted in 9.81 seconds (127.4 events/s). HTTP acknowledgment latency was 9.37 ms median and 15.77 ms at p95. A replayed event was rejected as a duplicate. The acknowledgment includes ingestion and queueing. Ability animations drain separately at their configured combat cadence.

The 1440 × 1000 foreground headless Chrome sample averaged 57.81 FPS across five seconds, with a 16.7 ms p95 frame interval. The 1080 × 1920 capture fit the configured safe area without scrolling. OBS, TikTok LIVE Studio, and the Docker deployment were outside these measurements.

[Architecture](docs/architecture.md) · [TikTok LIVE relay](docs/tiktok-live.md) · [Assets](docs/assets.md)

## Previews and references

- [Themed combat screenshot](docs/previews/themed-combat-1080x1920.png) and [six-character audio sample](docs/previews/fighter-audio.wav).
- The [six-fighter roster](docs/previews/fighter-roster.png) and [Ember vs. Zephyr broadcast](docs/previews/roster-matchup-1080x1920.png).
- Chrome screenshots for the [desktop arena](docs/previews/arena-desktop.png), [control room](docs/previews/control-room.png), and [1080 × 1920 broadcast view](docs/previews/broadcast-1080x1920.png).
- The supplied [project brief](docs/references/project-brief.txt) and [visual reference](docs/references/visual-reference.png).
