// Wires the page together.
import { CONFIG } from './config.js';
import { loadTLEs, loadNEO, onStatus, badge, esc, ago, status } from './data.js';
import { initOrbit, onOrbit, orbit, select, screenSelected, setShow, setSpeed, zoomTo, findObjects, describe } from './orbit.js';
import { parseFeed, renderNEO, drawLadder, neo } from './neo.js';
import { GOALS, SUGGESTIONS, ask, setContext } from './console.js';
import { CITIES, initAir, setCity, setCeiling, refresh, setSimulated, air, onAir } from './evtol.js';

const $ = id => document.getElementById(id);
const fmt = (n, d = 0) => Number(n).toLocaleString('en-AU', { maximumFractionDigits: d, minimumFractionDigits: d });

// ---- status badges -------------------------------------------------------
function renderBadges(s) {
  $('b-tle').innerHTML = badge(s.tle);
  $('b-neo').innerHTML = badge(s.neo);
  $('b-air').innerHTML = badge(s.air);
  if (s.tle?.state === 'offline') $('globe-msg').textContent = s.tle.note;
  if (s.neo?.state === 'offline') $('neo-stats').innerHTML = `<p class="muted">${esc(s.neo.note)}</p>`;
}
onStatus(renderBadges);

// ---- orbit ---------------------------------------------------------------
setContext('orbit', orbit);
loadTLEs().then(groups => { if (groups) initOrbit(groups); });

onOrbit(o => {
  if (!o.ready) return;
  $('globe-msg').textContent = '';
  const deb = o.meta.filter(m => m.debris).length;
  $('c-objects').textContent = fmt(o.meta.length);
  $('c-debris').textContent = fmt(deb);
  $('c-decay').textContent = fmt(o.decay.length);
  if (o.pairs) $('c-pairs').textContent = fmt(o.pairs.within10);
  renderShells(o); renderPairs(o); renderDecay(o); renderSelected(o);
});

let shellsDone = false;
function renderShells(o) {
  if (shellsDone) return; shellsDone = true;
  const max = Math.max(...o.hist.map(h => h.active + h.debris), 1);
  $('shells').innerHTML = o.hist.filter(h => h.from >= 150).map(h => {
    const t = h.active + h.debris;
    return `<div class="shell"><span>${h.from}–${h.to}</span><span class="bar" title="${fmt(h.active)} active, ${fmt(h.debris)} debris"><i class="a" style="width:${h.active / max * 100}%"></i><i class="d" style="width:${h.debris / max * 100}%"></i></span><span>${fmt(t)}</span></div>`;
  }).join('') + '<div class="key"><span><i style="background:var(--active)"></i>Active</span><span><i style="background:var(--debris)"></i>Debris</span><span>Altitude in km</span></div>';
}
const objBtn = (i, label) => `<button data-sel="${i}">${esc(label ?? orbit.meta[i].name)}</button>`;
function renderPairs(o) {
  if (!o.pairs) return;
  $('pairs').innerHTML = o.pairs.pairs.slice(0, 5).map(p =>
    `<li><span>${objBtn(p.a)} and ${objBtn(p.b)}</span><span class="v">${fmt(p.d, 1)} km</span></li>`).join('')
    || '<li class="muted">No pairs found</li>';
}
let decayDone = false;
function renderDecay(o) {
  if (decayDone) return; decayDone = true;
  $('decay').innerHTML = o.decay.slice(0, 5).map(i =>
    `<li><span>${objBtn(i)}</span><span class="v">perigee ${fmt(o.meta[i].perigee)} km</span></li>`).join('')
    || '<li class="muted">None below 300 km</li>';
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sel]'); if (!b) return;
  select(+b.dataset.sel);
  $('orbit').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

