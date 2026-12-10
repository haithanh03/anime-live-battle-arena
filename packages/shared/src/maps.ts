export const mapIds = ['moonblossom', 'forge', 'tide', 'frost', 'grid'] as const;
export type MapId = (typeof mapIds)[number];
export type MapSelection = MapId | 'rotate';

type Pad = { x: number; y: number; radius: number };
type Current = { centerY: number; halfWidth: number; direction: 1 | -1 };
type ArenaMap = {
  name: string;
  description: string;
  pads: readonly Pad[];
  currents?: readonly Current[];
  coast?: number;
};

export const arenaMaps: Record<MapId, ArenaMap> = {
  moonblossom: {
    name: 'Moonblossom Court',
    description: 'Two blossom seals deflect fighters on opposite diagonals.',
    pads: [
      { x: 206, y: 195, radius: 24 },
      { x: 474, y: 455, radius: 24 },
    ],
  },
  forge: {
    name: 'Cinder Forge',
    description: 'A bronze furnace plate splits the center lane and rebounds fighters.',
    pads: [{ x: 340, y: 325, radius: 43 }],
  },
  tide: {
    name: 'Tidal Ruins',
    description: 'Two tidal lanes carry fighters in opposite directions.',
    pads: [],
    currents: [
      { centerY: 191, halfWidth: 45, direction: 1 },
      { centerY: 459, halfWidth: 45, direction: -1 },
    ],
  },
  frost: {
    name: 'Glassfrost Lake',
    description: 'Open ice lets fighters glide farther after a dash or knockback.',
    pads: [],
    coast: 0.031,
  },
  grid: {
    name: 'Training Grid',
    description: 'Open floor with standard rebounds.',
    pads: [],
  },
};

export function mapForRound(selection: MapSelection, round: number): MapId {
  return selection === 'rotate' ? mapIds[Math.max(0, round - 1) % mapIds.length] : selection;
}
