// Asteroid close approaches for the next 7 days (NASA NeoWs).
import { esc } from './data.js';

export const neo = { list: [], ready: false };

export function parseFeed(feed) {
  const list = [];
  for (const day of Object.values(feed?.near_earth_objects || {})) {
    for (const a of day) {
      const ca = (a.close_approach_data || []).find(c => c.orbiting_body === 'Earth') || a.close_approach_data?.[0];
      if (!ca) continue;
      const dm = a.estimated_diameter?.meters || {};
      list.push({
        id: a.id, name: a.name.replace(/[()]/g, '').trim(), url: a.nasa_jpl_url,
        time: ca.epoch_date_close_approach || Date.parse(ca.close_approach_date),
        dateText: ca.close_approach_date_full || ca.close_approach_date,
        ld: +ca.miss_distance.lunar, km: +ca.miss_distance.kilometers,
        kms: +ca.relative_velocity.kilometers_per_second,
        dmin: dm.estimated_diameter_min, dmax: dm.estimated_diameter_max,
        hazardous: !!a.is_potentially_hazardous_asteroid, sentry: !!a.is_sentry_object,
      });
    }
  }
  return list.sort((p, q) => p.time - q.time);
}

export function neoSummary(list) {
  if (!list.length) return null;
  const by = f => list.reduce((m, a) => (f(a) > f(m) ? a : m), list[0]);
  return {
    total: list.length,
    hazardous: list.filter(a => a.hazardous).length,
    insideMoon: list.filter(a => a.ld < 1).length,
    closest: by(a => -a.ld), largest: by(a => a.dmax || 0), fastest: by(a => a.kms),
  };
}

const fmt = (n, d = 0) => Number(n).toLocaleString('en-AU', { maximumFractionDigits: d, minimumFractionDigits: d });
export const size = a => a.dmax ? `${fmt(a.dmin)}–${fmt(a.dmax)} m` : '—';

export function renderNEO(list) {
  neo.list = list; neo.ready = true;
  const s = neoSummary(list);
  const stats = document.getElementById('neo-stats');
  if (!s) { stats.innerHTML = '<p class="muted">No close approaches returned for this week.</p>'; return; }
  stats.innerHTML = [
    ['Close approaches, next 7 days', fmt(s.total)],
    ['Potentially hazardous', fmt(s.hazardous)],
    ['Closest', `${fmt(s.closest.ld, 1)} LD`, esc(s.closest.name)],
    ['Fastest', `${fmt(s.fastest.kms, 1)} km/s`, esc(s.fastest.name)],
  ].map(([l, v, sub]) => `<div class="stat"><div class="stat-v">${v}</div><div class="stat-l">${l}${sub ? `<br><span class="muted">${sub}</span>` : ''}</div></div>`).join('');

  const tb = document.querySelector('#neo-table tbody');
  tb.innerHTML = list.slice().sort((a, b) => a.ld - b.ld).map(a => `<tr${a.hazardous ? ' class="haz"' : ''}>
    <td><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a>${a.hazardous ? ' <span class="tag haz">Hazardous class</span>' : ''}</td>
    <td class="nowrap">${esc(a.dateText)} UTC</td>
    <td class="num">${fmt(a.ld, 2)}</td><td class="num">${fmt(a.km / 1e6, 2)}</td>
    <td class="num">${fmt(a.kms, 1)}</td><td class="num nowrap">${esc(size(a))}</td></tr>`).join('');
  drawLadder();
  const more = document.getElementById('neo-more');
  more.hidden = list.length <= 10; more.textContent = 'Show all ' + list.length;
}

// Distance ladder: each asteroid on a log scale of lunar distances
export function drawLadder() {
  const s = document.getElementById('neo-ladder'); if (!s || !neo.list.length) return;
  const W = s.clientWidth, H = s.clientHeight; if (!W) return;
  const pad = { l: 12, r: 12, t: 26, b: 34 };
  const lo = Math.log10(0.05), hi = Math.log10(Math.max(100, ...neo.list.map(a => a.ld)));
  const X = ld => pad.l + (Math.log10(Math.max(ld, 0.05)) - lo) / (hi - lo) * (W - pad.l - pad.r);
  const ticks = [0.1, 1, 10, 100].filter(t => Math.log10(t) <= hi);
  const maxD = Math.max(...neo.list.map(a => a.dmax || 1));
  const closest = neo.list.reduce((m, a) => a.ld < m.ld ? a : m, neo.list[0]);
  const rows = Math.max(1, Math.floor((H - pad.t - pad.b) / 14));
  let out = ticks.map(t => `<line x1="${X(t)}" x2="${X(t)}" y1="${pad.t - 6}" y2="${H - pad.b}" class="grid"/>
    <text x="${X(t)}" y="${H - pad.b + 18}" text-anchor="middle" class="axis">${W < 520 ? t : t + ' LD'}</text>`).join('');
  out += `<line x1="${X(1)}" x2="${X(1)}" y1="${pad.t - 6}" y2="${H - pad.b}" class="moon"/>
    <text x="${X(1) + 8}" y="${pad.t - 10}" class="axis moon-t">Moon’s distance</text>`;
  if (closest) out += `<text x="${Math.min(X(closest.ld) + 12, W - 140)}" y="${H - pad.b - 8}" class="axis" style="fill:var(--ice)">Closest: ${esc(closest.name)}</text>`;
  neo.list.forEach((a, i) => {
    const r = 2.5 + 7 * Math.sqrt((a.dmax || 1) / maxD);
    const y = pad.t + 8 + (i % rows) * ((H - pad.t - pad.b - 16) / Math.max(1, rows - 1));
    const cls = a === closest ? 'dot near' : a.hazardous ? 'dot haz' : 'dot';
    out += `<circle cx="${X(a.ld)}" cy="${y}" r="${r}" class="${cls}"><title>${esc(a.name)}: ${fmt(a.ld, 2)} LD, ${esc(size(a))}</title></circle>`;
  });
  s.innerHTML = out;
}
