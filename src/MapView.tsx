/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from 'react';
import DeckGL from '@deck.gl/react';
import { FlyToInterpolator, LinearInterpolator } from '@deck.gl/core';
import { ScatterplotLayer } from '@deck.gl/layers';
import { HeatmapLayer } from '@deck.gl/aggregation-layers';
import { H3HexagonLayer } from '@deck.gl/geo-layers';
import { Map } from 'react-map-gl/maplibre';
import maplibregl from 'maplibre-gl';
import { Crashes, Derived, FLAG_BIKE, FLAG_PED, daylight, fmtHour, isLightT } from './data';
import { applyBlend, bakeStyle, prepare, resetBlend, Entry } from './basemap';
import { useStore } from './store';
import { useCam, normBearing } from './camera';

const STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const FADE = 2.2; // hours a crash stays visible
const GLOW: any = {
  blend: true, blendColorSrcFactor: 'src-alpha', blendColorDstFactor: 'one', blendColorOperation: 'add',
  blendAlphaSrcFactor: 'one', blendAlphaDstFactor: 'one', blendAlphaOperation: 'add', depthCompare: 'always', depthWriteEnabled: false,
};

export const STOPS = [[62, 44, 112], [140, 58, 140], [214, 84, 100], [236, 150, 66], [248, 226, 176]];
function ramp(x: number): [number, number, number] {
  const p = Math.min(1, Math.max(0, x)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(p)), f = p - i;
  const a = STOPS[i], b = STOPS[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
// diverging ramp for relative risk (x in -1..1)
function riskColor(x: number): [number, number, number] {
  if (x < 0) { const f = -x; return [90 - 20 * f, 100 + 50 * f, 140 + 60 * f]; }
  if (x < 0.5) { const f = x / 0.5; return [90 + 140 * f, 100 - 0 * f, 140 - 50 * f]; }
  const f = (x - 0.5) / 0.5; return [230 + 18 * f, 100 + 100 * f, 90 + 60 * f];
}

const DSTOPS = [[246, 224, 138], [240, 169, 60], [220, 90, 42], [142, 27, 42]];
function rampMix(x: number, k: number): [number, number, number] {
  const n = ramp(x);
  if (k <= 0) return n;
  const p = (0.2 + 0.8 * Math.min(1, Math.max(0, x))) * (DSTOPS.length - 1); // skip the palest yellow so low columns stay visible
  const i = Math.min(DSTOPS.length - 2, Math.floor(p)), f = p - i;
  const a = DSTOPS[i], b = DSTOPS[i + 1];
  const d = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  return [n[0] + (d[0] - n[0]) * k, n[1] + (d[1] - n[1]) * k, n[2] + (d[2] - n[2]) * k];
}
function riskDay(x: number): [number, number, number] {
  if (x < 0) { const f = -x; return [214 - 156 * f, 219 - 99 * f, 226 - 45 * f]; }
  const f = Math.min(1, x); return [214 - 22 * f, 219 - 162 * f, 226 - 183 * f];
}
function riskMix(x: number, k: number): [number, number, number] {
  const n = riskColor(x), d = riskDay(x);
  return [n[0] + (d[0] - n[0]) * k, n[1] + (d[1] - n[1]) * k, n[2] + (d[2] - n[2]) * k];
}

const ELEV: Record<number, number> = { 7: 2.2, 8: 1, 9: 0.42 }; // column height scale per hex resolution (keeps proportions)
/** Zoom -> hex resolution with hysteresis so it doesn't flicker at a threshold. */
function wantRes(z: number, cur: number): 7 | 8 | 9 {
  const H = 0.15;
  if (cur === 7) return z >= 9.0 + H ? (z >= 11.0 + H ? 9 : 8) : 7;
  if (cur === 9) return z < 11.0 - H ? (z < 9.0 - H ? 7 : 8) : 9;
  return z < 9.0 - H ? 7 : z >= 11.0 + H ? 9 : 8;
}
const MOBILE = typeof window !== 'undefined' && window.innerWidth < 760;
const INITIAL: any = { longitude: -95.35, latitude: 29.7, zoom: MOBILE ? 8.6 : 9.7, pitch: 58, bearing: 0, maxPitch: 82, minZoom: 5, maxZoom: 17 };

interface Props { crashes: Crashes; derived: Derived }

export default function MapView({ crashes, derived }: Props) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const allDay = useStore((s) => s.allDay);
  const speed = useStore((s) => s.speed);
  const pin = useStore((s) => s.pin);
  const fly = useStore((s) => s.fly);
  const wx = useStore((s) => s.wx);
  const colorBy = useStore((s) => s.colorBy);
  const [vs, setVs] = useState<any>(INITIAL);
  const agg = allDay && view !== 'points';
  const dayNight = useStore((s) => s.dayNight);
  const lo = useStore((s) => s.layerOpacity) / 100;
  useEffect(() => { useStore.getState().set({ hexWant: wantRes(INITIAL.zoom, 8) }); }, []);
  const [style, setStyle] = useState<any>(null);
  const mapRef = useRef<any>(null);
  const resTimer = useRef(0);
  const entries = useRef<Entry[]>([]);
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    fetch(STYLE).then((r) => r.json()).then((j) => { entries.current = prepare(j); const st = useStore.getState(); bakeStyle(j, entries.current, st.dayNight ? daylight(st.t) : 0); setStyle(j); }).catch(() => setStyle(STYLE));
  }, []);
  const dnActive = dayNight && !agg;
  const rawB = dnActive ? daylight(t) : 0;
  const bq = Math.round(rawB / 0.025) * 0.025;
  const kk = Math.min(1, Math.max(0, (bq - 0.45) / 0.1));
  const kq = Math.round(kk * kk * (3 - 2 * kk) * 8) / 8; // 0 night look .. 1 light look
  const light = dnActive && isLightT(t);
  const bqRef = useRef(0); bqRef.current = bq;
  useEffect(() => {
    if (mapRef.current && mapReady) applyBlend(mapRef.current, entries.current, bq);
    document.documentElement.style.setProperty('--day', bq.toFixed(3));
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.documentElement.style.setProperty('--glow', dnActive ? Math.max(0, 1 - Math.abs(bq - 0.5) / 0.3).toFixed(2) : '0');
  }, [bq, mapReady, light, dnActive]);

  const rotateMode = useCam((s) => s.rotateMode);
  const camCmd = useCam((s) => s.cmd);
  useEffect(() => {
    if (!camCmd) return;
    if (camCmd.kind === 'reset') {
      setVs((v: any) => ({ ...v, longitude: INITIAL.longitude, latitude: INITIAL.latitude, zoom: INITIAL.zoom, pitch: INITIAL.pitch, bearing: 0,
        transitionDuration: camCmd.ms, transitionInterpolator: new FlyToInterpolator({ speed: 1.6 }) }));
      return;
    }
    setVs((v: any) => {
      const from = normBearing(v.bearing || 0), to = camCmd.bearing ?? from;
      const b = camCmd.ms ? from + normBearing(to - from) : to; // shortest way round when animating
      return { ...v, bearing: b, pitch: camCmd.pitch ?? v.pitch, transitionDuration: camCmd.ms, transitionInterpolator: new LinearInterpolator(['bearing', 'pitch']) };
    });
  }, [camCmd]);

  useEffect(() => {
    if (!fly) return;
    setVs((v: any) => ({
      ...v, longitude: fly.lon, latitude: fly.lat, zoom: fly.zoom, pitch: fly.pitch ?? Math.max(v.pitch, 50),
      transitionDuration: 2200, transitionInterpolator: new FlyToInterpolator({ speed: 1.6 }),
    }));
  }, [fly]);

  // point buffers (reused each frame)
  const buf = useMemo(() => {
    let cap = 1;
    for (let h = 0; h < 24; h++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += derived.byHour[(h - k + 24) % 24].length;
      if (s > cap) cap = s;
    }
    return { pos: new Float32Array(cap * 2), col: new Uint8Array(cap * 4), colH: new Uint8Array(cap * 4), colL: new Uint8Array(cap * 4), rad: new Float32Array(cap) };
  }, [derived]);

  const pts = useMemo(() => {
    const { pos, col, colH, colL, rad } = buf;
    if (view !== 'points') return { n: 0 }; // crash dots belong to Points view only
        const cur = Math.floor(t) % 24, fr = t - Math.floor(t);
    const pop = view === 'points' ? 1 : view === 'hex' ? 0.9 : 0.8;
    const commonA = view === 'points' ? 0.85 : view === 'heat' ? 0.5 : 0;
    const commonHalo = view === 'points' ? 0.2 : 0;
    const commonSize = view === 'points' ? 2.7 : 1.8;
    let n = 0;
    for (let k = 0; k < 3; k++) {
      const age = fr + k;
      if (age >= FADE) break;
      const idx = derived.byHour[(cur - k + 24) % 24];
      const life = 1 - age / FADE;
      const a0 = Math.pow(life, 1.4);
      const born = Math.max(0, 1 - age * 3); // flash at birth
      for (let j = 0; j < idx.length; j++) {
        const i = idx[j];
        const s = crashes.sev[i], fl = crashes.flags[i];
        let nr = 255, ng = 255, nb = 255, dr = 0, dg = 0, db = 0, size = 1.8, a = 0, halo = 0, p = pop;
        if (s === 4) { nr = 236; ng = 78; nb = 88; dr = 179; dg = 19; db = 27; size = 6 + 1.5 * Math.sin(age * 12 + j); halo = 0.8; a = Math.min(1, a0 * 1.4 + 0.1); }
        else if (s === 3) { nr = 236; ng = 150; nb = 70; dr = 217; dg = 88; db = 26; size = 4; halo = 0.6; a = Math.min(1, a0 * 1.2); }
        else if (fl & FLAG_PED) { nr = 96; ng = 200; nb = 220; dr = 18; dg = 115; db = 154; size = 3.6; halo = 0.5; a = Math.min(1, a0 * 1.2); }
        else if (fl & FLAG_BIKE) { nr = 208; ng = 120; nb = 196; dr = 138; dg = 58; db = 138; size = 3.6; halo = 0.5; a = Math.min(1, a0 * 1.2); }
        else { nr = 130; ng = 160; nb = 220; dr = 47; dg = 79; db = 127; size = commonSize; a = a0 * commonA * (1 + 0.1 * k); halo = commonHalo; p = 1; }
        size *= (1 + born * 1.4) * (1 + 0.25 * k);
        const r = nr + (dr - nr) * kq, g = ng + (dg - ng) * kq, b = nb + (db - nb) * kq;
        const o = n * 4;
        const ca = a > 0 ? Math.min(255, (a + born * 0.3 + 0.2 * k) * 255 * p) : 0;
        col[o] = r; col[o + 1] = g; col[o + 2] = b; col[o + 3] = ca;
        colH[o] = r; colH[o + 1] = g; colH[o + 2] = b; colH[o + 3] = Math.min(255, a0 * halo * 255 * p * (1 - 0.55 * k));
        colL[o] = 255; colL[o + 1] = 255; colL[o + 2] = 255; colL[o + 3] = ca * 0.85;
        rad[n] = size;
        pos[n * 2] = crashes.pos[i * 2]; pos[n * 2 + 1] = crashes.pos[i * 2 + 1];
        n++;
      }
    }
    return { n };
  }, [t, buf, derived, crashes, view, kq]);

  const hour = Math.floor(t) % 24;
  const heatBuf = useRef(new Float32Array(1));
  const heatGate = useRef<any>({});
  const playing = useStore((s) => s.playing);
  const heatData = useMemo(() => {
    const gate = heatGate.current;
    const now = performance.now();
    if (playing && speed >= 2 && gate.data && gate.derived === derived && gate.agg === agg && now - gate.ts < 900) return gate.data;
    const p = agg ? derived.posAll : derived.posByHour[hour];
    const res = (() => {
    if (agg) return { length: p.length / 2, attributes: { getPosition: { value: p, size: 2 } } };
    let cap = 1; for (const q of derived.posByHour) if (q.length > cap) cap = q.length;
    if (heatBuf.current.length < cap) heatBuf.current = new Float32Array(cap);
    heatBuf.current.set(p);
    return { length: p.length / 2, attributes: { getPosition: { value: heatBuf.current, size: 2 } } };
    })();
    heatGate.current = { data: res, ts: now, derived, agg };
    return res;
  }, [derived, hour, agg, playing, speed]);

  const hexList = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < derived.hexIds.length; i++) if (derived.hexAll[i] > 0) out.push(i);
    return out;
  }, [derived]);

  // point attribute objects: stable while only opacity changes, so dragging the slider re-uploads nothing
  const pd = useMemo(() => {
  const pdata: any = { length: pts.n, attributes: {
    getPosition: { value: buf.pos, size: 2 }, getFillColor: { value: buf.col, size: 4, normalized: true }, getRadius: { value: buf.rad, size: 1 },
  } };
  const pdata2: any = { length: pts.n, attributes: { ...pdata.attributes, getLineColor: { value: buf.colL, size: 4, normalized: true } } };
  const hdata: any = { length: pts.n, attributes: { ...pdata.attributes, getFillColor: { value: buf.colH, size: 4, normalized: true } } };
    return { pdata2, hdata };
  }, [pts, buf]);

  const layers = useMemo(() => {
  const layers: any[] = [];
  if (view === 'hex') {
    const max = Math.max(agg ? derived.maxHexAll : derived.maxHexHour, 6);
    const risk = colorBy === 'risk' && wx > 0;
    const stamp = `${hour}-${agg}-${derived.total}-${risk}-${kq}-${derived.res}`;
    const get = (i: number) => (agg ? derived.hexAll[i] : derived.hexHour[i * 24 + hour]);
    const dur = Math.min(450, 1500 / speed);
    layers.push(new H3HexagonLayer<number>({
      id: 'hex', data: hexList, extruded: true, coverage: 0.95, pickable: lo > 0, opacity: lo, highPrecision: false,
      getHexagon: (i: number) => derived.hexIds[i],
      getElevation: (i: number) => get(i),
      elevationScale: (15000 / max) * ELEV[derived.res],
      getFillColor: (i: number) => {
        const c = get(i);
        if (!c) return [0, 0, 0, 0];
        if (risk) {
          const rk = derived.hexRisk[i];
          if (Number.isNaN(rk)) return [95 + 91 * kq, 100 + 92 * kq, 130 + 72 * kq, 190];
          const [r, g, b] = riskMix(Math.max(-1, Math.min(1, rk / 1.5)), kq);
          return [r, g, b, 235];
        }
        const [r, g, b] = rampMix(Math.sqrt(c / max), kq);
        return [r, g, b, 235 + 20 * kq];
      },
      material: light ? { ambient: 0.55, diffuse: 0.7, shininess: 8, specularColor: [250, 252, 255] } : { ambient: 0.55, diffuse: 0.7, shininess: 12, specularColor: [200, 205, 220] },
      autoHighlight: true, highlightColor: [255, 255, 255, 60],
      updateTriggers: { getElevation: [stamp], getFillColor: [stamp] },
      transitions: { getElevation: dur, getFillColor: dur },
    }));
  }
  if (view === 'heat') {
    layers.push(new HeatmapLayer({
      id: 'heat', opacity: lo, data: heatData as any, getPosition: (d: any) => d, getWeight: 1,
      radiusPixels: 38, intensity: agg ? 2.2 : 3, threshold: 0.04, aggregation: 'SUM',
      colorRange: light ? [[246, 224, 138, 0], [246, 224, 138, 150], [240, 169, 60, 200], [220, 90, 42, 230], [142, 27, 42, 245], [100, 15, 35, 255]] : [[30, 32, 70, 0], [70, 52, 130, 110], [150, 62, 150, 160], [220, 90, 100, 200], [240, 160, 72, 228], [250, 235, 190, 252]],
    } as any));
  }
  const { pdata2, hdata } = pd;
  if (view === 'points') {
    layers.push(new ScatterplotLayer({ id: 'halo', data: hdata, radiusUnits: 'pixels', radiusScale: 2.6, opacity: (light ? 0.05 : 0.13) * lo, parameters: light ? {} : GLOW, pickable: false } as any));
    layers.push(new ScatterplotLayer({ id: 'core', data: pdata2, radiusUnits: 'pixels', radiusScale: 1, opacity: lo, stroked: light, lineWidthUnits: 'pixels', getLineWidth: 1, pickable: false } as any));
  }
  if (pin) {
    layers.push(new ScatterplotLayer({
      id: 'pin-ring', data: [pin], getPosition: (d: any) => [d.lon, d.lat], getRadius: 1609.34, radiusUnits: 'meters', parameters: { depthCompare: 'always' },
      stroked: true, filled: true, getFillColor: light ? [31, 58, 95, 18] : [110, 168, 216, 20], getLineColor: light ? [31, 58, 95, 235] : [110, 168, 216, 220], lineWidthMinPixels: 2, pickable: false,
    } as any));
    layers.push(new ScatterplotLayer({
      id: 'pin-dot', data: [pin], getPosition: (d: any) => [d.lon, d.lat], getRadius: 7, radiusUnits: 'pixels', parameters: { depthCompare: 'always' },
      stroked: true, getFillColor: light ? [31, 58, 95, 255] : [236, 240, 246, 255], getLineColor: light ? [255, 255, 255, 255] : [110, 168, 216, 255], lineWidthMinPixels: 3, pickable: false,
    } as any));
  }

  return layers;
  }, [view, agg, derived, crashes, wx, colorBy, hour, speed, kq, light, heatData, pts, buf, pin, lo, pd]);

  const getTooltip = (info: any) => {
    if (!info || !String(info.layer?.id || '').startsWith('hex')) return null;
    const i = info.object;
    if (typeof i !== 'number') return null;
    const here = agg ? derived.hexAll[i] : derived.hexHour[i * 24 + hour];
    const lines = [
      `<b>${here}</b> crash${here === 1 ? '' : 'es'} ${agg ? 'all day' : 'at ' + fmtHour(hour)}`,
      `${derived.hexAll[i]} all day, ${derived.hexDeaths[i]} deaths`,
      `${derived.hexPed[i]} pedestrian, ${derived.hexBike[i]} cyclist`,
    ];
    const rk = derived.hexRisk[i];
    if (!Number.isNaN(rk)) lines.push(`risk vs overall: ${Math.pow(2, rk).toFixed(2)}x`);
    const tipStyle = light
      ? { background: 'rgba(247,249,252,.96)', border: '1px solid rgba(40,55,80,.2)', color: '#1b2430' }
      : { background: 'rgba(20,24,31,.94)', border: '1px solid rgba(255,255,255,.12)', color: '#e6e9ee' };
    return { html: lines.join('<br/>'), style: { ...tipStyle, borderRadius: '8px', fontSize: '12px', padding: '8px 10px', lineHeight: '1.5', boxShadow: '0 2px 10px rgba(0,0,0,.25)' } };
  };

  return (
    <div className="map-wrap">
      <DeckGL
        viewState={vs}
        onViewStateChange={({ viewState }: any) => {
          setVs(viewState);
          { const cs = useCam.getState(), b = Math.round(viewState.bearing * 10) / 10, p = Math.round(viewState.pitch * 10) / 10; if (b !== cs.bearing || p !== cs.pitch) cs.set({ bearing: b, pitch: p }); }
          // switch hex resolution only once the zoom settles, so a continuous zoom never stalls on a rebuild
          clearTimeout(resTimer.current);
          resTimer.current = window.setTimeout(() => {
            const st = useStore.getState(), w = wantRes(viewState.zoom, st.hexWant);
            const zr = Math.round(viewState.zoom * 4) / 4;
            if (w !== st.hexWant || zr !== st.zoom) st.set({ hexWant: w, zoom: zr });
          }, 220);
        }}
        controller={{ dragMode: rotateMode ? 'rotate' : 'pan', doubleClickZoom: false, scrollZoom: { smooth: true, speed: 0.008 }, inertia: 300 }}
        layers={layers}
        getCursor={({ isDragging }: any) => (rotateMode ? (isDragging ? 'grabbing' : 'grab') : 'crosshair')}
        getTooltip={getTooltip}
        onClick={(info: any) => {
          const st = useStore.getState();
          if (st.panelOpen) { st.set({ panelOpen: false }); return; }
          if (info.coordinate) st.set({ pin: { lon: info.coordinate[0], lat: info.coordinate[1] } });
        }}
      >
        {style && <Map onLoad={(e: any) => { mapRef.current = e.target; resetBlend(); setMapReady(true); e.target.once('idle', () => { resetBlend(); applyBlend(e.target, entries.current, bqRef.current); }); }} mapLib={maplibregl as any} mapStyle={style} maxPitch={82} minZoom={5} maxZoom={17} attributionControl={{ compact: true }} />}
      </DeckGL>
    </div>
  );
}
