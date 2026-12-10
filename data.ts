import { cellToParent, latLngToCell } from 'h3-js';
export const DOW = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
export const DOW_LONG = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];
export const DOW2 = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export const FLAG_PED = 1, FLAG_BIKE = 2, FLAG_UNLIT = 4;

// weather codes: 0 other/unknown, 1 clear, 2 cloudy, 3 rain (incl. sleet/hail), 4 fog
export type Road = 'all' | 'hwy' | 'other';
/** Highway group: interstate, US & state highways, tollways, toll bridges. Everything else (incl. farm-to-market) is 'other'. */
export const isHwyClass = (rc: number) => rc === 1 || rc === 2 || rc === 6 || rc === 8;
export const ROADS: { id: Road; label: string }[] = [
  { id: 'all', label: 'Both' },
  { id: 'hwy', label: 'Freeways, highways & tollways' },
  { id: 'other', label: 'Other roads' },
];
export const ROAD_PHRASE: Record<Road, string> = { all: '', hwy: 'on freeways, highways and tollways', other: 'on other roads' };

export type HexRes = 7 | 8 | 9;
export interface HexSet { ids: string[]; idx: Uint32Array }

export const WX_LABEL = ['All weather', 'Clear', 'Cloudy', 'Rain', 'Fog', 'Snow'];
export const WX_PHRASE = ['', 'in clear weather', 'in cloudy weather', 'in rain', 'in fog', 'in snow'];

