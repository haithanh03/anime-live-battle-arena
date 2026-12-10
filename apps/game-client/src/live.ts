import { create } from 'zustand';
import { io } from 'socket.io-client';
import type { Effect, Frame, Snapshot } from '../../../packages/shared/src/index';

const store = create<{ status: 'connecting' | 'online' | 'retrying'; snapshot?: Snapshot }>(() => ({
  status: 'connecting',
}));
export const useLive = store;
export let latest: Frame | undefined;
let arrival = 0;
let revision = -1;
export const latestAt = () => arrival;
const effects = new Set<(effect: Effect) => void>();
export const listenEffects = (listener: (effect: Effect) => void) => {
  effects.add(listener);
  return () => {
    effects.delete(listener);
  };
};
let active = 0;
const socket = io({
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 500,
  reconnectionDelayMax: 5000,
  transports: ['websocket', 'polling'],
});
function frame(next: Frame) {
  if (next.revision < revision) return;
  latest = next;
  arrival = performance.now();
  revision = next.revision;
}
socket.on('connect', () => {
  revision = -1;
  store.setState({ status: 'online' });
});
socket.on('disconnect', () => store.setState({ status: 'retrying' }));
socket.on('connect_error', () => store.setState({ status: 'retrying' }));
socket.on('game:snapshot', (snapshot: Snapshot) => {
  frame(snapshot);
  store.setState({ snapshot });
});
socket.on('game:frame', frame);
socket.on('game:effect', (effect: Effect) => {
  for (const listener of effects) listener(effect);
  window.dispatchEvent(new CustomEvent('arena:effect', { detail: effect }));
});
export function connectLive() {
  if (!active++) socket.connect();
  return () => {
    if (!--active) socket.disconnect();
  };
}
