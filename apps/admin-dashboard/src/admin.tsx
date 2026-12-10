import { titanSkills } from '../../../packages/shared/src/raid';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  CirclePlay,
  FlaskConical,
  Gift,
  ListOrdered,
  Map as MapIcon,
  Pause,
  Plug,
  Radio,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Swords,
  WandSparkles,
} from 'lucide-react';
import { characters, fighterSettings, gifts } from '../../../packages/game-config/src/index';
import {
  teams,
  type GiftMapping,
  type Settings,
  type Snapshot,
  type Team,
} from '../../../packages/shared/src/index';
import { Navigation } from '../../game-client/src/navigation';
import { FighterPortrait } from '../../game-client/src/roster-art';
import { connectLive, useLive } from '../../game-client/src/live';

import { Terrain } from '../../game-client/src/terrain';
import { arenaMaps, mapIds } from '../../../packages/shared/src/maps';

type AdminData = {
  settings: Settings;
  snapshot: Snapshot;
  logs: { at: number; eventId: string; status: string; source: string; type: string }[];
  presets: string[];
  relayConfigured: boolean;
};
type Post = (route: string, body: unknown) => Promise<void>;
const tabs = [
  ['simulation', 'Simulator', FlaskConical],
  ['match', 'Match settings', Settings2],
  ['fighters', 'Fighters', Swords],
  ['gifts', 'Gift mappings', Gift],
  ['operations', 'Event logs', ListOrdered],
] as const;
type Tab = (typeof tabs)[number][0];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="admin-field">
      <span>{label}</span>
      {children}
    </label>
  );
}
function Num({
  label,
  value,
  change,
  min = 0,
  max = 100,
  step = 1,
}: {
  label: string;
  value: number;
  change: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => change(event.currentTarget.valueAsNumber)}
      />
    </Field>
  );
}
function Toggle({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <label className="admin-toggle">
      <input type="checkbox" checked={value} onChange={(event) => change(event.target.checked)} />{' '}
      {label}
    </label>
  );
}
function Panel({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="admin-panel">
      <h2>
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}
function Simulator({ post, draft, snapshot }: { post: Post; draft: Settings; snapshot?: Snapshot }) {
  const [viewer, setViewer] = useState('Skyline');
  const [team, setTeam] = useState<Team>('a');
  const [selectedGift, setGift] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [likes, setLikes] = useState(50);
  const [comment, setComment] = useState('!cheer');
  const [manual, setManual] = useState<Team>('a');
  const [ability, setAbility] = useState('');
  const preset = { userId: viewer, username: viewer };
  const catalog = snapshot?.gifts.length ? snapshot.gifts : gifts;
  const gift = catalog.find((item) => item.id === selectedGift) ?? catalog[0];
  const liveRaid = Boolean(snapshot?.raid);
  const skills =
    liveRaid && manual === 'b'
      ? Object.entries(titanSkills).map(([id, skill]) => ({ id, ...skill }))
      : characters[draft.fighters[manual].characterId].abilities;
  const selectedSkill = skills.find((item) => item.id === ability) ?? skills[0];
  const makeGift = (overrides: Record<string, unknown> = {}) => ({
    ...preset,
    eventType: 'gift',
    giftId: gift.id,
    giftName: gift.name,
    repeatCount: quantity,
    diamondCount: 1,
    ...overrides,
  });
  const join = (id = viewer, side = team) => ({
    userId: id,
    username: id,
    eventType: 'comment',
    comment: side === 'a' ? '!team1' : '!team2',
  });
  const send = (payload: unknown) => void post('simulate', payload);
  return (
    <div className="admin-grid">
      <Panel title="Mock LIVE events" icon={<FlaskConical size={19} />}>
        <p>Events from this panel are labeled as simulation in the arena.</p>
        <div className="fields">
          <Field label="Viewer">
            <input
              list="demo-viewers"
              value={viewer}
              maxLength={100}
              onChange={(event) => setViewer(event.target.value)}
            />
            <datalist id="demo-viewers">
              {['Skyline', 'NeonFox', 'MoonRider', 'EmberSoul', 'Guest'].map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>
          <Field label="Team">
            <select value={team} onChange={(event) => setTeam(event.target.value as Team)}>
              {teams.map((t) => (
                <option key={t} value={t}>
                  Team{' '}
                  {liveRaid && t === 'b'
                    ? 'Eclipse Titan'
                    : characters[draft.fighters[t].characterId].name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Gift">
            <select aria-label="Gift" value={gift.id} onChange={(event) => setGift(event.target.value)}>
              {catalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
          <Num label="Gift quantity" value={quantity} change={setQuantity} min={1} max={1000} />
        </div>
        <div className="button-row">
          <button onClick={() => send(join())}>Assign team</button>
          <button className="primary" onClick={() => send([join(), makeGift()])}>
            <Gift size={15} /> Send gift
          </button>
        </div>
        <div className="button-row">
          <button
            onClick={() => {
              const id = crypto.randomUUID();
              send([join(), makeGift({ eventId: id }), makeGift({ eventId: id })]);
            }}
          >
            Duplicate event
          </button>
          <button
            onClick={() => {
              const streakId = crypto.randomUUID();
              send([
                join(),
                makeGift({ streakId, repeatEnd: false, repeatCount: 1 }),
                makeGift({ streakId, eventType: 'gift_streak' }),
              ]);
            }}
          >
            Gift streak
          </button>
          <button
            onClick={() => {
              const id = `${viewer.slice(0, 90)}-burst`;
              send([
                join(),
                join(id, team === 'a' ? 'b' : 'a'),
                makeGift(),
                makeGift({ userId: id, username: id }),
              ]);
            }}
          >
            Simultaneous gifts
          </button>
        </div>
      </Panel>
      <Panel title="Community events" icon={<Activity size={19} />}>
        <div className="fields">
          <Num label="Likes" value={likes} change={setLikes} min={1} max={500} />
          <Field label="Chat message">
            <input
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={300}
            />
          </Field>
        </div>
        <div className="button-row">
          <button onClick={() => send([join(), { ...preset, eventType: 'like', likeCount: likes }])}>
            Send likes
          </button>
          <button onClick={() => send({ ...preset, eventType: 'comment', comment })}>
            Send comment
          </button>
        </div>
        <div className="button-row">
          {(['follow', 'share', 'join', 'disconnected', 'connected'] as const).map((eventType) => (
            <button key={eventType} onClick={() => send({ ...preset, eventType })}>
              {
                {
                  follow: 'Follow',
                  share: 'Share',
                  join: 'Viewer joined',
                  disconnected: 'Connection lost',
                  connected: 'Reconnect',
                }[eventType]
              }
            </button>
          ))}
        </div>
      </Panel>
      <Panel title="Trigger an ability" icon={<WandSparkles size={19} />}>
        <div className="fields">
          <Field label="Fighter">
            <select
              value={manual}
              onChange={(event) => {
                setManual(event.target.value as Team);
                setAbility('');
              }}
            >
              {teams.map((t) => (
                <option key={t} value={t}>
                  {liveRaid && t === 'b'
                    ? 'Eclipse Titan'
                    : characters[draft.fighters[t].characterId].name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ability">
            <select value={selectedSkill.id} onChange={(event) => setAbility(event.target.value)}>
              {skills.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p>{selectedSkill.description}</p>
        <button
          className="primary"
          onClick={() =>
            void post('command', { action: 'ability', team: manual, ability: selectedSkill.id })
          }
        >
          Trigger ability
        </button>
        <p>Use keys 1–8 for Team 1 and Shift+1–8 for Team 2 while focused on the control room.</p>
      </Panel>
      <Panel title="Pending abilities" icon={<ListOrdered size={19} />}>
        {snapshot?.queue.length ? (
          <ul className="queue-rows">
            {snapshot.queue.map((item) => (
              <li key={item.id}>
                <b>
                  {item.ability} ×{item.count}
                </b>
                <span>
                  {item.sender} · {item.team.toUpperCase()} · priority {item.priority}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>The ability queue is empty.</p>
        )}
      </Panel>
    </div>
  );
}
function MatchSettings({ draft, set }: { draft: Settings; set: (next: Settings) => void }) {
  const selectedMap = draft.arenaMap ?? 'rotate';
  const patch = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    set({ ...draft, [key]: value });
  return (
    <div className="admin-grid">
      <Panel title="Battle mode" icon={<Swords size={19} />}>
        <Field label="Battle mode">
          <select
            value={draft.battleMode ?? 'duel'}
            onChange={(event) => patch('battleMode', event.target.value as Settings['battleMode'])}
          >
            <option value="duel">Duel</option>
            <option value="raid">Boss raid</option>
          </select>
        </Field>
        {draft.battleMode === 'raid' && (
          <>
            <p>
              {characters[draft.fighters.a.characterId].name} leads the party. Select allies or leave all
              unchecked for a solo raid. Each hero has their own HP. Eclipse Titan uses four dedicated
              area attacks.
            </p>
            {Object.values(characters)
              .filter((c) => c.id !== draft.fighters.a.characterId)
              .map((c) => (
                <Toggle
                  key={c.id}
                  label={c.name}
                  value={draft.raidAllies.includes(c.id)}
                  change={(checked) =>
                    patch(
                      'raidAllies',
                      checked
                        ? [...draft.raidAllies.filter((id) => id !== draft.fighters.a.characterId), c.id]
                        : draft.raidAllies.filter((id) => id !== c.id),
                    )
                  }
                />
              ))}
          </>
        )}
      </Panel>
      <Panel title="Arena map" icon={<MapIcon size={19} />}>
        <div className="map-options" role="radiogroup" aria-label="Arena map">
          <label className="map-rotate">
            <input
              type="radio"
              name="arena-map"
              checked={selectedMap === 'rotate'}
              onChange={() => patch('arenaMap', 'rotate')}
            />
            Rotate maps each round
          </label>
          {mapIds.map((id) => (
            <label className="map-option" key={id}>
              <span className="map-thumbnail">
                <Terrain id={id} />
              </span>
              <span>
                <input
                  type="radio"
                  name="arena-map"
                  checked={selectedMap === id}
                  onChange={() => patch('arenaMap', id)}
                />{' '}
                {arenaMaps[id].name}
              </span>
            </label>
          ))}
        </div>
        <p>
          {selectedMap === 'rotate'
            ? 'Cycles through all five arenas.'
            : arenaMaps[selectedMap].description}{' '}
          Saved map changes apply at the start of the next round.
        </p>
      </Panel>
      <Panel title="Match rules" icon={<Swords size={19} />}>
        <div className="fields">
          <Num
            label="Round length (s)"
            value={draft.duration}
            change={(v) => patch('duration', v)}
            min={5}
            max={3600}
          />
          <Num
            label="Intermission (s)"
            value={draft.intermission}
            change={(v) => patch('intermission', v)}
            min={1}
            max={300}
          />
          <Num
            label="Max damage boost"
            value={draft.maxDamageBonus}
            change={(v) => patch('maxDamageBonus', v)}
            max={2}
            step={0.05}
          />
          <Num
            label="Team switch cooldown (s)"
            value={draft.switchCooldown}
            change={(v) => patch('switchCooldown', v)}
            max={3600}
          />
          <Num
            label="Awakening energy threshold"
            value={draft.energyThreshold}
            change={(v) => patch('energyThreshold', v)}
            min={10}
            max={10000}
          />
          <Field label="Gifts without a team">
            <select
              value={draft.fallback}
              onChange={(event) => patch('fallback', event.target.value as Settings['fallback'])}
            >
              <option value="ignore">Skip combat effects</option>
              <option value="balance">Assign a team</option>
            </select>
          </Field>
        </div>
        <Toggle label="Run automated demo events" value={draft.demo} change={(v) => patch('demo', v)} />
      </Panel>
      <Panel title="Community support" icon={<Activity size={19} />}>
        <div className="fields">
          <Field label="Cheer command">
            <input
              value={draft.community.cheerCommand}
              onChange={(event) =>
                patch('community', { ...draft.community, cheerCommand: event.target.value })
              }
            />
          </Field>
          <Num
            label="Cheer energy"
            value={draft.community.cheerEnergy}
            change={(v) => patch('community', { ...draft.community, cheerEnergy: v })}
            max={500}
          />
          <Num
            label="Like energy per event"
            value={draft.community.likeEnergyLimit}
            change={(v) => patch('community', { ...draft.community, likeEnergyLimit: v })}
            max={500}
          />
          <Num
            label="Like cooldown (ms)"
            value={draft.community.likeCooldownMs}
            change={(v) => patch('community', { ...draft.community, likeCooldownMs: v })}
            min={200}
            max={30000}
          />
          <Num
            label="Follow energy"
            value={draft.community.followEnergy}
            change={(v) => patch('community', { ...draft.community, followEnergy: v })}
            max={500}
          />
          <Num
            label="Share energy"
            value={draft.community.shareEnergy}
            change={(v) => patch('community', { ...draft.community, shareEnergy: v })}
            max={500}
          />
        </div>
      </Panel>
      <Panel title="Stream presentation" icon={<SlidersHorizontal size={19} />}>
        <div className="fields">
          <Num
            label="Capture width"
            value={draft.width}
            change={(v) => patch('width', v)}
            min={180}
            max={2160}
          />
          <Num
            label="Capture height"
            value={draft.height}
            change={(v) => patch('height', v)}
            min={320}
            max={3840}
          />
          <Num
            label="Bottom safe area (%)"
            value={draft.safeBottom}
            change={(v) => patch('safeBottom', v)}
            max={18}
          />
          <Num
            label="Right safe area (%)"
            value={draft.safeRight}
            change={(v) => patch('safeRight', v)}
            max={18}
          />
          <Num
            label="Audio volume (0–1)"
            value={draft.volume}
            change={(v) => patch('volume', v)}
            max={1}
            step={0.05}
          />
          <Num
            label="VFX intensity (0–1)"
            value={draft.vfx}
            change={(v) => patch('vfx', v)}
            max={1}
            step={0.05}
          />
        </div>
        <Toggle
          label="Reduce flashing and camera shake"
          value={draft.reducedFlash}
          change={(v) => patch('reducedFlash', v)}
        />
        <Toggle
          label="Hide viewer usernames"
          value={draft.anonymous}
          change={(v) => patch('anonymous', v)}
        />
        <Toggle
          label="Show supporter avatars"
          value={draft.avatars}
          change={(v) => patch('avatars', v)}
        />
      </Panel>
    </div>
  );
}
function Fighters({ draft, set }: { draft: Settings; set: (next: Settings) => void }) {
  return (
    <div className="admin-grid">
      <div className="roster-panel">
        <Panel title="Fighter roster" icon={<Swords size={19} />}>
          <p>Pick a fighter for each team. Saving a new matchup starts a new round.</p>
          <div className="roster-cards">
            {Object.values(characters).map((character) => (
              <article className="roster-card" key={character.id}>
                <div className="roster-card-info">
                  <FighterPortrait character={character} />
                  <div>
                    <h3>{character.name}</h3>
                    <span>{character.title}</span>
                  </div>
                </div>
                <div className="roster-actions">
                  {teams.map((team, index) => (
                    <button
                      key={team}
                      className={team === 'a' ? 'teal' : 'amber'}
                      aria-label={`Pick ${character.name} for Team ${index + 1}`}
                      aria-pressed={draft.fighters[team].characterId === character.id}
                      onClick={() => {
                        if (draft.fighters[team].characterId === character.id) return;
                        set({
                          ...draft,
                          fighters: { ...draft.fighters, [team]: fighterSettings(character) },
                        });
                      }}
                    >
                      Team {index + 1}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </Panel>
      </div>
      {teams.map((team) => {
        const fighter = draft.fighters[team],
          character = characters[fighter.characterId];
        const patch = (next: Partial<typeof fighter>) =>
          set({ ...draft, fighters: { ...draft.fighters, [team]: { ...fighter, ...next } } });
        return (
          <Panel
            key={team}
            title={`Team ${team === 'a' ? '1' : '2'} · ${character.name}`}
            icon={<Swords size={19} />}
          >
            <p>
              {character.title} · {character.passive.name} passive
            </p>
            <div className="fields">
              <Num
                label="Starting HP"
                value={fighter.health}
                change={(v) => patch({ health: v })}
                min={1}
                max={100000}
              />
              <Num
                label="Base damage"
                value={fighter.damage}
                change={(v) => patch({ damage: v })}
                min={1}
                max={500}
                step={0.5}
              />
              <Num
                label="Auto attack interval (s)"
                value={fighter.attackEvery}
                change={(v) => patch({ attackEvery: v })}
                min={0.15}
                max={30}
                step={0.05}
              />
              <Num
                label="Awakening damage boost"
                value={fighter.transformationDamage}
                change={(v) => patch({ transformationDamage: v })}
                max={2}
                step={0.05}
              />
              <Num
                label="Awakening speed boost"
                value={fighter.transformationSpeed}
                change={(v) => patch({ transformationSpeed: v })}
                max={2}
                step={0.05}
              />
              <Num
                label="Awakening duration (0 for round-long)"
                value={fighter.transformationDuration}
                change={(v) => patch({ transformationDuration: v })}
                max={300}
              />
            </div>
            <div className="ability-config">
              {character.abilities.map((item) => (
                <div key={item.id}>
                  <div className="ability-description">
                    <Toggle
                      label={item.name}
                      value={fighter.enabledAbilities.includes(item.id)}
                      change={(enabled) =>
                        patch({
                          enabledAbilities: enabled
                            ? [...fighter.enabledAbilities, item.id]
                            : fighter.enabledAbilities.filter((id) => id !== item.id),
                        })
                      }
                    />
                    {item.description !== item.name && <p>{item.description}</p>}
                  </div>
                  <Num
                    label="Cooldown (s)"
                    value={fighter.cooldowns[item.id] ?? item.cooldown}
                    change={(v) => patch({ cooldowns: { ...fighter.cooldowns, [item.id]: v } })}
                    step={0.05}
                    max={120}
                  />
                </div>
              ))}
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
function GiftMappings({ draft, set }: { draft: Settings; set: (next: Settings) => void }) {
  const [index, choose] = useState(0);
  const mapping = draft.mappings[index];
  const patch = (next: Partial<GiftMapping>) =>
    set({
      ...draft,
      mappings: draft.mappings.map((item, i) => (i === index ? { ...item, ...next } : item)),
    });
  return (
    <Panel title="Gift catalog" icon={<Gift size={19} />}>
      <p>Match the catalog IDs supplied by your LIVE relay. Leave the ID empty to match by gift name.</p>
      {mapping && (
        <Field label="Mapping">
          <select value={index} onChange={(event) => choose(Number(event.target.value))}>
            {draft.mappings.map((item, i) => (
              <option key={i} value={i}>
                {item.giftName} · {characters[item.characterId].name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {mapping && (
        <>
          <div className="fields gift-fields">
            <Field label="Gift ID">
              <input
                value={mapping.giftId ?? ''}
                onChange={(event) => patch({ giftId: event.target.value || undefined })}
              />
            </Field>
            <Field label="Gift name">
              <input
                value={mapping.giftName}
                onChange={(event) => patch({ giftName: event.target.value })}
              />
            </Field>
            <Field label="Character">
              <select
                value={mapping.characterId}
                onChange={(event) =>
                  patch({
                    characterId: event.target.value,
                    abilityId: characters[event.target.value].giftAbilities.normal,
                  })
                }
              >
                {Object.values(characters).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ability">
              <select
                value={mapping.abilityId}
                onChange={(event) => patch({ abilityId: event.target.value })}
              >
                {characters[mapping.characterId].abilities.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
            <Num
              label="Damage multiplier"
              value={mapping.damageMultiplier}
              change={(v) => patch({ damageMultiplier: v })}
              max={5}
              step={0.1}
            />
            <Num
              label="Healing amount"
              value={mapping.healingAmount}
              change={(v) => patch({ healingAmount: v })}
              max={1000}
            />
            <Num
              label="Buff duration (s)"
              value={mapping.buffDuration}
              change={(v) => patch({ buffDuration: v })}
              max={120}
            />
            <Num
              label="Mapping cooldown (s)"
              value={mapping.cooldown}
              change={(v) => patch({ cooldown: v })}
              max={120}
              step={0.1}
            />
            <Num
              label="Animation priority"
              value={mapping.animationPriority}
              change={(v) => patch({ animationPriority: v })}
              min={1}
              max={5}
            />
            <Num
              label="Maximum stack"
              value={mapping.maximumStack}
              change={(v) => patch({ maximumStack: v })}
              min={1}
              max={100}
            />
            <Field label="Sound effect">
              <select
                value={mapping.soundEffect ?? ''}
                onChange={(event) => patch({ soundEffect: event.target.value || undefined })}
              >
                <option value="">Default</option>
                <option value="impact">Impact</option>
                <option value="awaken">Awaken</option>
              </select>
            </Field>
          </div>
          <Toggle label="Enable mapping" value={mapping.enabled} change={(v) => patch({ enabled: v })} />
        </>
      )}
      <div className="button-row">
        <button
          onClick={() => {
            const template = draft.mappings[0] ?? {
              characterId: 'rook',
              abilityId: 'punch',
              damageMultiplier: 1,
              healingAmount: 0,
              buffDuration: 0,
              cooldown: 0,
              animationPriority: 1,
              maximumStack: 1,
              enabled: true,
            };
            choose(draft.mappings.length);
            set({
              ...draft,
              mappings: [...draft.mappings, { ...template, giftId: undefined, giftName: 'New gift' }],
            });
          }}
        >
          Add mapping
        </button>
        {mapping && (
          <button
            onClick={() => {
              choose(Math.max(0, index - 1));
              set({ ...draft, mappings: draft.mappings.filter((_, i) => i !== index) });
            }}
          >
            Remove mapping
          </button>
        )}
      </div>
    </Panel>
  );
}

export function Admin() {
  const [authToken, setToken] = useState(() => sessionStorage.getItem('arena-admin') ?? '');
  const [tokenField, setTokenField] = useState('');
  const [data, setData] = useState<AdminData>();
  const [draft, setDraft] = useState<Settings>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [locked, setLocked] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>('simulation');
  const [username, setUsername] = useState('');
  const [preset, setPreset] = useState('');
  const live = useLive();
  useEffect(connectLive, []);
  const request = useCallback(
    async (route: string, body?: unknown) => {
      const response = await fetch(`/api/admin${route ? `/${route}` : ''}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const content = await response.json();
      if (!response.ok) {
        if (response.status === 401) setLocked(true);
        throw new Error(content.message || 'Request failed');
      }
      return content;
    },
    [authToken],
  );
  const refresh = useCallback(
    async (overwrite = false) => {
      const latest = (await request('')) as AdminData;
      setLocked(false);
      setData(latest);
      setDraft((existing) => (overwrite || !existing ? latest.settings : existing));
    },
    [request],
  );
  useEffect(() => {
    void refresh().catch((error) => setError(error.message));
    const timer = window.setInterval(() => void refresh().catch(() => {}), 2200);
    return () => window.clearInterval(timer);
  }, [refresh]);
  const post = useCallback<Post>(
    async (route, body) => {
      try {
        setError('');
        setNotice('');
        const result = await request(route, body);
        const overwrite =
          route === 'config' ||
          (route === 'command' && (body as { action: string }).action === 'load-preset');
        await refresh(overwrite);
        if (overwrite) setDirty(false);
        setNotice(
          result.result
            ? result.result.join(' · ')
            : route === 'config'
              ? 'Settings saved'
              : 'Command accepted',
        );
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error));
      }
    },
    [request, refresh],
  );
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        !draft ||
        locked ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        !(event.target instanceof HTMLElement) ||
        ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(event.target.tagName) ||
        event.target.isContentEditable
      )
        return;
      if (!/^Digit[1-8]$/.test(event.code)) return;
      const team = event.shiftKey ? 'b' : 'a';
      const ability =
        characters[draft.fighters[team].characterId].abilities[Number(event.code.at(-1)) - 1];
      if (ability) {
        event.preventDefault();
        void post('command', { action: 'ability', team, ability: ability.id });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [draft, locked, post]);
  const snap = live.snapshot ? { ...live.snapshot, queue: data?.snapshot.queue ?? [] } : data?.snapshot;
  const update = (next: Settings) => {
    setDirty(true);
    setDraft(next);
  };
  const command = (action: string, extra: Record<string, string> = {}) =>
    void post('command', { action, ...extra });
  return (
    <div className="admin-page">
      <Navigation admin mode="Control room" />
      <main className="admin-main">
        <div className="admin-title">
          <div>
            <span className="eyebrow">
              <Settings2 size={15} /> STREAM OPERATIONS
            </span>
            <h1>Control room</h1>
          </div>
          <a className="button" href="/game?broadcast=1" target="_blank" rel="noreferrer">
            <Radio size={16} /> Open capture view
          </a>
        </div>
        {error && (
          <div className="admin-alert error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="admin-alert" role="status">
            {notice}
          </div>
        )}
        {locked ? (
          <Panel title="Admin authentication" icon={<Plug size={19} />}>
            <form
              className="button-row"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                sessionStorage.setItem('arena-admin', tokenField);
                setToken(tokenField);
                setError('');
              }}
            >
              <input
                aria-label="Admin access token"
                type="password"
                value={tokenField}
                onChange={(event) => setTokenField(event.target.value)}
              />
              <button className="primary">Unlock control room</button>
            </form>
          </Panel>
        ) : draft && data ? (
          <>
            <div className="admin-grid top-controls">
              <Panel title="Game controls" icon={<Swords size={19} />}>
                <p>
                  Round {snap?.round ?? 0} ·{' '}
                  {snap?.paused ? 'Paused' : snap?.phase.replaceAll('_', ' ').toLowerCase()} ·{' '}
                  {snap?.seconds ?? 0}s remaining
                </p>
                <div className="button-row">
                  <button onClick={() => command(snap?.paused ? 'resume' : 'start')}>
                    <CirclePlay size={15} />
                    {snap?.paused ? 'Resume' : 'Start'}
                  </button>
                  <button onClick={() => command('pause')}>
                    <Pause size={15} /> Pause
                  </button>
                  <button onClick={() => command('restart')}>
                    <RotateCcw size={15} /> Restart round
                  </button>
                </div>
              </Panel>
              <Panel title="TikTok LIVE connection" icon={<Plug size={19} />}>
                <p>
                  {snap?.connection.status ?? 'offline'}
                  {snap?.connection.detail ? ` · ${snap.connection.detail}` : ''}
                  {!data.relayConfigured
                    ? ' · Authorized relay environment variables are required.'
                    : ''}
                </p>
                <form
                  className="button-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    command('connect', { username });
                  }}
                >
                  <input
                    aria-label="TikTok username"
                    placeholder="@username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    required
                  />
                  <button type="submit">Connect</button>
                  <button type="button" onClick={() => command('disconnect')}>
                    Disconnect
                  </button>
                </form>
              </Panel>
            </div>
            <nav className="admin-tabs" aria-label="Control room sections">
              {tabs.map(([id, label, Icon]) => (
                <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </nav>
            {tab === 'simulation' && <Simulator post={post} draft={draft} snapshot={snap} />}
            {tab === 'match' && <MatchSettings draft={draft} set={update} />}
            {tab === 'fighters' && <Fighters draft={draft} set={update} />}
            {tab === 'gifts' && <GiftMappings draft={draft} set={update} />}
            {tab === 'operations' && (
              <Panel title="Event log" icon={<Activity size={19} />}>
                <button
                  onClick={() => {
                    if (confirm('Reset both leaderboards and cumulative win and damage totals?'))
                      command('reset-leaderboard');
                  }}
                >
                  Reset leaderboard
                </button>
                <div className="event-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>Source</th>
                        <th>Event</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.logs.map((item) => (
                        <tr key={`${item.source}-${item.eventId}`}>
                          <td>{new Date(item.at).toLocaleTimeString()}</td>
                          <td>{item.source}</td>
                          <td>{item.type}</td>
                          <td>{item.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}
            <div className="admin-bottom">
              <button className="primary" disabled={!dirty} onClick={() => void post('config', draft)}>
                <Save size={16} /> Save configuration
              </button>
              <div className="button-row">
                <input
                  aria-label="Preset name"
                  placeholder="Preset name"
                  value={preset}
                  onChange={(event) => setPreset(event.target.value)}
                />
                <button
                  disabled={!preset.trim() || dirty}
                  onClick={() => command('save-preset', { name: preset })}
                >
                  Save preset
                </button>
                {data.presets.length > 0 && (
                  <select
                    value=""
                    aria-label="Load preset"
                    onChange={(event) => command('load-preset', { name: event.target.value })}
                  >
                    <option value="" disabled>
                      Load preset
                    </option>
                    {data.presets.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </>
        ) : (
          <p>Connecting to the arena…</p>
        )}
      </main>
    </div>
  );
}
