import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from './store';

const TEXT = 'Points view shows each crash at the hour it happened, so you can watch a typical day unfold. Adding all 24 hours would stack about 150,000 dots on top of each other and hide the pattern. Switch to Hex 3D or Heatmap to see the whole day at once.';

/** "Aggregate all 24 hours" checkbox; in Points view it is disabled and an info popover explains why. */
export default function AggRow() {
  const view = useStore((s) => s.view);
  const allDay = useStore((s) => s.allDay);
  const disabled = view === 'points';
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, w: 260 });
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const hideT = useRef(0);

  const show = () => {
    clearTimeout(hideT.current);
    const r = btn.current?.getBoundingClientRect(); if (!r) return;
    const w = Math.min(264, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2));
    setPos({ left, top: r.bottom + 8, w }); setOpen(true);
  };
  const hide = () => { clearTimeout(hideT.current); setOpen(false); setPinned(false); };
  const hoverOut = () => { if (!pinned) { clearTimeout(hideT.current); hideT.current = window.setTimeout(() => setOpen(false), 180); } };

  useEffect(() => { if (!disabled) hide(); }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { hide(); btn.current?.focus(); } };
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) hide(); };
    const away = () => hide();
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', down); window.addEventListener('resize', away);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', down); window.removeEventListener('resize', away); };
  }, [open]);
  useEffect(() => () => clearTimeout(hideT.current), []);

  const toggle = () => { if (open && pinned) hide(); else { show(); setPinned(true); } };
  return (
    <div className={'aggrow' + (disabled ? ' disabled' : '')} title={disabled ? 'Not available in Points view. Click the (i) for why.' : undefined}
      onMouseEnter={disabled ? show : undefined} onMouseLeave={disabled ? hoverOut : undefined}>
      <label className={'check' + (disabled ? ' disabled' : '')} onClick={disabled ? (e) => { e.preventDefault(); toggle(); } : undefined}>
        <input type="checkbox" disabled={disabled} checked={allDay && !disabled} onChange={(e) => useStore.getState().set({ allDay: e.target.checked })} /> Aggregate all 24 hours
      </label>
      {disabled && (
        <button ref={btn} type="button" className="infobtn" aria-label="Why is this unavailable in Points view?" aria-expanded={open} aria-haspopup="dialog"
          onClick={toggle} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) { show(); setPinned(true); } }}>i</button>
      )}
      {disabled && open && createPortal(
        <div ref={pop} className="infopop" role="dialog" aria-label="Why Aggregate is unavailable in Points view" style={{ left: pos.left, top: pos.top, width: pos.w }}
          onMouseEnter={() => clearTimeout(hideT.current)} onMouseLeave={hoverOut}>
          <p>{TEXT}</p>
          <button type="button" className="infoact" onClick={() => { useStore.getState().set({ view: 'hex', allDay: true }); hide(); }}>Switch to Hex 3D</button>
        </div>, document.body)}
    </div>
  );
}
