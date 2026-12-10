import { Flower2, Flame, Swords } from 'lucide-react';
import { arenaSize } from '../../../packages/shared/src/index';
import { arenaMaps, type MapId } from '../../../packages/shared/src/maps';

export function Terrain({ id }: { id: MapId }) {
  const terrain = arenaMaps[id];
  return (
    <div className="arena-floor" data-terrain={id} aria-hidden="true">
      {id === 'grid' ? (
        <>
          <div className="arena-mark">
            <Swords />
            <span />
          </div>
          <i />
          <i />
          <i />
          <i />
        </>
      ) : (
        <div className="terrain-paint" />
      )}
      {terrain.pads.map(({ x, y, radius }) => (
        <span
          className="terrain-pad"
          key={x}
          style={{
            left: `${(100 * x) / arenaSize.width}%`,
            top: `${(100 * y) / arenaSize.height}%`,
            width: `${(200 * radius) / arenaSize.width}%`,
            height: `${(200 * radius) / arenaSize.height}%`,
          }}
        >
          {id === 'forge' ? <Flame /> : <Flower2 />}
        </span>
      ))}
      {terrain.currents?.map((lane) => (
        <div
          className="terrain-current"
          key={lane.centerY}
          data-direction={lane.direction}
          style={{
            top: `${(100 * (lane.centerY - lane.halfWidth)) / arenaSize.height}%`,
            height: `${(200 * lane.halfWidth) / arenaSize.height}%`,
          }}
        >
          <span>› › › › › › › ›</span>
        </div>
      ))}
    </div>
  );
}
