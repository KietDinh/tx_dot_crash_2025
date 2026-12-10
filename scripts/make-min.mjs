// One-off: trims public/data/crashes.csv into public/data/crashes_min.csv (only the columns the app needs).
import fs from 'fs';
import Papa from 'papaparse';
const DOW = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
// road_cls_id comes from the original CRIS export (1 Interstate, 2 US/state hwy, 3 FM, 4 County, 5 City, 6 Tollway, 7 Other, 8 Toll bridge)
const SRC = process.env.CRASH_SRC || 'C:/Users/kd61/Downloads/upkg_nlk562ozpp8d_TxDOT_Crash_2025_v1_CSV/vi_cris_crashes_geo_25.csv';
const roadOf = new Map();
for (const r of Papa.parse(fs.readFileSync(SRC, 'utf8'), { header: true, skipEmptyLines: true }).data) roadOf.set(r.crash_id, parseInt(r.road_cls_id));
const unmatched = [];
const rows = Papa.parse(fs.readFileSync('public/data/crashes.csv', 'utf8'), { header: true, skipEmptyLines: true }).data;
const out = ['lat,lon,h,d,s,f,dc,ic,hx,w,rc'];
const wmap = (w) => (w === 'CLEAR' ? 1 : w === 'CLOUDY' ? 2 : w === 'RAIN' || w === 'SLEET/HAIL' ? 3 : w === 'FOG' ? 4 : w === 'SNOW' || w === 'BLOWING SAND/SNOW' ? 5 : 0);
for (const r of rows) {
  const lat = parseFloat(r.lat), lon = parseFloat(r.lon), h = parseInt(r.crash_hour), d = DOW.indexOf(r.day_of_week);
  if (!isFinite(lat) || !isFinite(lon) || !(h >= 0 && h < 24) || d < 0 || !r.h3_8) continue;
  const rc = roadOf.get(r.crash_id);
  if (!(rc >= 1 && rc <= 8)) { unmatched.push(r.crash_id); continue; }
  const s = r.severity || '';
  const sev = s.startsWith('FATAL') ? 4 : s.startsWith('SUSPECTED SERIOUS') ? 3 : s.startsWith('SUSPECTED MINOR') ? 2 : s.startsWith('POSSIBLE') ? 1 : 0;
  const f = (r.has_ped === '1' ? 1 : 0) | (r.has_bike === '1' ? 2 : 0) | (r.lighting === 'DARK, NOT LIGHTED' ? 4 : 0);
  out.push([lat, lon, h, d, sev, f, parseInt(r.death_cnt) || 0, parseInt(r.injury_cnt) || 0, r.h3_8, wmap(r.weather), rc].join(','));
}
fs.writeFileSync('public/data/crashes_min.csv', out.join('\n'));
console.log('rows', out.length - 1, 'unmatched', unmatched.length, unmatched.slice(0, 20).join(','));
