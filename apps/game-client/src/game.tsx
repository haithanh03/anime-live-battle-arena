import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  Bolt,
  CirclePlay,
  Crosshair,
  Flame,
  Gift,
  Heart,
  Maximize2,
  Minimize2,
  Radio,
  Shield,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { characters, defaults, gifts } from '../../../packages/game-config/src/index';
import { teams, type FeedItem, type Snapshot, type Team } from '../../../packages/shared/src/index';
import { Arena } from './arena';
import { Terrain } from './terrain';
import { arenaMaps } from '../../../packages/shared/src/maps';
import { Navigation } from './navigation';
import { FighterPortrait } from './roster-art';
import { combatAudio } from './combat-audio';
import { connectLive, listenEffects, useLive } from './live';

const initialTeams = { a: characters.rook, b: characters.volt };
const teamClass = (team: Team) => (team === 'a' ? 'teal' : 'amber');
const initialGifts = gifts.map((gift) => ({
  id: gift.id,
  name: gift.name,
  a:
    characters.rook.abilities.find((item) => item.id === characters.rook.giftAbilities[gift.role])
      ?.name ?? '',
  b:
    characters.volt.abilities.find((item) => item.id === characters.volt.giftAbilities[gift.role])
      ?.name ?? '',
}));
const format = (n: number) => n.toLocaleString('en-US');
const clock = (n: number) =>
  `${Math.floor(n / 60)
    .toString()
    .padStart(2, '0')}:${(n % 60).toString().padStart(2, '0')}`;
function getTeams(snapshot?: Snapshot) {
  if (!snapshot) return initialTeams;
  const a = characters[snapshot.fighters.a.characterId];
  const b = characters[snapshot.fighters.b.characterId];
  if (!snapshot.raid) return { a, b };
  return {
    a,
    b: {
      ...b,
      name: 'Eclipse Titan',
      title: 'Raid boss',
      sprite: {
        atlas: { file: 'eclipse-titan.png', width: 512, height: 512 },
        size: 512,
        x: 0,
        y: 0,
        facing: -1 as const,
      },
    },
  };
}
function Command({ team }: { team: Team }) {
  return <code>!team{team === 'a' ? '1' : '2'}</code>;
}

