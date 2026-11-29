// Data loading with honest status labels.
// Every dataset reports where it came from:
//   live      fetched just now from the original source
//   cached    from data/ (refreshed every 6 hours by a GitHub Action)
//   simulated generated in the browser for demonstration
//   offline   could not be loaded
import { CONFIG } from './config.js';

export const status = {};            // dataset -> { state, source, updated, note }
const listeners = new Set();
export function onStatus(fn) { listeners.add(fn); fn(status); }
export function setStatus(name, s) { status[name] = s; listeners.forEach(fn => fn(status)); }

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(s)) return '';
  if (s < 90) return 'just now';
  if (s < 5400) return Math.round(s / 60) + ' min ago';
  if (s < 129600) return Math.round(s / 3600) + ' h ago';
  return Math.round(s / 86400) + ' days ago';
}

async function getJSON(url, ms = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function getText(url, ms = 30000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

const fresh = (iso, hours) => (Date.now() - new Date(iso).getTime()) < hours * 3600e3;

// ---- Satellite / debris TLEs -------------------------------------------
const CT = g => `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`;
const DEBRIS_GROUPS = ['cosmos-1408-debris', 'fengyun-1c-debris', 'iridium-33-debris', 'cosmos-2251-debris'];

export async function loadTLEs() {
  try {
    const d = await getJSON('data/tle.json');
    if (d?.groups?.active && fresh(d.updated, CONFIG.MAX_CACHE_AGE_HOURS.tle)) {
      setStatus('tle', { state: d.state || 'cached', source: d.source, updated: d.updated, note: d.note });
      return d.groups;
    }
  } catch { /* no cache yet */ }
  try {
    const active = await getText(CT('active'));
    const debris = (await Promise.allSettled(DEBRIS_GROUPS.map(g => getText(CT(g)))))
      .filter(r => r.status === 'fulfilled').map(r => r.value).join('\n');
    if (!active.includes('\n1 ')) throw new Error('unexpected response');
    setStatus('tle', { state: 'live', source: 'CelesTrak GP (celestrak.org)', updated: new Date().toISOString() });
    return { active, debris };
  } catch (e) {
    setStatus('tle', { state: 'offline', source: 'CelesTrak', note: 'Could not reach CelesTrak (' + e.message + ').' });
    return null;
  }
}

// ---- Asteroid close approaches -----------------------------------------
const ymd = d => d.toISOString().slice(0, 10);

export async function loadNEO() {
  const today = ymd(new Date());
  try {
    const d = await getJSON('data/neo.json');
    if (d?.feed && d.start <= today && fresh(d.updated, CONFIG.MAX_CACHE_AGE_HOURS.neo)) {
      setStatus('neo', { state: d.state || 'cached', source: d.source, updated: d.updated, note: d.note });
      return d.feed;
    }
  } catch { /* fall through */ }
  try {
    const end = ymd(new Date(Date.now() + 7 * 86400e3));
    const feed = await getJSON(`https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${end}&api_key=${encodeURIComponent(CONFIG.NASA_API_KEY)}`);
    setStatus('neo', { state: 'live', source: 'NASA NeoWs (api.nasa.gov)', updated: new Date().toISOString() });
    return feed;
  } catch (e) {
    setStatus('neo', { state: 'offline', source: 'NASA NeoWs', note: 'Could not reach NASA (' + e.message + '). The free DEMO_KEY allows about 30 requests an hour.' });
    return null;
  }
}

// ---- Low-altitude aircraft (OpenSky) -----------------------------------
export async function loadAircraft(b) {
  const url = `https://opensky-network.org/api/states/all?lamin=${b.s}&lomin=${b.w}&lamax=${b.n}&lomax=${b.e}`;
  try {
    const d = await getJSON(url, 15000);
    setStatus('air', { state: 'live', source: 'OpenSky Network (ADS-B)', updated: new Date((d.time || Date.now() / 1000) * 1000).toISOString() });
    return d.states || [];
  } catch (e) {
    setStatus('air', { state: 'offline', source: 'OpenSky Network', note: /429/.test(e.message) ? 'OpenSky’s free daily limit for this connection is used up.' : 'Could not reach OpenSky (' + e.message + ').' });
    return null;
  }
}

// Provenance stamp for a dataset: status dot, state, source, age
export function badge(s) {
  if (!s) return '<span class="stamp"><i></i>Loading</span>';
  const label = { live: 'Live', cached: 'Cached', simulated: 'Simulated', offline: 'Offline' }[s.state] || s.state;
  const src = String(s.source || '').split(' (')[0];
  const parts = [src, s.state !== 'offline' && s.updated ? ago(s.updated) : ''].filter(Boolean).map(esc).join(' · ');
  return `<span class="stamp ${esc(s.state)}" title="${esc(s.note || s.source || '')}"><i></i><b>${esc(label)}</b>${parts ? ' · ' + parts : ''}</span>`;
}