function renderSelected(o) {
  const card = $('sel-card'), out = $('screen-out');
  if (o.selected < 0) return;
  const d = describe(o.selected);
  card.innerHTML = `<h3>${esc(d.name)}</h3>
    <span class="tag ${d.debris ? 'deb' : 'act'}">${esc(d.kind)}</span> <span class="tag">${esc(d.regime)}</span>
    <dl class="kv"><dt>NORAD ID</dt><dd>${esc(d.norad)}</dd><dt>Altitude</dt><dd>${fmt(d.perigee)}–${fmt(d.apogee)} km</dd>
    <dt>Inclination</dt><dd>${fmt(d.inc, 1)}°</dd><dt>One orbit</dt><dd>${fmt(d.period, 1)} min</dd><dt>TLE issued</dt><dd>${esc(d.epochAgo)}</dd></dl>
    <button class="btn" id="screen-btn">Screen next 24 h for close approaches</button>`;
  $('screen-btn').onclick = () => screenSelected(24);
  const s = o.screen;
  if (!s) { out.innerHTML = ''; return; }
  if (s.running) { out.innerHTML = '<div class="progress"><i id="screen-progress"></i></div><p class="muted small">Checking every object whose altitude overlaps this one…</p>'; $('screen-btn').disabled = true; return; }
  if (s.error) { out.innerHTML = `<p class="muted">Screening failed: ${esc(s.error)}</p>`; return; }
  out.innerHTML = `<p class="small">Checked ${fmt(s.candidates)} objects. ${s.events.length ? `${s.events.length} approach${s.events.length === 1 ? '' : 'es'} under 25 km in the next 24 hours (closest pass per object):` : 'No approaches under 25 km in the next 24 hours.'}${s.coLocated ? ` ${s.coLocated} object${s.coLocated === 1 ? ' stays' : 's stay'} within 200 m the whole time (docked or flying together), so ${s.coLocated === 1 ? 'it is' : 'they are'} left out.` : ''}</p>
    <ol class="events">${s.events.slice(0, 8).map(ev => `<li><span>${objBtn(ev.idx)} <span class="muted">${new Date(ev.time).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span><span>${fmt(ev.d, 2)} km</span></li>`).join('')}</ol>
    <p class="muted small">Estimates from public TLEs (errors of a kilometre or more). Not an operational collision warning.</p>`;
}

// search
const si = $('orbit-search'), sr = $('orbit-results');
si.addEventListener('input', () => {
  const hits = findObjects(si.value);
  sr.innerHTML = hits.map(i => `<button role="option" data-pick="${i}">${esc(orbit.meta[i].name)}<small>${esc(orbit.meta[i].norad)}</small></button>`).join('');
});
sr.addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (!b) return; select(+b.dataset.pick); sr.innerHTML = ''; si.value = orbit.meta[+b.dataset.pick].name; });
si.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sr.querySelector('button')?.click(); } if (e.key === 'Escape') sr.innerHTML = ''; });

$('show-active').onchange = e => setShow('active', e.target.checked);
$('show-debris').onchange = e => setShow('debris', e.target.checked);
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b)); setSpeed(+b.dataset.speed);
});
document.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => zoomTo(+b.dataset.zoom));

// ---- asteroids -----------------------------------------------------------
setContext('neo', neo);
loadNEO().then(feed => { if (feed) renderNEO(parseFeed(feed)); });
$('neo-more').onclick = () => { const t = $('neo-table'); const open = t.classList.toggle('all'); $('neo-more').textContent = open ? 'Show fewer' : 'Show all'; };
new ResizeObserver(() => drawLadder()).observe($('neo-ladder'));

