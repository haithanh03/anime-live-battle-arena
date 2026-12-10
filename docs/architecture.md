# Architecture

```mermaid
flowchart LR
  Relay["Authorized LIVE relay"] --> Source["Live providers"]
  Admin["React control room"] --> API["NestJS admin API"]
  API --> Source
  Source --> Events["Validation and event receipts"]
  Events --> Teams["Team and gift resolution"]
  Teams --> Queue["Priority-based ability queue"]
  Queue --> Battle["Fixed-step Matter.js battle"]
  Battle --> Socket["Socket.IO snapshots, frames, and effects"]
  Socket --> Arena["React / Phaser stream view"]
  Battle --> Store["Checkpoint store"]
  Events --> Store
  Battle --> Redis["Redis / BullMQ round archival"]
  Redis --> PostgreSQL
  Store --> PostgreSQL
```

## Code boundaries

| Path                   | Responsibility                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`      | Event and configuration validation, serialized state and effects                                                        |
| `packages/game-config` | Fighter catalog, abilities, physics parameters, sample gift mappings                                                    |
| `packages/game-engine` | Matter bodies, hitboxes, damage, timers, ability scheduling, and round transitions                                      |
| `apps/backend`         | Auth, session and modules for team, gift, ability, combat, character, leaderboard, realtime, providers, and persistence |
| `apps/game-client`     | Stream HUD, Phaser rendering, audio, and connection recovery                                                            |
| `apps/admin-dashboard` | Control room, simulator, settings, catalog, presets, and logs                                                           |

The server simulates at 60 fixed steps per second using a monotonic clock. Browser views receive a full snapshot on join and every 600 ms, and lightweight position, health, and projectile frames up to 20 times per second. Individual cast and impact messages drive the VFX. The browser interpolates between received positions. It never supplies health, score, or physics outcomes.

## Scheduling and scoring

Each team has a stable priority queue. Normal and rapid gifts from the same sender with identical configuration coalesce into one entry. Every charge still receives its own cast and collision. The maximum stack limits consecutive charges before an entry yields to other entries at equal priority. Skill and gift cooldowns can delay the next charge. A higher-priority eligible gift can preempt a normal auto attack in windup. A cinematic locks both teams out of additional cinematics until its cast and projectile have completed.

An uncast action carries into the next round of the same stream. An active cast and any live projectiles belong to the round that launched them. A different LIVE room starts a new match and clears the old queue. Replacing a team’s character clears that team’s incompatible queue and visibly restarts the round. Streaks are committed upon completion. A valid but unmapped gift is recorded on the leaderboard and displayed with its mapping status.

Contribution is credited to the team the sender supported when a gift was received. The recent feed distinguishes simulated events from real ones. Switching teams leaves earlier points with the earlier team. Leaderboard settings control public usernames and avatar rendering.

## Skill presentation and status effects

Ability records can configure a hit trait, mark detonation, tracking, wall bounces, dash evasion, or cleansing. The server is responsible for impact, damage, timed statuses, and changed projectile trajectories. Burns use one timed stack and credit their originating team. Mark detonation requires a damaging hit. Slows and haste adjust movement while active, and Tide's cleanse removes negative statuses.

The arena reads each fighter's combat theme from the authoritative effect stream. Phaser draws distinct windups, projectile trails, releases, and impacts, with visible markers for active statuses. Web Audio synthesizes themed sound cues from the action and phase and pans them according to the arena position. Volume and reduced-flash controls apply to the enhanced presentation.

## Persistence and operating limits

Local mode writes checkpoints through an atomic file rename. With PostgreSQL enabled, Prisma stores a checkpoint and completed-round records. Settings, presets, viewer assignment, contribution, event receipts, pending casts, and physics positions are included in the checkpoint. Administrative and relay mutations attempt a checkpoint before acknowledgment. A periodic checkpoint saves autonomous combat every four seconds. Redis and BullMQ retry completed-round archival independently of the simulation.

The system runs one authoritative process. A restart restores the latest checkpoint, so autonomous movement since that checkpoint may replay. The load test measures ingestion acknowledgments and queue accounting. It does not measure how quickly a burst of queued combat animations can drain. Use queue monitoring and configure the ability cadence for each stream.

## Add a fighter

Register the fighter in `packages/game-config/src/index.ts` or an imported roster file such as `expansion.ts`. The fighter record specifies its stats, passive, awakening, ability list, gift roles, and sprite frame. Use an existing ability kind to reuse its physics and timing. For example, a melee move can use the `stretch` kind and the `slash` visual.

Put the PNG atlas in `assets/characters/`. Set its filename and dimensions, the top-left frame coordinates, square frame size, and natural facing in the character record. The game and Control room look up the same frame automatically. Restart the server after updating the roster files and rebuild the UI for a production deployment.

A newly registered fighter receives the standard sample mappings for its eight gift roles. Upgrading existing settings seeds new fighters once. Existing regional IDs, disabled rows, and deliberately removed mappings remain intact. The Control room can override each mapping per character.
