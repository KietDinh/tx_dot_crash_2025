import { memo, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './MapView';
import WeatherFx from './WeatherFx';
import HelpModal from './HelpModal';
import RotateWidget from './RotateWidget';
import AggRow from './AggRow';
import { Crashes, Derived, daylight, isLightT, DOW, DOW2, DOW_LONG, TYPES, typesPhrase, ROADS, ROAD_PHRASE, WX_LABEL, WX_PHRASE, derive, buildHex9, HexRes, fmtClock, fmtHour, loadCrashes, pinStats } from './data';
import { useStore, View } from './store';

const SPEEDS = [0.5, 1, 2, 4];
const PLACES: [string, number, number, number][] = [
  ['Houston', -95.3698, 29.7604, 10.4], ['Galveston', -94.82, 29.28, 10.6], ['Katy', -95.82, 29.79, 11],
  ['The Woodlands', -95.489, 30.165, 11],
];
const isArea = (x: any) => x.category === 'boundary' || x.class === 'boundary' || x.type === 'administrative' || x.type === 'county';

export default function App() {
  const [crashes, setCrashes] = useState<Crashes | null>(null);
  const [msg, setMsg] = useState('Starting');
  const [err, setErr] = useState('');
  const types = useStore((s) => s.types);
  const unlit = useStore((s) => s.unlit);
  const days = useStore((s) => s.days);
  const wx = useStore((s) => s.wx);
  const road = useStore((s) => s.road);
  const panelOpen = useStore((s) => s.panelOpen);

  useEffect(() => { const p = useStore.getState().pin; if (p) setTimeout(() => useStore.getState().flyTo(p.lon, p.lat, 12.5, 45), 600); }, []);
  useEffect(() => { loadCrashes(setMsg).then(setCrashes).catch((e) => setErr(String(e))); }, []);
  const view = useStore((s) => s.view);
  const hexSize = useStore((s) => s.hexSize);
  const hexWant = useStore((s) => s.hexWant);
  const hex9 = useStore((s) => s.hex9);
  const zoomNow = useStore((s) => s.zoom);
  useEffect(() => { if (crashes) buildHex9(crashes, () => useStore.setState({ hex9: true })); }, [crashes]);
  const res: HexRes = view !== 'hex' ? 8 : hexSize === 'std' ? 8 : hexSize === 'fine' ? (hex9 && zoomNow >= 9.5 ? 9 : 8) : hexWant === 9 && !hex9 ? 8 : hexWant;
  const derived = useMemo(() => (crashes ? derive(crashes, types, unlit, days, wx, road, res) : null), [crashes, types, unlit, days, wx, road, res]);

  useEffect(() => {
    let raf = 0, last = performance.now(), acc = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = (now - last) / 1000; last = now;
      const st = useStore.getState();
      if (!st.playing) { acc = 0; return; }
      acc += dt;
      if (acc < 1 / 30) return;
      const t = (st.t + acc * st.speed * 0.5) % 24; // 1 hour per 2s at 1x
      acc = 0;
      useStore.setState({ t });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (err) return <div className="loading"><div className="brand big">CRASH CLOCK</div><p className="err">{err}</p></div>;
  if (!crashes || !derived) return <div className="loading"><div className="brand big">CRASH CLOCK</div><div className="spin" /><p>{msg}...</p></div>;
  return (
    <div className={'app' + (panelOpen ? ' panel-open' : '')}>
      <MapView crashes={crashes} derived={derived} />
      <WeatherFx />
      <HelpModal />
      <RotateWidget />
      <div className="left">
        <TopPanel />
        <Headline derived={derived} />
        <PinCard crashes={crashes} />
        <Controls derived={derived} />
      </div>
      <ClockPanel derived={derived} />
    </div>
  );
}

function TopPanel() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = q.trim();
    if (!raw || busy) return;
    setBusy(true); setNote('');
    try {
      const base = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&countrycodes=us&viewbox=-96.6,30.7,-94.0,28.7';
      const query = /(tx|texas)/i.test(raw) ? raw : raw + ', Texas';
      let r: any[] = await (await fetch(base + '&q=' + encodeURIComponent(query), { headers: { Accept: 'application/json' } })).json();
      let good = r.find((x) => !isArea(x));
      if (!good) {
        const r2: any[] = await (await fetch(base + '&featuretype=city&q=' + encodeURIComponent(raw), { headers: { Accept: 'application/json' } })).json();
        r = r.concat(r2);
        good = r2.find((x) => !isArea(x));
      }
      if (!r.length) { setNote('No match found. Try a fuller address.'); }
      else if (!good) {
        const a = r[0];
        const bb = (a.boundingbox || []).map(parseFloat);
        const lat = bb.length === 4 ? (bb[0] + bb[1]) / 2 : parseFloat(a.lat), lon = bb.length === 4 ? (bb[2] + bb[3]) / 2 : parseFloat(a.lon);
        useStore.getState().flyTo(lon, lat, 10.6, 50);
        setNote(`Flying to ${String(a.display_name).split(',')[0]}. Click the map to drop a pin.`);
      } else {
        const lat = parseFloat(good.lat), lon = parseFloat(good.lon), ad = good.address || {};
        const street = [ad.house_number, ad.road].filter(Boolean).join(' ');
        const city = ad.city || ad.town || ad.village || ad.suburb || ad.hamlet;
        const label = [street || good.name, city].filter(Boolean).join(', ') || String(good.display_name).split(',').slice(0, 2).join(',').trim();
        useStore.getState().set({ pin: { lat, lon, label }, panelOpen: false });
        useStore.getState().flyTo(lon, lat, 13.2, 45);
      }
    } catch { setNote('Search failed. Click the map to drop a pin instead.'); }
    setBusy(false);
  };
  return (
    <div className="glass top">
      <div className="toprow">
        <div className="brand">Crash Clock <a className="brand-sub" href="https://www.kinderudp.org/#/datasetCatalog/nlk562ozpp8d" target="_blank" rel="noopener noreferrer" title="Open the dataset page (Urban Data Platform)">(TxDOT Crash 2025)</a></div>
        <form onSubmit={submit} className="search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an address..." aria-label="Search address" />
          <button type="submit" disabled={busy}>{busy ? '...' : 'Drop pin'}</button>
        </form>
      </div>
      {note && <div className="note">{note}</div>}
      <div className="chiprow"><span className="rl">Go to</span><div className="chips scroll">
        {PLACES.map(([n, lon, lat, z]) => (
          <button key={n} className="chip" onClick={() => useStore.getState().flyTo(lon, lat, z)}>{n}</button>
        ))}
      </div></div>
    </div>
  );
}

const pct = (x: number) => (x >= 0.1 ? Math.round(x * 100) : Math.round(x * 1000) / 10) + '%';

function Headline({ derived }: { derived: Derived }) {
  const hour = useStore((s) => Math.floor(s.t) % 24);
  const types = useStore((s) => s.types);
  const unlit = useStore((s) => s.unlit);
  const days = useStore((s) => s.days);
  const allDay = useStore((s) => s.allDay);
  const view = useStore((s) => s.view);
  const wx = useStore((s) => s.wx);
  const road = useStore((s) => s.road);
  const agg = allDay && view !== 'points';
  const nSel = days.filter(Boolean).length;
  const what = typesPhrase(types, unlit);
  const dayTxt = nSel === 7 ? '' : nSel === 1 ? ` on ${DOW_LONG[days.indexOf(true)]}` : ' on the selected days';
  const roadTxt = road === 'all' ? '' : ' ' + ROAD_PHRASE[road];
  const wxTxt = wx ? ' ' + WX_PHRASE[wx] : '';
  const n = agg ? derived.total : derived.hourCounts[hour];
  const whatN = n === 1 ? what.replace('crashes', 'crash') : what;
  let worst = 0;
  for (let h = 1; h < 24; h++) if (derived.hourDeaths[h] > derived.hourDeaths[worst]) worst = h;
  let busy = 0;
  for (let h = 1; h < 24; h++) if (derived.hourCounts[h] > derived.hourCounts[busy]) busy = h;
  const perMin = n > 0 ? 60 / (n / (365 * nSel / 7)) : 0;
  const rate = perMin >= 1.5 ? `about one every ${Math.round(perMin)} minutes` : perMin > 0 ? `about one every ${Math.round(perMin * 60)} seconds` : '';
  const showFact = wx > 0 && derived.baseTotal > 0 && derived.baseFatal > 0;
  const pc = pct(derived.wxTotal / Math.max(1, derived.baseTotal)), pf = pct(derived.wxFatal / Math.max(1, derived.baseFatal));
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  return (
    <div className="glass headline">
      <div className="hl-main">
        {n === 0 ? <>No {what}{roadTxt}{wxTxt}{dayTxt} {agg ? 'in 2025' : <>at <strong>{fmtHour(hour)}</strong> in 2025</>}</>
          : agg ? <>All day, <strong>{n.toLocaleString()}</strong> {whatN}{roadTxt}{wxTxt}{dayTxt} happened in 2025</>
          : <>At {fmtHour(hour)}, <strong>{n.toLocaleString()}</strong> {whatN}{roadTxt}{wxTxt}{dayTxt} happened in 2025</>}
      </div>
      <div className="hl-sub">
        {showFact && <div className="fact">{cap(WX_PHRASE[wx])}: {pc} of crashes{pc === pf ? ',' : ' but'} {pf} of fatal ones</div>}
        {!agg && rate && <span>That's {rate}, region-wide. </span>}
        {(derived.hourDeaths[worst] > 0 || derived.hourCounts[busy] > 0) && (
          <div className="jumps">
            {derived.hourDeaths[worst] > 0 && derived.hourCounts[busy] > 0 && worst === busy ? (
              <button className="jump" title="Deadliest and busiest time of day: move the clock to this hour"
                onClick={() => useStore.setState({ t: worst, playing: false })}>
                <span className="jt"><small>Deadliest and most crashes</small><span><b>{fmtHour(worst)}</b> · <b>{derived.hourDeaths[worst].toLocaleString()}</b> {pl(derived.hourDeaths[worst], 'death', 'deaths')} · <b>{derived.hourCounts[busy].toLocaleString()}</b> {pl(derived.hourCounts[busy], 'crash', 'crashes')}</span></span>
                <span className={'jgo' + (hour === worst ? ' here' : '')}>{hour === worst ? 'You are here' : 'Jump there →'}</span>
              </button>
            ) : <>
              {derived.hourDeaths[worst] > 0 && (
                <button className="jump" title="Deadliest time of day: move the clock to this hour"
                  onClick={() => useStore.setState({ t: worst, playing: false })}>
                  <span className="jt"><small>Deadliest</small><span><b>{fmtHour(worst)}</b> · <b>{derived.hourDeaths[worst].toLocaleString()}</b> {pl(derived.hourDeaths[worst], 'death', 'deaths')}</span></span>
                  <span className={'jgo' + (hour === worst ? ' here' : '')}>{hour === worst ? 'You are here' : 'Jump there →'}</span>
                </button>
              )}
              {derived.hourCounts[busy] > 0 && (
                <button className="jump blue" title="Most crashes time of day: move the clock to this hour"
                  onClick={() => useStore.setState({ t: busy, playing: false })}>
                  <span className="jt"><small>Most crashes</small><span><b>{fmtHour(busy)}</b> · <b>{derived.hourCounts[busy].toLocaleString()}</b> {pl(derived.hourCounts[busy], 'crash', 'crashes')}</span></span>
                  <span className={'jgo' + (hour === busy ? ' here' : '')}>{hour === busy ? 'You are here' : 'Jump there →'}</span>
                </button>
              )}
            </>}
          </div>
        )}
      </div>
    </div>
  );
}

const pl = (n: number, one: string, many: string) => (n === 1 ? one : many);
const VIEWS: { id: View; label: string }[] =[{ id: 'hex', label: 'Hex 3D' }, { id: 'points', label: 'Points' }, { id: 'heat', label: 'Heatmap' }];

function Controls({ derived }: { derived: Derived }) {
  const s = useStore();
  const open = s.panelOpen;
  const [copied, setCopied] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const agg = s.allDay && s.view !== 'points';
  const max = Math.max(agg ? derived.maxHexAll : derived.maxHexHour, 6);
  const risk = s.colorBy === 'risk' && s.wx > 0;
  const share = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setShowUrl(true); }
  };
  return (
    <>
      <button className="glass fab" onClick={() => s.set({ panelOpen: !open })}>{open ? 'Close' : 'Filters'}</button>
      <div className={'glass controls' + (open ? ' open' : '')}>
        <div className="sec"><div className="lbl">View</div>
        <div className="seg">
          {VIEWS.map((v) => <button key={v.id} className={s.view === v.id ? 'on' : ''} onClick={() => s.set({ view: v.id })}>{v.label}</button>)}
        </div>
        <label className="opac"><span>Layer opacity</span><input type="range" min={0} max={100} step={5} value={s.layerOpacity} onChange={(e) => s.set({ layerOpacity: +e.target.value })} aria-label="Layer opacity" /><b>{s.layerOpacity}%</b></label>
        </div>
        <div className="sec"><div className="lbl showlbl">Show on map{!s.types.every(Boolean) && <button className="linkbtn" onClick={() => s.set({ types: [true, true, true, true, true] })}>Show all</button>}</div>
        <div className="chips wrap types">
          {TYPES.map((t, k) => (
            <button key={t.id} className={'chip typechip' + (s.types[k] ? ' on' : '')} aria-pressed={s.types[k]} title="Click to turn on or off; double-click to show only this type"
              onClick={() => { const n = s.types.slice(); n[k] = !n[k]; if (n.some(Boolean)) s.set({ types: n }); }}
              onDoubleClick={() => s.set({ types: TYPES.map((_, j) => j === k) })}><i className={t.cls} />{t.label}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={s.unlit} onChange={(e) => s.set({ unlit: e.target.checked })} /> Only dark, unlit roads</label>
        </div>
        <div className="sec"><div className="lbl">Road type</div>
        <div className="seg road">
          {ROADS.map((r) => <button key={r.id} title={r.label} className={s.road === r.id ? 'on' : ''} onClick={() => s.set({ road: r.id })}>{r.id === 'hwy' ? 'Highways' : r.label}</button>)}
        </div>
        </div>
        <div className="sec"><div className="lbl">Weekday</div>
        <div className="days">
          <button className={'chip' + (s.days.every(Boolean) ? ' on' : '')} onClick={() => s.set({ days: new Array(7).fill(true) })}>All</button>
          {DOW.map((d, i) => (
            <button key={d} className={'chip' + (!s.days.every(Boolean) && s.days[i] ? ' on' : '')} onClick={() => s.toggleDay(i)}>{d.slice(0, 1) + d.slice(1).toLowerCase()}</button>
          ))}
        </div></div>
        <div className="sec">
        <AggRow />
        <label className="check"><input type="checkbox" checked={s.dayNight} onChange={(e) => s.set({ dayNight: e.target.checked })} /> Day/night map (follows the clock)</label>
        </div>
        {s.wx > 0 && s.view === 'hex' && (
          <div className="sec">
            <div className="lbl">Hex colour</div>
            <div className="seg">
              <button className={!risk ? 'on' : ''} onClick={() => s.set({ colorBy: 'count' })}>Crash count</button>
              <button className={risk ? 'on' : ''} onClick={() => s.set({ colorBy: 'risk' })}>Relative risk</button>
            </div>
          </div>
        )}
        {s.view === 'hex' && (
          <div className="sec hexsize">
            <div className="lbl">Hex size</div>
            <div className="seg">
              {([['auto', 'Auto'], ['fine', 'Fine'], ['std', 'Standard']] as const).map(([id, l]) => <button key={id} className={s.hexSize === id ? 'on' : ''} onClick={() => s.set({ hexSize: id })}>{l}</button>)}
            </div>
          </div>
        )}
        {s.view === 'hex' && (
          <div className="hlegend">
            <div className={'bar' + (risk ? ' risk' : '')} />
            <div className="bl"><span>{risk ? 'less risky' : 'few'}</span><span>{risk ? 'as usual' : ''}</span><span>{risk ? 'riskier in ' + WX_LABEL[s.wx].toLowerCase() : 'many'}</span></div>
            <div className="hint">Height = crashes per hex (~{derived.res === 7 ? '1.5' : derived.res === 9 ? '0.2' : '0.6'} mi across). Tallest{agg ? '' : ' at any hour'}: {max}.{risk ? ' Uses all-day hex shares. Grey hexes have too few crashes to judge.' : ''}</div>
          </div>
        )}
        <div className="sec"><button className="share" onClick={share}>{copied ? 'Link copied' : 'Share this view'}</button>
        {showUrl && <input className="urlbox" readOnly value={location.href} onFocus={(e) => e.currentTarget.select()} />}
        <div className="hint">Click the map to drop a pin.</div></div>
      </div>
    </>
  );
}

function PinCard({ crashes }: { crashes: Crashes }) {
  const pin = useStore((s) => s.pin);
  const stats = useMemo(() => (pin ? pinStats(crashes, pin.lat, pin.lon) : null), [crashes, pin]);
  if (!pin || !stats) return null;
  const max = Math.max(1, ...stats.hours);
  return (
    <div className="glass pincard">
      <button className="x" aria-label="Close pin" onClick={() => useStore.getState().set({ pin: null })}>×</button>
      <div className="pt" title={pin.label}>Within 1 mile of {pin.label ? pin.label : 'your pin'}</div>
      <div className="pcoord">{pin.lat.toFixed(4)}, {pin.lon.toFixed(4)} in 2025</div>
      <div className="pstats">
        <div><b>{stats.crashes.toLocaleString()}</b><span>{pl(stats.crashes, 'crash', 'crashes')}</span></div>
        <div><b>{stats.injuries.toLocaleString()}</b><span>{pl(stats.injuries, 'injury', 'injuries')}</span></div>
        <div><b>{stats.deaths.toLocaleString()}</b><span>{pl(stats.deaths, 'death', 'deaths')}</span></div>
      </div>
      {stats.crashes > 0 ? <>
        <div className="spark">{stats.hours.map((v, h) => <i key={h} className={h === stats.worstHour ? 'w' : ''} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />)}</div>
        <div className="pworst">Worst hour: <b>{fmtHour(stats.worstHour)}</b> ({stats.hours[stats.worstHour]} {pl(stats.hours[stats.worstHour], 'crash', 'crashes')})</div>
      </> : <div className="pworst">No crashes recorded here. Try a busier spot.</div>}
    </div>
  );
}

function ClockPanel({ derived }: { derived: Derived }) {
  const t = useStore((s) => s.t);
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const wx = useStore((s) => s.wx);
  const set = useStore((s) => s.set);
  const dnActive = useStore((s) => s.dayNight && !(s.allDay && s.view !== 'points'));
  const clockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = clockRef.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--clock-h', el.offsetHeight + 'px'));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const hr = Math.floor(t) % 24, fr = t - Math.floor(t);
  let c = derived.hourCounts[hr] * fr, d = derived.hourDeaths[hr] * fr;
  for (let h = 0; h < hr; h++) { c += derived.hourCounts[h]; d += derived.hourDeaths[h]; }
  return (
    <div className="glass clock" ref={clockRef}>
      <div className="wxrow">
        {WX_LABEL.map((l, i) => (
          <button key={l} className={'wx' + (wx === i ? ' on' : '')} onClick={() => set({ wx: i })} aria-label={i === 0 ? 'All' : l}>{i === 0 ? 'All' : l}</button>
        ))}
      </div>
      <div className="crow">
        <button className="play" onClick={() => set({ playing: !playing })} aria-label={playing ? 'Pause' : 'Play'}>{playing ? <svg viewBox="0 0 16 16" width="14" height="14"><rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor" /><rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor" /></svg> : <svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 2.2v11.6L13.5 8z" fill="currentColor" /></svg>}</button>
        <div className="time">
          <div><SunMoon t={t} />{fmtClock(t)}<small>{dnActive && isLightT(t) ? 'day' : 'night'}</small></div>
          <div className="tally" title="Added up across all 365 days of 2025, from 12 AM to the time shown"><span className="tl"><span className="long">All of 2025, 12 AM to now:</span><span className="short">2025, 12 AM to now:</span></span> <span className="nb"><b>{Math.round(c).toLocaleString()}</b> {pl(Math.round(c), 'crash', 'crashes')}</span> · <span className="nb"><b>{Math.round(d).toLocaleString()}</b> {pl(Math.round(d), 'death', 'deaths')}</span></div>
        </div>
        <div className="seg speeds">
          {SPEEDS.map((v) => <button key={v} className={speed === v ? 'on' : ''} onClick={() => set({ speed: v })}>{v}x</button>)}
        </div>
      </div>
      <input className="slider" type="range" min={0} max={23.99} step={0.01} value={t} onChange={(e) => set({ t: parseFloat(e.target.value) })} aria-label="Time of day" />
      <HeatStrip derived={derived} />
    </div>
  );
}

function SunMoon({ t }: { t: number }) {
  const dn = useStore((s) => s.dayNight && !(s.allDay && s.view !== 'points'));
  const d = dn && isLightT(t) ? 1 : 0;
  return (
    <span className="sunmoon" title={d > 0.5 ? 'Daytime' : 'Night'}>
      <svg viewBox="0 0 24 24" style={{ opacity: d, transform: `rotate(${d * 60}deg)`, transition: 'opacity .4s, transform .4s' }}><circle cx="12" cy="12" r="4.6" fill="#e3a93f" /><g stroke="#e3a93f" strokeWidth="2" strokeLinecap="round">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <line key={a} x1="12" y1="2.2" x2="12" y2="4.6" transform={`rotate(${a} 12 12)`} />)}</g></svg>
      <svg viewBox="0 0 24 24" style={{ opacity: 1 - d, transition: 'opacity .4s' }}><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" fill="#aab6cc" /></svg>
    </span>
  );
}

function lerpC(x: number, st: number[][]) {
  const p = Math.min(1, Math.max(0, x)) * (st.length - 1), i = Math.min(st.length - 2, Math.floor(p)), f = p - i;
  return st[i].map((v, k) => Math.round(v + (st[i + 1][k] - v) * f)).join(',');
}

const Cells = memo(function Cells({ grid, light }: { grid: Uint32Array; light: boolean }) {
  let max = 1;
  for (let i = 0; i < 168; i++) if (grid[i] > max) max = grid[i];
  const out = [];
  for (let i = 0; i < 168; i++) {
    const x = Math.sqrt(grid[i] / max);
    const bg = light ? `rgb(${lerpC(x, [[225, 232, 241], [246, 224, 138], [240, 169, 60], [220, 90, 42], [142, 27, 42]])})` : `rgba(${lerpC(x, [[34, 40, 56], [120, 60, 130], [236, 150, 66]])},${0.3 + 0.7 * x})`;
    out.push(<i key={i} style={{ background: bg }} title={`${DOW[Math.floor(i / 24)]} ${fmtHour(i % 24)}: ${grid[i].toLocaleString()}`} />);
  }
  return <div className="cells">{out}</div>;
});

function HeatStrip({ derived }: { derived: Derived }) {
  const t = useStore((s) => s.t);
  const days = useStore((s) => s.days);
  const toggleDay = useStore((s) => s.toggleDay);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const scrub = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const h = Math.min(23.99, Math.max(0, ((e.clientX - r.left) / r.width) * 24));
    useStore.setState({ t: Math.floor(h) + 0.02 });
  };
  const allSel = days.every(Boolean);
  const dnOn = useStore((s) => s.dayNight);
  const light = useStore((s) => s.dayNight && !(s.allDay && s.view !== 'points') && isLightT(s.t));
  const lab = (h: number, txt: string, k: 'l' | 'c' | 'r') => (
    <span key={txt} className={'h-' + k} style={k === 'c' ? { left: `${((h + 0.5) / 24) * 100}%` } : undefined}>{txt}</span>
  );
  return (
    <div className="strip">
      <div className="rowlbl">
        {DOW2.map((d, i) => <button key={d} className={!allSel && days[i] ? 'on' : ''} onClick={() => toggleDay(i)}>{d}</button>)}
      </div>
      <div>
        <div className="grid" ref={box}
          onPointerDown={(e) => { drag.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); scrub(e); }}
          onPointerMove={(e) => { if (drag.current) scrub(e); }}
          onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
          <Cells grid={derived.grid} light={light} />
          <div className="dim">
            {days.map((d, i) => <div key={i} className={d ? '' : 'off'} />)}
          </div>
          <div className="playhead" style={{ left: `${(t / 24) * 100}%` }} />
        </div>
        <div className="hrs">{lab(0, '12a', 'l')}{lab(6, '6a', 'c')}{lab(12, '12p', 'c')}{lab(18, '6p', 'c')}{lab(23, '11p', 'r')}</div>
      </div>
    </div>
  );
}
