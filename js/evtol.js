// Low-altitude airspace monitor: real ADS-B aircraft from OpenSky over an
// Australian city, the layer future eVTOL air taxis would share.
import { loadAircraft, setStatus, esc } from './data.js';

export const CITIES = {
  brisbane: { name: 'Brisbane', c: [-27.47, 153.03], box: { s: -27.85, n: -27.1, w: 152.7, e: 153.4 },
    corridors: [[[-27.468, 153.024], [-27.384, 153.118]], [[-27.468, 153.024], [-27.502, 153.101]], [[-27.468, 153.024], [-27.499, 152.973]]],
    corridorNames: ['CBD – Brisbane Airport', 'CBD – Carindale', 'CBD – Indooroopilly'] },
  sydney: { name: 'Sydney', c: [-33.87, 151.1], box: { s: -34.2, n: -33.55, w: 150.6, e: 151.45 },
    corridors: [[[-33.869, 151.209], [-33.94, 151.175]], [[-33.869, 151.209], [-33.815, 151.003]], [[-33.815, 151.003], [-33.885, 150.72]]],
    corridorNames: ['CBD – Sydney Airport', 'CBD – Parramatta', 'Parramatta – Western Sydney Airport'] },
  melbourne: { name: 'Melbourne', c: [-37.82, 144.98], box: { s: -38.15, n: -37.5, w: 144.6, e: 145.35 },
    corridors: [[[-37.814, 144.963], [-37.669, 144.841]], [[-37.814, 144.963], [-37.976, 145.102]]],
    corridorNames: ['CBD – Melbourne Airport', 'CBD – Moorabbin'] },
  perth: { name: 'Perth', c: [-31.95, 115.86], box: { s: -32.25, n: -31.65, w: 115.6, e: 116.2 },
    corridors: [[[-31.952, 115.861], [-31.94, 115.967]], [[-31.952, 115.861], [-32.056, 115.745]]],
    corridorNames: ['CBD – Perth Airport', 'CBD – Fremantle'] },
  adelaide: { name: 'Adelaide', c: [-34.93, 138.6], box: { s: -35.2, n: -34.65, w: 138.35, e: 138.85 },
    corridors: [[[-34.929, 138.601], [-34.945, 138.531]], [[-34.929, 138.601], [-34.793, 138.633]]],
    corridorNames: ['CBD – Adelaide Airport', 'CBD – Parafield'] },
};

export const air = { city: 'brisbane', all: [], low: [], flags: [], nearCorr: 0, ceiling: 1500, simulated: false, updated: null };
const listeners = new Set();
export const onAir = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn(air));

