/* eslint-disable @typescript-eslint/no-explicit-any */
// Night -> muted-slate "day" interpolation of the CARTO Dark Matter paint properties (no style swap).
type RGBA = [number, number, number, number];

export function parseColor(c: string): RGBA | null {
  c = c.trim();
  if (c === 'transparent') return null;
  let m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) { const h = m[1]; return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1]; }
  m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) { const h = m[1]; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]; }
  m = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (m) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  return null;
}

const lum = (c: RGBA) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

// Cool soft blue-grey "day" look
const LAND = [232, 236, 241], CREAM = [255, 255, 255], TAN = [201, 210, 221];
const OVERRIDE: Record<string, number[]> = {
  background: LAND, water: [185, 210, 230], waterway: [185, 210, 230], landcover: [215, 229, 218], park_national_park: [211, 226, 214],
  park_nature_reserve: [211, 226, 214], landuse: [221, 227, 234], landuse_residential: [226, 231, 238], 'building-top': [221, 227, 234],
  'aeroway-runway': [214, 221, 230], 'aeroway-taxiway': [214, 221, 230], rail: [196, 205, 217], rail_dash: [240, 243, 247],
};
const lerp = (a: number[], b: number[], k: number) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

function dayOf(id: string, prop: string, c: RGBA): number[] {
  if (OVERRIDE[id] && (prop === 'fill-color' || prop === 'line-color' || prop === 'background-color')) return OVERRIDE[id];
  const l = lum(c);
  if (prop === 'text-halo-color') return [244, 247, 250];
  if (prop === 'text-color') return lerp([96, 108, 122], [54, 66, 79], Math.min(1, l / 0.85));
  if (prop === 'fill-outline-color') return [201, 210, 221];
  if (prop === 'background-color') return LAND;
  if (prop === 'fill-color') return [221, 227, 234];
  if (id.startsWith('boundary')) return [181, 191, 204];
  if (id.includes('_path')) return [214, 221, 230];
  if (id.startsWith('tunnel')) return id.includes('_fill') ? [244, 246, 250] : [209, 216, 226];
  if (id.includes('_fill')) return CREAM;
  if (id.includes('_case')) return TAN;
  return lerp([214, 221, 230], [196, 205, 217], Math.min(1, l * 2));
}

function mix(c: RGBA, id: string, prop: string, b: number): string {
  const d = dayOf(id, prop, c);
  let r = c[0] + (d[0] - c[0]) * b, g = c[1] + (d[1] - c[1]) * b, bl = c[2] + (d[2] - c[2]) * b;
  if (prop !== 'text-color' && prop !== 'text-halo-color') {
    const w = 4 * b * (1 - b) * 0.008; // barely-there warm tint at dawn/dusk (keeps the blend from going muddy)
    r += (255 - r) * w; g += (140 - g) * w; bl += (80 - bl) * w;
  }
  return `rgba(${r.toFixed(0)},${g.toFixed(0)},${bl.toFixed(0)},${c[3]})`;
}

const PROPS = ['background-color', 'fill-color', 'line-color', 'text-color', 'text-halo-color', 'fill-outline-color'];
export interface Entry { id: string; prop: string; orig: any }

export function prepare(style: any): Entry[] {
  const out: Entry[] = [];
  for (const l of style.layers) {
    for (const p of PROPS) {
      const v = l.paint?.[p];
      if (v === undefined || Array.isArray(v)) continue;
      out.push({ id: l.id, prop: p, orig: v });
    }
  }
  return out;
}

function mapVal(v: any, f: (c: RGBA) => string): any {
  if (typeof v === 'string') { const c = parseColor(v); return c ? f(c) : v; }
  if (v && Array.isArray(v.stops)) return { ...v, stops: v.stops.map(([z, c]: [number, any]) => [z, typeof c === 'string' && parseColor(c) ? f(parseColor(c)!) : c]) };
  return v;
}

let lastB = -1, token = 0;
export const resetBlend = () => { lastB = -1; };
const quant = (b0: number) => { const x = Math.min(1, Math.max(0, (b0 - 0.45) / 0.1)); return Math.round(x * x * (3 - 2 * x) * 20) / 20; };
// Bake the current day/night look into the style JSON so the first frame already has the right colours (no dark flash).
export function bakeStyle(style: any, entries: Entry[], b0: number) {
  const b = quant(b0);
  if (b <= 0) return;
  const byId: Record<string, any> = {};
  for (const l of style.layers) byId[l.id] = l;
  for (const e of entries) {
    const l = byId[e.id];
    if (l) l.paint[e.prop] = mapVal(e.orig, (c) => mix(c, e.id, e.prop, b));
  }
  lastB = b;
}
export function applyBlend(map: any, entries: Entry[], b0: number) {
  const b = quant(b0);
  if (b === lastB) return;
  lastB = b;
  const my = ++token;
  let i = 0;
  const step = () => {
    if (my !== token) return;
    const end = Math.min(entries.length, i + 40);
    for (; i < end; i++) applyOne(map, entries[i], b);
    if (i < entries.length) requestAnimationFrame(step);
  };
  step();
}

function applyOne(map: any, e: Entry, b: number) {
  try {
    map.setPaintProperty(e.id, e.prop, b <= 0 ? e.orig : mapVal(e.orig, (c) => mix(c, e.id, e.prop, b)));
  } catch { /* layer missing */ }
}
