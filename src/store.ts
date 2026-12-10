import { create } from 'zustand';
import type { Road } from './data';

export type View = 'hex' | 'points' | 'heat';
export type HexSize = 'auto' | 'fine' | 'std';
export interface Pin { lat: number; lon: number; label?: string }
export interface Fly { lon: number; lat: number; zoom: number; pitch?: number; nonce: number }

interface S {
  t: number; playing: boolean; speed: number; allDay: boolean;
  types: boolean[]; unlit: boolean; road: Road; view: View; days: boolean[]; wx: number; colorBy: 'count' | 'risk'; dayNight: boolean;
  pin: Pin | null; fly: Fly | null; panelOpen: boolean;
  layerOpacity: number; hexSize: HexSize; hexWant: 7 | 8 | 9; zoom: number; hex9: boolean; // hexWant: resolution the zoom asks for (auto mode); hex9: res-9 cells are ready
  set: (p: Partial<S>) => void;
  flyTo: (lon: number, lat: number, zoom: number, pitch?: number) => void;
  toggleDay: (d: number) => void;
}

// share-URL hash: #v=hex&m=all&t=22.5&d=1111111&w=0&c=count&p=lat,lon
function fromHash(): Partial<S> {
  const o: Partial<S> = {};
  try {
    const q = new URLSearchParams(location.hash.slice(1));
    const v = q.get('v'); if (v === 'hex' || v === 'points' || v === 'heat') o.view = v;
    const m = q.get('m'); // legacy single-mode links
    if (m === 'severe') o.types = [true, true, false, false, false]; else if (m === 'ped') o.types = [false, false, true, false, false];
    else if (m === 'bike') o.types = [false, false, false, true, false]; else if (m === 'night') o.unlit = true;
    const ty = q.get('ty'); if (ty && /^[01]{5}$/.test(ty) && ty.includes('1')) o.types = ty.split('').map((x) => x === '1');
    if (q.get('u') === '1') o.unlit = true;
    const r = q.get('r'); if (r === 'hwy' || r === 'other') o.road = r;
    const t = parseFloat(q.get('t') || ''); if (t >= 0 && t < 24) o.t = t;
    const d = q.get('d'); if (d && /^[01]{7}$/.test(d) && d.includes('1')) o.days = d.split('').map((x) => x === '1');
    const w = parseInt(q.get('w') || ''); if (w >= 0 && w <= 5) o.wx = w;
    const c = q.get('c'); if (c === 'risk') o.colorBy = 'risk';
    const lo = parseInt(q.get('o') || ''); if (lo >= 0 && lo <= 100) o.layerOpacity = lo;
    const hs = q.get('hs'); if (hs === 'fine' || hs === 'std') o.hexSize = hs;
    const p = (q.get('p') || '').split(',').map(parseFloat);
    if (p.length === 2 && isFinite(p[0]) && isFinite(p[1])) o.pin = { lat: p[0], lon: p[1] };
  } catch { /* ignore */ }
  return o;
}

export const useStore = create<S>((set, get) => ({
  t: 16, playing: false, speed: 1, allDay: false,
  types: [true, true, true, true, true], unlit: false, road: 'all', view: 'points', days: new Array(7).fill(true), wx: 0, colorBy: 'count', dayNight: true,
  pin: null, fly: null, panelOpen: false, layerOpacity: 100, hexSize: 'auto', hexWant: 8, zoom: 9.7, hex9: false,
  ...fromHash(),
  set: (p) => set(p),
  flyTo: (lon, lat, zoom, pitch) => set({ fly: { lon, lat, zoom, pitch, nonce: Date.now() } }),
  toggleDay: (d) => {
    const days = get().days.slice();
    const all = days.every(Boolean);
    if (all) { days.fill(false); days[d] = true; }
    else { days[d] = !days[d]; if (!days.some(Boolean)) days.fill(true); }
    set({ days });
  },
}));

let timer: number | undefined;
useStore.subscribe((s) => {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    const q = new URLSearchParams();
    q.set('v', s.view); if (!s.types.every(Boolean)) q.set('ty', s.types.map((x) => (x ? 1 : 0)).join('')); if (s.unlit) q.set('u', '1'); q.set('t', s.t.toFixed(2)); q.set('d', s.days.map((x) => (x ? 1 : 0)).join(''));
    q.set('w', String(s.wx)); q.set('c', s.colorBy);
    if (s.road !== 'all') q.set('r', s.road);
    if (s.layerOpacity < 100) q.set('o', String(s.layerOpacity));
    if (s.hexSize !== 'auto') q.set('hs', s.hexSize);
    if (s.pin) q.set('p', `${s.pin.lat.toFixed(5)},${s.pin.lon.toFixed(5)}`);
    try { history.replaceState(null, '', '#' + q.toString()); } catch { /* ignore */ }
  }, 500);
});