const R = 6371e3, rad = d => d * Math.PI / 180;
export function hav(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// distance (m) from point p to segment a-b, local flat approximation
export function segDist(p, a, b) {
  const k = Math.cos(rad(p[0])), toXY = q => [rad(q[1]) * k * R, rad(q[0]) * R];
  const [px, py] = toXY(p), [ax, ay] = toXY(a), [bx, by] = toXY(b);
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

// OpenSky state vector -> aircraft record
export function toAircraft(s) {
  return { id: s[0], call: (s[1] || '').trim() || s[0], country: s[2], lon: s[5], lat: s[6],
    alt: s[13] ?? s[7], ground: s[8], kmh: s[9] != null ? s[9] * 3.6 : null, track: s[10], vr: s[11] };
}

// Proximity check: pairs closer than hMax metres horizontally and vMax vertically
export function proximity(list, hMax = 1500, vMax = 150) {
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const h = hav([a.lat, a.lon], [b.lat, b.lon]);
    const v = Math.abs((a.alt || 0) - (b.alt || 0));
    if (h < hMax && v < vMax) out.push({ a, b, h, v });
  }
  return out.sort((p, q) => p.h - q.h);
}

export function analyse(list, city, ceiling) {
  const airborne = list.filter(a => !a.ground && a.lat != null && a.lon != null);
  const low = airborne.filter(a => a.alt != null && a.alt <= ceiling);
  const c = CITIES[city];
  let near = 0;
  for (const a of low) {
    a.corr = Math.min(...c.corridors.map(([p, q]) => segDist([a.lat, a.lon], p, q)));
    if (a.corr < 1000) near++;
  }
  return { all: airborne, low, flags: proximity(low), nearCorr: near };
}

// Simulated air taxis flying the concept corridors (clearly labelled)
let simT = 0;
function simulate(city) {
  const c = CITIES[city]; simT += 1;
  const out = [];
  c.corridors.forEach(([a, b], k) => {
    for (let n = 0; n < 3; n++) {
      const f = ((simT * 0.02 + n / 3 + k * 0.17) % 1);
      const back = n % 2 === 1, t = back ? 1 - f : f;
      out.push({ id: `sim${k}${n}`, call: `SIM-${k + 1}${n + 1}`, country: 'Simulated',
        lat: a[0] + (b[0] - a[0]) * t, lon: a[1] + (b[1] - a[1]) * t,
        alt: 350 + 60 * k + (back ? 150 : 0), ground: false, kmh: 160 + 20 * n, track: null, vr: 0 });
    }
  });
  return out;
}

let map, layer, corrLayer, timer, startedAt = 0;
const cv = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;

export function initAir() {
  map = L.map('air-map', { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    maxZoom: 17, subdomains: 'abcd',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  }).addTo(map);
  layer = L.layerGroup().addTo(map); corrLayer = L.layerGroup().addTo(map);
  setCity(air.city);
}

export function setCity(city) {
  air.city = city; const c = CITIES[city];
  map.setView(c.c, 10);
  corrLayer.clearLayers();
  c.corridors.forEach((seg, i) => {
    L.polyline(seg, { color: cv('--ink2', '#a9b5bd'), weight: 2, dashArray: '4 8', opacity: 0.9 })
      .bindTooltip(`${esc(c.corridorNames[i])}<br><small>Illustrative concept corridor, not an approved route</small>`, { sticky: true })
      .addTo(corrLayer);
  });
  air.simulated = false;
  refresh(true);
}

export function setCeiling(m) { air.ceiling = m; rerender(); }

let raw = [];
export async function refresh(manual = false) {
  if (manual) startedAt = Date.now();
  clearTimeout(timer);
  if (air.simulated) {
    raw = simulate(air.city);
    setStatus('air', { state: 'simulated', source: 'Demo traffic', updated: new Date().toISOString(), note: 'Generated in your browser to demonstrate the monitor.' });
  } else {
    const states = await loadAircraft(CITIES[air.city].box);
    raw = states ? states.map(toAircraft) : [];
  }
  air.updated = new Date().toISOString();
  rerender();
  // auto refresh for 15 minutes after the last interaction, to respect OpenSky's free limits
  const period = air.simulated ? 3000 : 60000;
  if (Date.now() - startedAt < 15 * 60e3 && !document.hidden) timer = setTimeout(() => refresh(), period);
}

export function setSimulated(on) { air.simulated = on; refresh(true); }

function rerender() {
  Object.assign(air, analyse(raw, air.city, air.ceiling));
  layer.clearLayers();
  const flagged = new Set(air.flags.flatMap(f => [f.a.id, f.b.id]));
  for (const a of air.all) {
    const lowA = a.alt != null && a.alt <= air.ceiling;
    L.circleMarker([a.lat, a.lon], {
      radius: lowA ? 6 : 4, weight: 1,
      color: cv('--deep', '#0b1014'),
      fillColor: flagged.has(a.id) ? cv('--coral', '#f15a29') : lowA ? cv('--ice', '#27aae1') : cv('--muted', '#7f8c95'), fillOpacity: 1,
    }).bindTooltip(`<b>${esc(a.call)}</b><br>${a.alt != null ? Math.round(a.alt) + ' m' : 'altitude unknown'}${a.kmh != null ? ' · ' + Math.round(a.kmh) + ' km/h' : ''}<br><small>${esc(a.country)}</small>`).addTo(layer);
  }
  for (const f of air.flags) {
    L.polyline([[f.a.lat, f.a.lon], [f.b.lat, f.b.lon]], { color: cv('--coral', '#f15a29'), weight: 1 }).addTo(layer);
  }
  emit();
}
