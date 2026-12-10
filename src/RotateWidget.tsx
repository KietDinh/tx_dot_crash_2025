import { useEffect, useRef } from 'react';
import { DEFAULT_PITCH, MAX_PITCH, normBearing, useCam } from './camera';

const clampP = (p: number) => Math.max(0, Math.min(MAX_PITCH, p));
const cam = () => useCam.getState();

export default function RotateWidget() {
  const bearing = useCam((s) => s.bearing);
  const pitch = useCam((s) => s.pitch);
  const rotateMode = useCam((s) => s.rotateMode);
  const used = useCam((s) => s.used);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--rt-h', el.offsetHeight + 'px'));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const drag = useRef<{ x: number; y: number; b: number; p: number } | null>(null);
  const target = useRef({ b: 0, p: DEFAULT_PITCH });
  const markUsed = () => { if (!cam().used) cam().set({ used: true }); };
  const put = (b: number, p: number, ms: number) => {
    target.current = { b, p: clampP(p) }; markUsed();
    if (!ms) cam().set({ bearing: b, pitch: clampP(p) }); // an instant set raises no deck view-state event, so mirror it here
    cam().send({ kind: 'set', bearing: b, pitch: clampP(p), ms });
  };
  const sync = () => { target.current = { b: cam().bearing, p: cam().pitch }; };

  // dial drag: horizontal = bearing (1 degree per 1.5 px), vertical = tilt (drag up tilts more)
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, b: cam().bearing, p: cam().pitch };
    markUsed();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    put(d.b + (e.clientX - d.x) / 1.5, d.p + (d.y - e.clientY) / 1.5, 0);
  };
  const up = () => { drag.current = null; };
  const key = (e: React.KeyboardEvent) => {
    const st = e.shiftKey ? 15 : 5; sync();
    const { b, p } = target.current;
    if (e.key === 'ArrowLeft') put(b - st, p, 120);
    else if (e.key === 'ArrowRight') put(b + st, p, 120);
    else if (e.key === 'ArrowUp') put(b, p + st, 120);
    else if (e.key === 'ArrowDown') put(b, p - st, 120);
    else if (e.key === 'Home' || e.key === 'n' || e.key === 'N') put(0, p, 500);
    else return;
    e.preventDefault();
  };

  const north = () => { sync(); put(0, target.current.p, 500); };
  const reset = () => { markUsed(); cam().send({ kind: 'reset', ms: 1500 }); };

  const bn = normBearing(bearing);
  const tiltAng = 50 - (pitch / MAX_PITCH) * 100; // gauge dot angle in degrees from 3 o'clock; up = more tilt
  const pt = (a: number) => `${50 + 47 * Math.cos((a * Math.PI) / 180)} ${50 - 47 * Math.sin((a * Math.PI) / 180)}`;
  const [gx, gy] = pt(tiltAng).split(' ');
  return (
    <div ref={root} className={'rt' + (used ? '' : ' cue')} role="group" aria-label="Rotate and tilt the map">
      <div className="rt-main">
        <div className="dial-wrap">
          <div className="dial" tabIndex={0} role="application" aria-label={`Rotate dial. Bearing ${Math.round(bn)} degrees, tilt ${Math.round(pitch)} degrees. Arrow keys rotate and tilt, Home points north up.`}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="39" className="d-face" />
              <circle cx="50" cy="50" r="39" className="d-ring" />
              {Array.from({ length: 24 }, (_, i) => <line key={i} x1="50" y1={i % 6 === 0 ? 14 : 16} x2="50" y2="19.5" className="d-tick" transform={`rotate(${i * 15} 50 50)`} />)}
              <path d={`M ${pt(50)} A 47 47 0 0 0 ${pt(-50)}`} className="d-track" />
              <circle cx={gx} cy={gy} r="4.2" className="d-dot" />
              <g transform={`rotate(${-bn} 50 50)`}>
                <path d="M50 22 L57 52 L43 52 Z" className="d-north" />
                <path d="M50 78 L57 52 L43 52 Z" className="d-south" />
                <circle cx="50" cy="50" r="3.2" className="d-hub" />
              </g>
            </svg>
            <button className="d-n" aria-label="Point north up" title="Click N to point north up" onPointerDown={(e) => e.stopPropagation()} onClick={north}
              style={{ transform: `rotate(${-bn}deg) translateY(calc(var(--nr, 33px) * -1)) rotate(${bn}deg)` }}>N</button>
          </div>
        </div>
      </div>
      <div className="rt-foot">
        <button className={'rt-mode' + (rotateMode ? ' on' : '')} aria-pressed={rotateMode} onClick={() => { markUsed(); cam().set({ rotateMode: !rotateMode }); }}>
          <span className="long">Drag map to rotate</span><span className="short">Rotate map</span>
        </button>
        <button className="rt-reset" onClick={reset} title="Restore the starting view">Reset view</button>
      </div>
      {rotateMode && <div className="rt-hint" role="status">Rotate mode on - click again to pan</div>}
    </div>
  );
}