// ---- console ---------------------------------------------------------------
const goalSel = $('goal');
goalSel.innerHTML = Object.entries(GOALS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
try { const g = localStorage.getItem('av-goal'); if (g && GOALS[g]) goalSel.value = g; } catch {}
goalSel.onchange = () => { try { localStorage.setItem('av-goal', goalSel.value); } catch {} };
$('ai-mode').innerHTML = CONFIG.AI_ENDPOINT
  ? '<span class="badge live">AI model connected</span>'
  : '<span class="badge cached">Built-in engine</span> Answers come from the live data on this page.';
const log = $('chat-log');
function addMsg(html, who) {
  const d = document.createElement('div'); d.className = 'msg ' + who; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight;
  return d;
}
addMsg('Hi! Pick your goal on the left, then ask me about satellites, debris, asteroids, airspace or careers. I answer from the live data on this page.', 'bot');
$('chips').innerHTML = SUGGESTIONS.map(s => `<button type="button">${esc(s)}</button>`).join('');
$('chips').onclick = e => { const b = e.target.closest('button'); if (b) submit(b.textContent); };
async function submit(q) {
  q = q.trim(); if (!q) return;
  addMsg(esc(q), 'you');
  const wait = addMsg('<span class="muted">Thinking…</span>', 'bot');
  const r = await ask(q, goalSel.value);
  wait.innerHTML = r.text;
  log.scrollTop = log.scrollHeight;
}
$('chat-form').onsubmit = e => { e.preventDefault(); const v = $('chat-in').value; $('chat-in').value = ''; submit(v); };
$('chat-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chat-form').requestSubmit(); } });

// ---- airspace --------------------------------------------------------------
air.cityName = CITIES[air.city].name;
setContext('air', air);
$('city').innerHTML = Object.entries(CITIES).map(([k, c]) => `<option value="${k}">${esc(c.name)}</option>`).join('');
$('city').onchange = e => { setCity(e.target.value); air.cityName = CITIES[e.target.value].name; };
$('ceiling').oninput = e => { $('ceil-out').textContent = fmt(+e.target.value) + ' m'; setCeiling(+e.target.value); };
$('air-refresh').onclick = () => refresh(true);
$('air-live').onclick = () => { $('air-live').classList.add('on'); $('air-sim').classList.remove('on'); setSimulated(false); };
$('air-sim').onclick = () => { $('air-sim').classList.add('on'); $('air-live').classList.remove('on'); setSimulated(true); };

onAir(a => {
  air.cityName = CITIES[a.city].name;
  $('air-stats').innerHTML = [
    [fmt(a.all.length), 'airborne in view'], [fmt(a.low.length), `in low layer (≤ ${fmt(a.ceiling)} m)`],
    [fmt(a.nearCorr), 'low aircraft near a corridor'], [fmt(a.flags.length), 'proximity flags'],
  ].map(([v, l]) => `<div class="stat"><div class="stat-v">${v}</div><div class="stat-l">${l}</div></div>`).join('');
  $('air-flags').innerHTML = a.flags.slice(0, 5).map(f =>
    `<li><span>${esc(f.a.call)} · ${esc(f.b.call)}</span><span class="v">${fmt(f.h / 1000, 2)} km · ${fmt(f.v)} m</span></li>`).join('')
    || '<li class="muted">No pairs closer than 1.5 km / 150 m</li>';
  if (!a.simulated && status.air?.state === 'offline') $('air-flags').innerHTML = `<li class="muted">${esc(status.air.note)} Try “Simulated demo”.</li>`;
});

// start the map when the airspace section first comes into view (saves OpenSky credits)
const io = new IntersectionObserver(es => {
  if (es.some(e => e.isIntersecting)) { io.disconnect(); if (window.L) initAir(); else $('air-map').textContent = 'Map library failed to load.'; }
}, { rootMargin: '300px' });
io.observe($('airspace'));

// ---- contact ---------------------------------------------------------------
if (CONFIG.CONTACT_EMAIL) $('contact-line').innerHTML = `Email <a href="mailto:${esc(CONFIG.CONTACT_EMAIL)}">${esc(CONFIG.CONTACT_EMAIL)}</a>`;

// refresh the "x min ago" labels
setInterval(() => renderBadges(status), 60000);