function TeamCard({ team, snapshot }: { team: Team; snapshot?: Snapshot }) {
  const character = getTeams(snapshot)[team];
  const members = snapshot?.members[team] ?? 0;
  return (
    <div className={`team-card ${teamClass(team)}`}>
      <div className="team-card-inner">
        <FighterPortrait character={character} />
        <div>
          <strong>Team {character.name}</strong>
          <small>{character.title}</small>
        </div>
        <Command team={team} />
      </div>
      <div className="team-meter">
        <span>
          <Heart size={12} /> Team energy
        </span>
        <span>{Math.round((snapshot?.fighters[team].energy ?? 0) * 100)}%</span>
      </div>
      <div className="meter-bar">
        <i style={{ width: `${(snapshot?.fighters[team].energy ?? 0) * 100}%` }} />
      </div>
      <p className="member-count">
        <Users size={12} />
        {members} {members === 1 ? 'viewer' : 'viewers'}
      </p>
    </div>
  );
}
const giftIcon = (id: string) => gifts.find((gift) => gift.id === id)?.icon ?? '✦';
const tiers: Record<string, string> = {
  rose: 'Normal attack',
  'finger-heart': 'Rapid combo',
  perfume: 'Healing',
  doughnut: 'Shield',
  'hand-hearts': 'Heavy strike',
  galaxy: 'Signature skill',
  lion: 'Ultimate',
  universe: 'Transformation',
};
function GiftGuide({ catalog }: { catalog: Snapshot['gifts'] }) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string>();
  const rows = expanded
    ? catalog
    : catalog.filter((gift) => ['rose', 'finger-heart', 'galaxy', 'lion'].includes(gift.id));
  const show = rows.length ? rows : catalog.slice(0, 4);
  return (
    <section className="side-section gift-guide">
      <div className="section-title">
        <span>
          <Gift size={15} /> Gift playbook
        </span>
      </div>
      <div className="gift-list">
        {show.map((gift) => (
          <div key={gift.id}>
            <button
              className="gift-row"
              aria-expanded={selected === gift.id}
              onClick={() => setSelected(selected === gift.id ? undefined : gift.id)}
            >
              <span className={`gift-icon gift-${gift.id}`}>{giftIcon(gift.id)}</span>
              <strong>{gift.name}</strong>
              <span>{tiers[gift.id] ?? 'Mapped ability'}</span>
            </button>
            {selected === gift.id && (
              <div className="gift-detail">
                <span>{gift.a || '—'}</span>
                <span>{gift.b || '—'}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      {catalog.length > show.length || expanded ? (
        <button className="text-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer gifts' : 'View all gifts'} <ArrowUpRight size={14} />
        </button>
      ) : null}
    </section>
  );
}
function FeedRow({ item, anonymous = false }: { item: FeedItem; anonymous?: boolean }) {
  const rowColor = item.team ? teamClass(item.team) : 'neutral';
  const TypeIcon =
    item.kind === 'system'
      ? Crosshair
      : item.kind === 'team'
        ? Users
        : item.kind === 'gift'
          ? Gift
          : Heart;
  return (
    <li className={`feed-row ${rowColor}`}>
      <span className="feed-icon">
        <TypeIcon size={15} />
      </span>
      <div>
        <p>
          {item.username && <strong>{anonymous ? 'Viewer' : item.username}</strong>}
          {item.username ? ' · ' : ''}
          {item.title}
          {item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : ''}
        </p>
        {(item.detail || item.source) && (
          <small>
            {item.detail}
            {item.source === 'simulation' && <em>SIM</em>}
          </small>
        )}
      </div>
    </li>
  );
}
function Supporters({ snapshot, compact = false }: { snapshot?: Snapshot; compact?: boolean }) {
  const [scope, setScope] = useState<'session' | 'round'>('session');
  const chars = getTeams(snapshot);
  const board = scope === 'session' ? snapshot?.top : snapshot?.roundTop;
  return (
    <section className={`side-section supporters ${compact ? 'compact-supporters' : ''}`}>
      <div className="section-title">
        <span>
          <Trophy size={15} /> Top supporters
        </span>
        {!compact && (
          <select
            value={scope}
            onChange={(event) => setScope(event.target.value as typeof scope)}
            aria-label="Leaderboard period"
          >
            <option value="session">Session</option>
            <option value="round">Round</option>
          </select>
        )}
      </div>
      {teams.map((team) => (
        <div key={team} className={`supporter-group ${teamClass(team)}`}>
          <h3>
            <i />
            Team {chars[team].name}
            <small>
              {snapshot?.wins[team] ?? 0} {(snapshot?.wins[team] ?? 0) === 1 ? 'win' : 'wins'}
            </small>
          </h3>
          {board?.[team].length ? (
            <ol>
              {board[team].slice(0, compact ? 1 : 3).map((entry, index) => (
                <li key={entry.id}>
                  <span>
                    {entry.avatarUrl ? (
                      <img src={entry.avatarUrl} alt="" referrerPolicy="no-referrer" />
                    ) : null}
                    {index + 1}
                  </span>
                  <strong>{entry.username}</strong>
                  <b title={`${entry.gifts} gifts`}>{format(entry.score)} pts</b>
                </li>
              ))}
            </ol>
          ) : (
            <p>Waiting for supporters</p>
          )}
        </div>
      ))}
    </section>
  );
}
function Rails({ snapshot, logs }: { snapshot?: Snapshot; logs: FeedItem[] }) {
  return (
    <>
      <aside className="left-rail">
        <div className="rail-heading">
          <span className="eyebrow">
            <Users size={14} /> LIVE CHAT
          </span>
          <h2>Pick your fighter</h2>
          <p>Enter a team command in live chat. Likes charge your team’s awakening.</p>
        </div>
        <div className="team-picks">
          {teams.map((team) => (
            <TeamCard key={team} team={team} snapshot={snapshot} />
          ))}
        </div>
        <GiftGuide catalog={snapshot?.gifts ?? initialGifts} />
      </aside>
      <aside className="right-rail">
        <div className="rail-heading">
          <span className="eyebrow">
            <Activity size={14} /> ARENA TELEMETRY
          </span>
          <h2>Arena activity</h2>
        </div>
        <section className="side-section activity-panel">
          <div className="section-title">
            <span>
              <Radio size={15} /> Live feed
            </span>
            <span className="live-pill">
              <i /> UPDATING
            </span>
          </div>
          <ul>
            {logs.length ? (
              logs.slice(0, 5).map((item) => <FeedRow key={item.id} item={item} />)
            ) : (
              <li className="feed-empty">Waiting for match events</li>
            )}
          </ul>
        </section>
        <Supporters snapshot={snapshot} />
        <div className="connection-note">
          <Radio size={16} />
          <div>
            <strong>
              {snapshot?.connection.status === 'online'
                ? 'TikTok LIVE connected'
                : snapshot?.connection.status === 'retrying'
                  ? 'TikTok relay reconnecting'
                  : snapshot?.settings.demo === false
                    ? 'Local arena'
                    : 'Simulated LIVE events'}
            </strong>
            <p>
              {snapshot?.connection.status === 'online'
                ? `@${snapshot.connection.username}`
                : snapshot?.settings.demo === false
                  ? 'Automatic combat is active.'
                  : 'Demo viewers and gifts are enabled.'}
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
function FighterHUD({ team, snapshot }: { team: Team; snapshot?: Snapshot }) {
  const char = getTeams(snapshot)[team];
  const fighter = snapshot?.fighters[team];
  const [skillName, setSkillName] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    setSkillName('');
    const unsubscribe = listenEffects((effect) => {
      if (effect.team !== team || effect.type !== 'cast' || !effect.label) return;
      clearTimeout(timer);
      setSkillName(effect.label);
      timer = setTimeout(() => setSkillName(''), 1100 + 1000 * (effect.duration ?? 0));
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [team, char.id, snapshot?.round]);
  const health = fighter?.health ?? char.health;
  const max = fighter?.maxHealth ?? char.health;
  return (
    <div className={`fighter-hud ${teamClass(team)}`} data-team={team} data-health={health}>
      <span className={skillName ? 'fighter-role active-skill' : 'fighter-role'}>
        {skillName || (snapshot?.raid && team === 'a' ? 'Party leader' : char.title)}
      </span>
      <h2
        style={{ '--fighter-name-size': `${Math.min(17, 74 / char.name.length)}cqw` } as CSSProperties}
      >
        {char.name}
      </h2>
      <div
        className="hp-track"
        role="meter"
        aria-label={`${char.name} health`}
        aria-valuenow={health}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <div style={{ width: `${(100 * health) / max}%` }} />
      </div>
      <div className="hp-reading">
        <strong>{format(health)}</strong>
        <span> / {format(max)} HP</span>
      </div>
      <div className="form-tag">
        {fighter?.shield ? <Shield size={11} /> : <Flame size={11} />}
        <span>
          {snapshot?.raid && team === 'b'
            ? snapshot.raid.enraged
              ? 'Enraged'
              : 'Eclipse guard'
            : (fighter?.form ?? char.baseForm)}
        </span>
        <b>DMG +{Math.round((fighter?.bonus ?? 0) * 100)}%</b>
      </div>
    </div>
  );
}
function RaidParty({ snapshot }: { snapshot: Snapshot }) {
  const raid = snapshot.raid!;
  const fighters = [snapshot.fighters.a, ...raid.allies].filter((hero) => hero.health > 0);
  const total = raid.partySize ?? 1 + raid.allies.length;
  const legacy = raid.allies.some((hero) => hero.health === undefined);
  return (
    <section className="raid-party" aria-label="Raid party">
      <div className="raid-party-title">
        <strong>Hero HP</strong>
        {!legacy && (
          <span>
            {fighters.length} / {total} alive
          </span>
        )}
      </div>
      {legacy ? (
        <p>Hero HP requires the updated raid server.</p>
      ) : (
        fighters.length > 0 && (
          <div className="raid-health-list">
            {fighters.map((hero) => (
              <div className="raid-health" key={hero.characterId}>
                <strong>{characters[hero.characterId].name}</strong>
                <div
                  role="meter"
                  aria-label={`${characters[hero.characterId].name} raid HP`}
                  aria-valuemin={0}
                  aria-valuemax={hero.maxHealth}
                  aria-valuenow={hero.health}
                >
                  <i style={{ width: `${(100 * hero.health) / hero.maxHealth}%` }} />
                </div>
                <small>
                  {format(hero.health)} / {format(hero.maxHealth)}
                </small>
              </div>
            ))}
          </div>
        )
      )}
    </section>
  );
}

function Result({ snapshot }: { snapshot: Snapshot }) {
  const char =
    snapshot.winner && snapshot.winner !== 'draw' ? getTeams(snapshot)[snapshot.winner] : null;
  const outcome = snapshot.raid?.outcome;
  const survivors = (snapshot.fighters.a.health > 0 ? 1 : 0) + (snapshot.raid?.allies.length ?? 0);
  return (
    <div className="round-result">
      <Trophy size={29} />
      <span>ROUND {snapshot.round} COMPLETE</span>
      <strong>
        {snapshot.raid
          ? snapshot.winner === 'a'
            ? 'Titan defeated'
            : 'Raid failed'
          : char
            ? `${char.name} wins`
            : 'Draw'}
      </strong>
      {outcome === 'party-knocked-out' && <p>All heroes were knocked out.</p>}
      {outcome === 'time-expired' && (
        <p>
          Time ran out. {survivors} {survivors === 1 ? 'hero survived' : 'heroes survived'}.
        </p>
      )}
      <div>
        {teams.map((team) => (
          <small key={team}>
            <b>{getTeams(snapshot)[team].name}</b> {format(snapshot.damage[team])} DMG •{' '}
            {format(snapshot.contribution[team])} pts
            {snapshot.roundTop[team][0] ? ` • ${snapshot.roundTop[team][0].username}` : ''}
          </small>
        ))}
      </div>
      {snapshot.phase === 'INTERMISSION' && <p>Next round in {snapshot.seconds}s</p>}
    </div>
  );
}
function Stage({
  snapshot,
  muted,
  status,
  broadcast,
}: {
  snapshot?: Snapshot;
  muted: boolean;
  status: string;
  broadcast: boolean;
}) {
  const phase = snapshot?.phase ?? 'WAITING';
  const relay = snapshot?.connection.status;
  const mode =
    relay === 'online'
      ? 'LIVE'
      : relay === 'connecting' || relay === 'retrying'
        ? 'RELAY WAIT'
        : snapshot?.settings.demo === false
          ? 'LOCAL'
          : 'SIMULATION';
  const timer = phase === 'COUNTDOWN' ? snapshot?.settings.duration : snapshot?.seconds;
  const feed = snapshot?.feed.find((item) => item.kind === 'gift');
  const catalog = snapshot?.gifts ?? initialGifts;
  const spotlight = catalog.find((gift) => gift.id === 'lion') ?? catalog[1];
  const sampleGifts = [catalog[0], spotlight].filter(
    (gift, index) => gift && (index === 0 || gift !== catalog[0]),
  );
  const arenaLabel = snapshot?.paused
    ? 'PAUSED'
    : status !== 'online'
      ? 'RECONNECTING'
      : phase === 'FIGHTING'
        ? 'FIGHTING'
        : phase.replaceAll('_', ' ');
  const css = {
    '--capture-aspect': `${snapshot?.settings.width ?? defaults.width}/${snapshot?.settings.height ?? defaults.height}`,
    '--safe-right': `${broadcast ? (snapshot?.settings.safeRight ?? defaults.safeRight) : 0}%`,
    '--safe-bottom': `${broadcast ? (snapshot?.settings.safeBottom ?? defaults.safeBottom) : 0}%`,
  } as CSSProperties;
  return (
    <section
      className="stage"
      data-raid-size={snapshot?.raid?.partySize}
      style={css}
      aria-label="Livestream battle"
    >
      <div className="stage-safe">
        <div className="stage-scale">
          <div className="stage-content">
            <div className="round-strip">
              <span>
                <i /> ROUND {(snapshot?.round || 1).toString().padStart(2, '0')}
              </span>
              <b>{clock(timer ?? defaults.duration)}</b>
              <span>
                <Radio size={12} /> {mode}
              </span>
            </div>
            <div className="matchup">
              {snapshot?.raid && snapshot.fighters.a.health <= 0 ? (
                <div className="fighter-hud teal">
                  <span className="fighter-role">Raid party</span>
                  <h2>Heroes</h2>
                </div>
              ) : (
                <FighterHUD team="a" snapshot={snapshot} />
              )}
              <div className="vs-wrap">
                <b>VS</b>
              </div>
              <FighterHUD team="b" snapshot={snapshot} />
            </div>
            {snapshot?.raid && <RaidParty snapshot={snapshot} />}
            <div className="arena-frame">
              <Terrain id={snapshot?.mapId ?? 'grid'} />
              <span className="map-name">{arenaMaps[snapshot?.mapId ?? 'grid'].name}</span>
              <div className="field-status" data-phase={phase}>
                <i />
                {arenaLabel}
              </div>
              <Arena settings={snapshot?.settings} round={snapshot?.round ?? 0} muted={muted} />
              {snapshot && phase === 'COUNTDOWN' && (
                <div className="countdown" aria-label={`Fight starts in ${snapshot.seconds}`}>
                  {snapshot.seconds || 'FIGHT'}
                </div>
              )}
              {snapshot && ['ROUND_END', 'INTERMISSION'].includes(phase) && (
                <Result snapshot={snapshot} />
              )}
              {snapshot?.paused && (
                <div className="countdown paused">
                  <CirclePlay size={25} /> Paused
                </div>
              )}
              <div className="arena-combo">
                {teams.map(
                  (team) =>
                    (snapshot?.fighters[team].combo ?? 0) > 1 && (
                      <span key={team} className={teamClass(team)}>
                        {snapshot?.fighters[team].combo} HIT COMBO
                      </span>
                    ),
                )}
              </div>
            </div>
            <div className="stage-feed">
              <span className={`event-glyph ${feed?.team ? teamClass(feed.team) : ''}`}>
                {feed ? <Gift size={16} /> : <AudioLines size={17} />}
              </span>
              <div>
                {feed ? (
                  <>
                    <strong>
                      {feed.username} sent {feed.title}
                      {(feed.quantity ?? 0) > 1 ? ` ×${feed.quantity}` : ''}
                    </strong>
                    <small>
                      {feed.detail}
                      {feed.source === 'simulation' ? ' · Simulated' : ''}
                    </small>
                  </>
                ) : (
                  <>
                    <strong>Waiting for gifts</strong>
                    <small>Gift abilities appear here</small>
                  </>
                )}
              </div>
              {feed && <Sparkles className="stage-spark" size={17} />}
            </div>
            <div className="stream-guide">
              <div className="stream-commands">
                <span className="teal">
                  <Command team="a" /> Team {getTeams(snapshot).a.name}
                </span>
                <span className="amber">
                  Team {getTeams(snapshot).b.name} <Command team="b" />
                </span>
              </div>
              <div className="stream-gifts">
                {sampleGifts.map((gift) => (
                  <span key={gift.id}>
                    <strong>
                      {giftIcon(gift.id)} {gift.name}
                    </strong>
                    <small>{[gift.a, gift.b].filter(Boolean).join(' / ')}</small>
                  </span>
                ))}
              </div>
              {(broadcast || snapshot?.top.a[0] || snapshot?.top.b[0]) && (
                <div className="stream-supporters">
                  <Trophy size={12} />
                  <span>
                    {snapshot?.top.a[0]?.username ?? '—'} / {snapshot?.top.b[0]?.username ?? '—'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Game() {
  const { snapshot, status } = useLive();
  const params = new URLSearchParams(location.search);
  const broadcast = params.get('broadcast') === '1' || params.get('transparent') === '1';
  const transparent = params.get('transparent') === '1';
  const autoplay = params.get('audio') === '1';
  const [muted, setMuted] = useState(!autoplay);
  const [full, setFull] = useState(false);
  const [idle, setIdle] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  useEffect(connectLive, []);
  const audioLevel = muted ? 0 : (snapshot?.settings.volume ?? defaults.volume);
  useEffect(() => {
    combatAudio.setLevel(audioLevel);
    return () => combatAudio.setLevel(0);
  }, [audioLevel]);
  useEffect(() => {
    if (muted) return;
    const unlock = () => void combatAudio.unlock().catch(() => {});
    if (autoplay) unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [muted, autoplay]);
  useEffect(() => {
    document.body.classList.toggle('transparent-page', transparent);
    return () => document.body.classList.remove('transparent-page');
  }, [transparent]);
  useEffect(() => {
    let timer: number;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), 2600);
    };
    const changed = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('pointermove', wake);
    wake();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('fullscreenchange', changed);
      window.removeEventListener('pointermove', wake);
    };
  }, []);
  async function toggleFull() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await screen.current?.requestFullscreen?.();
  }
  const mode =
    snapshot?.connection.status === 'online'
      ? 'LIVE'
      : snapshot?.connection.status === 'retrying' || snapshot?.connection.status === 'connecting'
        ? 'LIVE reconnecting'
        : snapshot?.settings.demo === false
          ? 'Local arena'
          : 'Simulation mode';
  return (
    <div
      className={`game-page ${broadcast ? 'broadcast' : ''} ${transparent ? 'transparent-stage' : ''} ${idle ? 'is-idle' : ''}`}
    >
      {!broadcast && <Navigation mode={mode} />}
      <main className="game-layout">
        <div className="center-column" ref={screen}>
          {!broadcast && (
            <div className="stage-heading">
              <span>
                <Bolt size={14} /> BATTLE FEED
              </span>
              <div>
                <button
                  className="icon-button"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                  onClick={() => {
                    if (muted) void combatAudio.unlock().catch(() => {});
                    setMuted(!muted);
                  }}
                >
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <button
                  className="icon-button"
                  aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
                  onClick={() => void toggleFull().catch(() => {})}
                >
                  {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                </button>
              </div>
            </div>
          )}
          <Stage snapshot={snapshot} muted={muted} status={status} broadcast={broadcast} />
          {!broadcast && (
            <div className="stage-foot">
              <span>
                <Zap size={11} /> REAL-TIME COMBAT
              </span>
              <span>
                {snapshot?.settings.width ?? 1080} × {snapshot?.settings.height ?? 1920}
              </span>
            </div>
          )}
        </div>
        {!broadcast && <Rails snapshot={snapshot} logs={snapshot?.feed ?? []} />}
      </main>
    </div>
  );
}
