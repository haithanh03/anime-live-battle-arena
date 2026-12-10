import { Settings2, Swords } from 'lucide-react';

export function Brand() {
  return (
    <a className="brand" href="/game">
      <span className="brand-icon">
        <Swords size={20} />
      </span>
      <span>
        <strong>ANIME LIVE</strong>
        <small>BATTLE ARENA</small>
      </span>
    </a>
  );
}
export function Navigation({ admin = false, mode = 'Simulation' }: { admin?: boolean; mode?: string }) {
  return (
    <header className="topbar">
      <div className="nav-inner">
        <Brand />
        <nav aria-label="Main navigation">
          <a className={!admin ? 'selected' : ''} href="/game">
            <Swords size={15} /> Arena
          </a>
          <a className={admin ? 'selected' : ''} href="/admin">
            <Settings2 size={15} /> Control room
          </a>
        </nav>
        <span className={`nav-status ${mode === 'LIVE' ? 'live-mode' : ''}`}>
          <i />
          {mode}
        </span>
      </div>
    </header>
  );
}
