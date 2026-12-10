import { useEffect, useRef } from 'react';
import { useStore } from './store';

function Rain({ snow }: { snow?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    let w = 0, h = 0, raf = 0;
    const dpr = 1;
    const resize = () => { w = cv.clientWidth; h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    resize();
    requestAnimationFrame(resize);
    window.addEventListener('resize', resize);
    const N = 170; const view0 = () => useStore.getState().view;
    const drops = Array.from({ length: N }, () => ({ x: Math.random() * 1.2, y: Math.random(), l: 12 + Math.random() * 26, v: 0.7 + Math.random() * 0.9, a: 0.4 + Math.random() * 0.5 }));
    let last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      const light = document.documentElement.dataset.theme === 'light';
      if (snow) {
        ctx.fillStyle = light ? 'rgba(60,84,124,1)' : 'rgba(255,255,255,.85)';
        for (let k = 0; k < 140; k++) { const d = drops[k];
          d.y += d.v * dt * 0.18; d.x += Math.sin(now / 900 + k) * dt * 0.02 - dt * 0.01;
          if (d.y > 1.05) { d.y = -0.05; d.x = Math.random() * 1.2; }
          ctx.beginPath(); ctx.arc(d.x * w, d.y * h, (1.4 + d.a * 1.8) * 1.3, 0, 6.283); ctx.fill(); }
        return;
      }
      const cnt = view0() === 'heat' ? 110 : N;
      for (let k = 0; k < cnt; k++) { const d = drops[k];
        d.y += d.v * dt * 1.5; d.x -= d.v * dt * 0.18;
        if (d.y > 1.05) { d.y = -0.05; d.x = Math.random() * 1.2; }
        const x = d.x * w, y = d.y * h;
        ctx.strokeStyle = light ? `rgba(34,66,120,${0.5 + d.a * 0.35})` : `rgba(160,195,235,${d.a * 0.8})`;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - d.l * 0.14, y + d.l); ctx.stroke();
      }
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, []);
  return <canvas ref={ref} className="fx-rain" />;
}

export default function WeatherFx() {
  const wx = useStore((s) => s.wx);
  useEffect(() => {
    document.body.dataset.wx = String(wx);
    return () => { delete document.body.dataset.wx; };
  }, [wx]);
  const horizon = <div className="fx horizon" />;
  if (wx === 3) return <>{horizon}<div className="fx fx-tint-rain" /><Rain /></>;
  if (wx === 4) return <>{horizon}<div className="fx fx-fog" /><div className="fx fx-fog2" /></>;
  if (wx === 5) return <>{horizon}<div className="fx fx-cloud" /><Rain snow /></>;
  if (wx === 2) return <>{horizon}<div className="fx fx-cloud" /><div className="fx fx-cloud2" /></>;
  return horizon;
}
