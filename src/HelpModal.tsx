import { useEffect, useRef, useState } from 'react';

const QA: { q: string; steps: string[] }[] = [
  { q: 'What hour has the most crashes or deaths?', steps: ['Press Play, or drag the Time of day slider or the 7x24 strip.', 'The headline shows the crash count for that hour.', 'Click Most crashes time of day or Deadliest time of day to jump to that hour. Both follow your current filters.'] },
  { q: 'How does a Friday night compare with a Monday morning?', steps: ['In Filters, under Weekday, pick Fri (or click a day label on the strip).', 'Set the clock to 10 PM and read the headline.', 'Pick Mon, set 8 AM, and compare.'] },
  { q: 'Where are the hotspots at a given hour?', steps: ['In Filters, under View, choose Hex 3D, Points or Heatmap.', 'Scrub the clock; taller or brighter areas have more crashes.'] },
  { q: 'What happened within 1 mile of a place I care about?', steps: ['Type an address and press Drop pin, or click the map.', 'Read the pin card: crashes, injuries, deaths, and the worst hour.'] },
  { q: 'Where are fatal, pedestrian, cyclist or unlit-road crashes?', steps: ['In Filters, under Show on map, turn on only Fatal, Serious, Pedestrian, Cyclist or Other; tick Only dark, unlit roads for unlit roads.'] },
  { q: 'How do crashes on highways compare with other roads?', steps: ['In Filters, under Road type, choose Freeways, highways & tollways or Other roads. Farm-to-market roads count as other roads.'] },
  { q: 'How do I rotate or tilt the map?', steps: ['On a computer, drag the round Rotate dial (bottom right) with the left mouse button: left or right turns the map, up or down tilts it. On a touch screen, twist and drag with two fingers.', 'Turn on Rotate mode to rotate by dragging the map itself.', 'Click N to point north up again.'] },
  { q: 'Does weather matter?', steps: ['Pick All, Clear, Cloudy, Rain, Fog or Snow in the weather row above the clock.', 'The headline fact compares shares, e.g. "In rain: X% of crashes but Y% of fatal ones".'] },
  { q: 'Which places get worse in the rain than normal?', steps: ['Pick a weather in the weather row above the clock.', 'In Filters, choose Hex 3D under View, then Relative risk under Hex colour.', 'Red hexes are riskier than usual; grey hexes have too few crashes to judge.'] },
  { q: 'How many crashes and deaths add up by a given time?', steps: ['Read the line under the clock: all 2025 crashes and deaths added up from 12 AM to the chosen time.'] },
  { q: 'How many crashes happen over the whole day?', steps: ['In Filters, tick Aggregate all 24 hours (hex and heatmap views).', 'It sums the whole day and holds the night map.'] },
  { q: 'How do I share what I am looking at?', steps: ['In Filters, click Share this view to copy a link to what you see.'] },
];

export default function HelpModal() {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); btn.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const f = Array.from(box.current.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || a === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open]);

  return (
    <>
      <button ref={btn} className={'helpbtn' + (open ? ' hide' : '')} aria-label="Help: what can this app answer?" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M9.2 9.3a2.9 2.9 0 1 1 4.4 2.5c-1 .6-1.6 1.2-1.6 2.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /><circle cx="12" cy="17.8" r="1.4" fill="currentColor" /></svg>
      </button>
      {open && (
        <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close(); } }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="help-title" ref={box} tabIndex={-1}>
            <button className="modal-x" aria-label="Close help" onClick={close}>×</button>
            <h2 id="help-title">What this app answers</h2>
            <p className="modal-intro">Everything shows all of 2025 added together, so the clock shows a typical day, not one date.</p>
            <p className="modal-intro"><b>Filters</b> is the settings panel at the top right of the screen (View, Show on map, Weekday and more). On a small screen it is hidden; tap the Filters button to open it.</p>
            <div className="qa">
              {QA.map((x) => (
                <section key={x.q}>
                  <h3>{x.q}</h3>
                  <ol>{x.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                </section>
              ))}
            </div>
            <p className="modal-not"><b>Not covered:</b> no date or month filter, no causes (speeding, DWI), no driver or vehicle details, no per-road rankings, no per-person risk. It is one year of counts.</p>
            <p className="modal-src">Data: <a href="https://www.kinderudp.org/#/datasetCatalog/nlk562ozpp8d" target="_blank" rel="noopener noreferrer">TxDOT Crash Records, 2025, via the Urban Data Platform</a></p>
          </div>
        </div>
      )}
    </>
  );
}
