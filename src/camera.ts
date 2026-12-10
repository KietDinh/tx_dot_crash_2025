import { create } from 'zustand';

export const DEFAULT_PITCH = 58;
export const MAX_PITCH = 80;
/** A camera command for MapView: set bearing/pitch (ms = 0 means instantly), or reset the whole view. */
export interface CamCmd { nonce: number; kind: 'set' | 'reset'; bearing?: number; pitch?: number; ms: number }

interface Cam {
  bearing: number; pitch: number; rotateMode: boolean; used: boolean; cmd: CamCmd | null;
  set: (p: Partial<Pick<Cam, 'bearing' | 'pitch' | 'rotateMode' | 'used'>>) => void;
  send: (c: Omit<CamCmd, 'nonce'>) => void;
}

// Kept apart from the main store so a bearing change re-renders only the rotate widget, never the filter panel or data layers.
export const useCam = create<Cam>((set) => ({
  bearing: 0, pitch: DEFAULT_PITCH, rotateMode: false, used: false, cmd: null,
  set: (p) => set(p),
  send: (c) => set({ cmd: { ...c, nonce: Date.now() + Math.random() } }),
}));

export const normBearing = (b: number) => ((((b + 180) % 360) + 360) % 360) - 180;