export interface Crashes {
  n: number;
  pos: Float32Array;      // lon,lat interleaved
  hour: Uint8Array;
  dow: Uint8Array;
  sev: Uint8Array;        // 0 none/unknown,1 possible,2 minor,3 serious,4 fatal
  flags: Uint8Array;
  wx: Uint8Array;
  road: Uint8Array;       // raw road_cls_id: 1 interstate, 2 US/state hwy, 3 FM, 4 county, 5 city, 6 tollway, 7 other, 8 toll bridge (0 = unknown)
  deaths: Uint16Array;
  injuries: Uint16Array;
  hex: Partial<Record<HexRes, HexSet>>; // res 8 comes from the CSV, 7 derived from it, 9 computed in the background
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export async function loadCrashes(onProgress?: (s: string) => void): Promise<Crashes> {
  onProgress?.('Downloading crash data');
  const res = await fetch(`${import.meta.env.BASE_URL}data/crashes_min.csv`);
  if (!res.ok) throw new Error(`Crash data failed to load (HTTP ${res.status})`);
  const text = await res.text();
  onProgress?.('Parsing crashes');
  await tick();
  const lines = text.split('\n');
  const rcCol = (lines[0] || '').trim().split(',').indexOf('rc');
  const cap = lines.length - 1;
  const pos = new Float32Array(cap * 2), hour = new Uint8Array(cap), dow = new Uint8Array(cap), sev = new Uint8Array(cap),
    flags = new Uint8Array(cap), wx = new Uint8Array(cap), road = new Uint8Array(cap), deaths = new Uint16Array(cap), injuries = new Uint16Array(cap), hexIdx = new Uint32Array(cap);
  const hexMap = new Map<string, number>();
  const hexIds: string[] = [];
  let n = 0;
  for (let start = 1; start < lines.length; start += 20000) {
    const end = Math.min(lines.length, start + 20000);
    for (let r = start; r < end; r++) {
      const l = lines[r];
      if (!l) continue;
      const p = l.split(',');
      if (p.length < 10) continue;
      pos[n * 2] = +p[1]; pos[n * 2 + 1] = +p[0];
      hour[n] = +p[2]; dow[n] = +p[3]; sev[n] = +p[4]; flags[n] = +p[5]; deaths[n] = +p[6]; injuries[n] = +p[7]; wx[n] = +p[9];
      if (rcCol >= 0) road[n] = +p[rcCol] || 0;
      const hx = p[8];
      let hi = hexMap.get(hx);
      if (hi === undefined) { hi = hexIds.length; hexIds.push(hx); hexMap.set(hx, hi); }
      hexIdx[n] = hi;
      n++;
    }
    onProgress?.(`Parsing crashes ${Math.round((end / lines.length) * 100)}%`);
    await tick();
  }
  const hex8: HexSet = { ids: hexIds, idx: hexIdx };
  return { n, pos, hour, dow, sev, flags, wx, road, deaths, injuries, hex: { 8: hex8, 7: parentSet(hex8, 7) } };
}

function parentSet(src: HexSet, res: number): HexSet {
  const map = new Map<string, number>(), ids: string[] = [], conv = new Uint32Array(src.ids.length);
  src.ids.forEach((id, k) => {
    const p = cellToParent(id, res);
    let j = map.get(p);
    if (j === undefined) { j = ids.length; ids.push(p); map.set(p, j); }
    conv[k] = j;
  });
  const idx = new Uint32Array(src.idx.length);
  for (let i = 0; i < idx.length; i++) idx[i] = conv[src.idx[i]];
  return { ids, idx };
}

/** Res-9 cells need one H3 lookup per crash (~0.8 s total), so compute them in small chunks after load. */
export function buildHex9(c: Crashes, done: () => void) {
  const map = new Map<string, number>(), ids: string[] = [], idx = new Uint32Array(c.n);
  let i = 0;
  const step = () => {
    const end = Math.min(c.n, i + 5000);
    for (; i < end; i++) {
      const id = latLngToCell(c.pos[i * 2 + 1], c.pos[i * 2], 9);
      let j = map.get(id);
      if (j === undefined) { j = ids.length; ids.push(id); map.set(id, j); }
      idx[i] = j;
    }
    if (i < c.n) setTimeout(step, 0);
    else { c.hex[9] = { ids, idx }; done(); }
  };
  setTimeout(step, 0);
}

/** Crash categories shown on the map. A crash is included if it matches ANY selected one; "other" = none of the first four. */
export const TYPES = [
  { id: 'fatal', label: 'Fatal', adj: 'fatal', cls: 'c-fatal' },
  { id: 'serious', label: 'Serious', adj: 'serious-injury', cls: 'c-serious' },
  { id: 'ped', label: 'Pedestrian', adj: 'pedestrian', cls: 'c-ped' },
  { id: 'bike', label: 'Cyclist', adj: 'cyclist', cls: 'c-bike' },
  { id: 'other', label: 'Other', adj: 'other', cls: 'c-other' },
] as const;
export const ALL_TYPES = [true, true, true, true, true];

/** Category bits of a crash: 1 fatal, 2 serious, 4 pedestrian, 8 cyclist, 16 other (none of the rest). */
export function catBits(c: Crashes, i: number): number {
  const s = c.sev[i], f = c.flags[i];
  const b = (s === 4 ? 1 : 0) | (s === 3 ? 2 : 0) | (f & FLAG_PED ? 4 : 0) | (f & FLAG_BIKE ? 8 : 0);
  return b || 16;
}

export function modeMask(c: Crashes, types: boolean[], unlit: boolean): Uint8Array {
  const m = new Uint8Array(c.n);
  let sel = 0; types.forEach((t, k) => { if (t) sel |= 1 << k; });
  for (let i = 0; i < c.n; i++) m[i] = catBits(c, i) & sel && (!unlit || c.flags[i] & FLAG_UNLIT) ? 1 : 0;
  return m;
}

/** "crashes" when everything is on, else e.g. "fatal and serious-injury crashes", plus the unlit-road qualifier. */
export function typesPhrase(types: boolean[], unlit: boolean): string {
  const adj = TYPES.filter((_, k) => types[k]).map((t) => t.adj);
  let w = adj.length === 5 ? 'crashes' : adj.length === 1 && adj[0] === 'other' ? 'other crashes (not fatal, serious, pedestrian or cyclist)'
    : adj.length === 1 ? adj[0] + ' crashes' : adj.slice(0, -1).join(', ') + ' and ' + adj[adj.length - 1] + ' crashes';
  if (adj.length === 1 && adj[0] === 'pedestrian') w = 'crashes involving pedestrians';
  if (adj.length === 1 && adj[0] === 'cyclist') w = 'crashes involving cyclists';
  return unlit ? w + ' on dark, unlit roads' : w;
}

export interface Derived {
  grid: Uint32Array;              // 7*24 counts (mode + weather, all weekdays) index dow*24+hour
  hourCounts: Uint32Array;        // 24 counts (mode + weekday + weather)
  hourDeaths: Uint32Array;
  hexHour: Uint16Array;           // hex*24+hour
  hexAll: Uint16Array;            // hex totals
  hexDeaths: Uint16Array; hexPed: Uint16Array; hexBike: Uint16Array;
  hexRisk: Float32Array;          // log2 relative risk for the weather filter, NaN if not enough data
  maxHexHour: number;
  maxHexAll: number;
  byHour: Uint32Array[];          // crash indices grouped by hour
  posByHour: Float32Array[];      // lon,lat per hour (precomputed for heatmap)
  posAll: Float32Array;
  res: HexRes; hexIds: string[];
  total: number;
  baseTotal: number; baseFatal: number; wxTotal: number; wxFatal: number;
}

const BASE_MIN: Record<number, number> = { 7: 60, 8: 25, 9: 8 };

interface Base {
  grid: Uint32Array; hourCounts: Uint32Array; hourDeaths: Uint32Array; byHour: Uint32Array[]; posByHour: Float32Array[]; posAll: Float32Array;
  pass: Uint8Array; basePass: Uint8Array; total: number; baseTotal: number; baseFatal: number; wxTotal: number; wxFatal: number;
}
let baseKey = '', baseCrashes: Crashes | null = null, baseVal: Base | null = null;

/** Everything that doesn't depend on the hex resolution; cached so a resolution switch while zooming stays cheap. */
function deriveBase(c: Crashes, types: boolean[], unlit: boolean, days: boolean[], wx: number, road: Road): Base {
  const key = types.map((t) => (t ? 1 : 0)).join('') + (unlit ? 'u' : '') + '|' + road + '|' + days.map((d) => (d ? 1 : 0)).join('') + '|' + wx;
  if (baseVal && baseCrashes === c && baseKey === key) return baseVal;
  const mask = modeMask(c, types, unlit);
  const grid = new Uint32Array(168), hourCounts = new Uint32Array(24), hourDeaths = new Uint32Array(24);
  const cnt = new Uint32Array(24);
  let baseTotal = 0, baseFatal = 0, wxTotal = 0, wxFatal = 0;
  const pass = new Uint8Array(c.n), basePass = new Uint8Array(c.n);
  for (let i = 0; i < c.n; i++) if (mask[i]) {
    if (road !== 'all' && isHwyClass(c.road[i]) !== (road === 'hwy')) continue;
    const dayOk = days[c.dow[i]];
    if (dayOk) { baseTotal++; basePass[i] = 1; if (c.sev[i] === 4) baseFatal++; }
    if (wx && c.wx[i] !== wx) continue;
    grid[c.dow[i] * 24 + c.hour[i]]++;
    if (dayOk) {
      cnt[c.hour[i]]++; pass[i] = 1; wxTotal++;
      if (c.sev[i] === 4) wxFatal++;
    }
  }
  const byHour: Uint32Array[] = [];
  for (let h = 0; h < 24; h++) byHour.push(new Uint32Array(cnt[h]));
  const fill = new Uint32Array(24);
  let total = 0;
  for (let i = 0; i < c.n; i++) if (pass[i]) {
    const h = c.hour[i];
    byHour[h][fill[h]++] = i;
    hourCounts[h]++; hourDeaths[h] += c.deaths[i];
    total++;
  }
  const posByHour: Float32Array[] = byHour.map((l) => {
    const p = new Float32Array(l.length * 2);
    for (let j = 0; j < l.length; j++) { p[j * 2] = c.pos[l[j] * 2]; p[j * 2 + 1] = c.pos[l[j] * 2 + 1]; }
    return p;
  });
  const posAll = new Float32Array(total * 2);
  let o = 0;
  for (const p of posByHour) { posAll.set(p, o); o += p.length; }
  baseKey = key; baseCrashes = c;
  return (baseVal = { grid, hourCounts, hourDeaths, byHour, posByHour, posAll, pass, basePass, total, baseTotal, baseFatal, wxTotal, wxFatal });
}

export function derive(c: Crashes, types: boolean[], unlit: boolean, days: boolean[], wx: number, road: Road = 'all', res: HexRes = 8): Derived {
  const H = c.hex[res] || c.hex[8]!;
  if (!c.hex[res]) res = 8;
  const B = deriveBase(c, types, unlit, days, wx, road);
  const nh = H.ids.length;
  const hexHour = new Uint16Array(nh * 24), hexAll = new Uint16Array(nh), hexBase = new Uint16Array(nh);
  const hexDeaths = new Uint16Array(nh), hexPed = new Uint16Array(nh), hexBike = new Uint16Array(nh);
  for (let i = 0; i < c.n; i++) {
    const x = H.idx[i];
    if (B.basePass[i]) hexBase[x]++;
    if (B.pass[i]) {
      hexHour[x * 24 + c.hour[i]]++; hexAll[x]++; hexDeaths[x] += c.deaths[i];
      if (c.flags[i] & FLAG_PED) hexPed[x]++;
      if (c.flags[i] & FLAG_BIKE) hexBike[x]++;
    }
  }
  let maxHexHour = 1, maxHexAll = 1;
  for (let k = 0; k < hexHour.length; k++) if (hexHour[k] > maxHexHour) maxHexHour = hexHour[k];
  for (let k = 0; k < nh; k++) if (hexAll[k] > maxHexAll) maxHexAll = hexAll[k];
  const hexRisk = new Float32Array(nh).fill(NaN);
  if (wx && B.wxTotal > 0 && B.baseTotal > 0) {
    for (let k = 0; k < nh; k++) if (hexBase[k] >= BASE_MIN[res] && hexAll[k] >= 3) {
      hexRisk[k] = Math.log2((hexAll[k] / B.wxTotal) / (hexBase[k] / B.baseTotal));
    }
  }
  return { grid: B.grid, hourCounts: B.hourCounts, hourDeaths: B.hourDeaths, hexHour, hexAll, hexDeaths, hexPed, hexBike, hexRisk, maxHexHour, maxHexAll,
    byHour: B.byHour, posByHour: B.posByHour, posAll: B.posAll, res, hexIds: H.ids, total: B.total, baseTotal: B.baseTotal, baseFatal: B.baseFatal, wxTotal: B.wxTotal, wxFatal: B.wxFatal };
}

export interface PinStats { crashes: number; injuries: number; deaths: number; worstHour: number; hours: number[]; }
export function pinStats(c: Crashes, lat: number, lon: number, meters = 1609.34): PinStats {
  const r = lat * Math.PI / 180;
  const ky = 111132.95 - 559.82 * Math.cos(2 * r);
  const kx = 111412.84 * Math.cos(r) - 93.5 * Math.cos(3 * r);
  const dLat = meters / ky, dLon = meters / kx;
  const hours: number[] = new Array(24).fill(0);
  let crashes = 0, injuries = 0, deaths = 0;
  for (let i = 0; i < c.n; i++) {
    const x = c.pos[i * 2], y = c.pos[i * 2 + 1];
    if (Math.abs(y - lat) > dLat || Math.abs(x - lon) > dLon) continue;
    const dx = (x - lon) * kx, dy = (y - lat) * ky;
    if (dx * dx + dy * dy > meters * meters) continue;
    crashes++; injuries += c.injuries[i]; deaths += c.deaths[i]; hours[c.hour[i]]++;
  }
  let worst = 0;
  for (let h = 1; h < 24; h++) if (hours[h] > hours[worst]) worst = h;
  return { crashes, injuries, deaths, worstHour: worst, hours };
}

const sm = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** 0 = night, 1 = full day. Dawn 5:30-7:30, dusk 17:30-19:30. */
export const daylight = (t: number) => sm(5.5, 7.5, t) * (1 - sm(17.5, 19.5, t));

/** Single source of truth for the day/night label and theme (sunrise 6:30, sunset 18:30). */
export const isDay = (t: number) => t >= 6.5 && t < 18.5;

/** Same threshold as the map blend midpoint (quantised like MapView): drives panel theme, day/night label and icon. */
export const isLightT = (t: number) => Math.round(daylight(t) / 0.025) >= 20;

export const fmtHour = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`;
export function fmtClock(t: number) {
  const h = Math.floor(t) % 24, m = Math.floor((t % 1) * 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
