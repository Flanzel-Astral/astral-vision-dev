// Orbital analytics computed from public TLE data.
// Pure functions: they take the satellite.js library as `sat` so they can run
// in the browser, in a Web Worker, or in Node tests.

export const RE = 6378.137;          // Earth equatorial radius, km
export const MU = 398600.4418;       // Earth gravitational parameter, km^3/s^2

// Parse a TLE text block (name line + 2 element lines) into records.
export function parseTLE(text, group) {
  const lines = text.split(/\r?\n/).map(l => l.trimEnd()).filter(Boolean);
  const out = [];
  for (let i = 0; i + 2 < lines.length + 1; ) {
    if (lines[i] && lines[i + 1]?.startsWith('1 ') && lines[i + 2]?.startsWith('2 ')) {
      out.push({ name: lines[i].trim(), l1: lines[i + 1], l2: lines[i + 2], group });
      i += 3;
    } else if (lines[i]?.startsWith('1 ') && lines[i + 1]?.startsWith('2 ')) {
      out.push({ name: 'NORAD ' + lines[i].slice(2, 7).trim(), l1: lines[i], l2: lines[i + 1], group });
      i += 2;
    } else i++;
  }
  return out;
}

// Orbit shape from the TLE's mean motion and eccentricity.
export function orbitShape(satrec) {
  const nRadPerSec = satrec.no / 60;               // satrec.no is rad/min
  const a = Math.cbrt(MU / (nRadPerSec * nRadPerSec));
  const e = satrec.ecco;
  const perigee = a * (1 - e) - RE;
  const apogee = a * (1 + e) - RE;
  const periodMin = (2 * Math.PI) / satrec.no;
  return { a, e, perigee, apogee, periodMin, incDeg: satrec.inclo * 180 / Math.PI };
}

export function regime(o) {
  if (o.e > 0.25) return 'HEO';
  const mean = (o.perigee + o.apogee) / 2;
  if (mean < 2000) return 'LEO';
  if (mean > 35586 - 400 && mean < 35986 + 400) return 'GEO';
  if (mean < 35186) return 'MEO';
  return 'HEO';
}

// TLE epoch as a JS Date
export function epochDate(satrec) {
  const yr = satrec.epochyr < 57 ? 2000 + satrec.epochyr : 1900 + satrec.epochyr;
  const ms = Date.UTC(yr, 0, 1) + (satrec.epochdays - 1) * 86400000;
  return new Date(ms);
}

// Build satrecs + shape for every record. Bad TLEs are skipped.
export function buildCatalog(sat, records) {
  const cat = [];
  for (const r of records) {
    try {
      const satrec = sat.twoline2satrec(r.l1, r.l2);
      if (satrec.error) continue;
      const o = orbitShape(satrec);
      if (!isFinite(o.a)) continue;
      cat.push({
        name: r.name, group: r.group, norad: r.l1.slice(2, 7).trim(),
        launch: r.l1.slice(9, 14).trim(), satrec, ...o, regime: regime(o),
      });
    } catch { /* skip malformed */ }
  }
  return cat;
}

export function isDebris(obj) { return obj.group === 'debris' || / DEB\b|\bDEB$/.test(obj.name); }

// Count of objects per regime, split into active satellites and debris.
export function regimeCounts(cat) {
  const c = {};
  for (const o of cat) {
    const k = o.regime;
    c[k] ??= { active: 0, debris: 0 };
    c[k][isDebris(o) ? 'debris' : 'active']++;
  }
  return c;
}

// Histogram of LEO mean altitude in `bin` km steps.
export function shellHistogram(cat, bin = 50, max = 2000) {
  const n = Math.ceil(max / bin);
  const rows = Array.from({ length: n }, (_, i) => ({ from: i * bin, to: (i + 1) * bin, active: 0, debris: 0 }));
  for (const o of cat) {
    const mean = (o.perigee + o.apogee) / 2;
    if (mean < 0 || mean >= max || o.e > 0.25) continue;
    rows[Math.floor(mean / bin)][isDebris(o) ? 'debris' : 'active']++;
  }
  return rows;
}

// Objects whose perigee is low enough that drag will bring them down soon.
export function decayWatch(cat, perigeeKm = 300) {
  return cat.filter(o => o.perigee < perigeeKm && o.perigee > 80)
    .sort((a, b) => a.perigee - b.perigee);
}

// Position (ECI km) of every object at time `date`. Returns Float32Array xyz + index map.
export function positionsAt(sat, cat, date) {
  const pos = new Float32Array(cat.length * 3);
  const ok = new Uint8Array(cat.length);
  for (let i = 0; i < cat.length; i++) {
    const pv = sat.propagate(cat[i].satrec, date);
    const p = pv && pv.position;
    if (p && isFinite(p.x)) {
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; ok[i] = 1;
    }
  }
  return { pos, ok };
}

// Closest pairs of objects at one instant, found with a spatial hash grid.
// Pairs closer than `coLocatedKm` are reported separately: they are usually
// docked spacecraft or objects that have not yet separated after launch.
export function closestPairsNow(cat, snap, opts = {}) {
  let r = closestPairsGrid(cat, snap, opts);
  if (r.pairs.length < 3) r = { ...closestPairsGrid(cat, snap, { ...opts, cell: 150 }), within10: r.within10 };
  return r;
}

function closestPairsGrid(cat, snap, { cell = 25, top = 10, coLocatedKm = 0.2 } = {}) {
  const { pos, ok } = snap;
  const grid = new Map();
  const key = (x, y, z) => x + ',' + y + ',' + z;
  for (let i = 0; i < cat.length; i++) {
    if (!ok[i]) continue;
    const k = key(Math.floor(pos[i * 3] / cell), Math.floor(pos[i * 3 + 1] / cell), Math.floor(pos[i * 3 + 2] / cell));
    let b = grid.get(k); if (!b) grid.set(k, b = []); b.push(i);
  }
  const pairs = []; let coLocated = 0; let within10 = 0;
  for (let i = 0; i < cat.length; i++) {
    if (!ok[i]) continue;
    const cx = Math.floor(pos[i * 3] / cell), cy = Math.floor(pos[i * 3 + 1] / cell), cz = Math.floor(pos[i * 3 + 2] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const b = grid.get(key(cx + dx, cy + dy, cz + dz)); if (!b) continue;
      for (const j of b) {
        if (j <= i) continue;
        const d = Math.hypot(pos[i * 3] - pos[j * 3], pos[i * 3 + 1] - pos[j * 3 + 1], pos[i * 3 + 2] - pos[j * 3 + 2]);
        if (d > cell) continue;
        if (d < coLocatedKm) { coLocated++; continue; }
        if (d < 10) within10++;
        pairs.push({ a: i, b: j, d });
      }
    }
  }
  pairs.sort((p, q) => p.d - q.d);
  return { pairs: pairs.slice(0, top), coLocated, within10 };
}

// Screen one target object against the catalogue over a time window.
// Coarse sampling every `stepSec`, then golden-section refinement of each
// local minimum. Only objects whose altitude range overlaps the target's
// (with a margin) are checked.
export function screenTarget(sat, cat, targetIdx, start, { hours = 24, stepSec = 60, thresholdKm = 25, margin = 30, onProgress } = {}) {
  const t = cat[targetIdx];
  const lo = t.perigee - margin, hi = t.apogee + margin;
  const cand = [];
  for (let i = 0; i < cat.length; i++) {
    if (i === targetIdx) continue;
    const o = cat[i];
    if (o.apogee < lo || o.perigee > hi) continue;
    if (o.launch && o.launch === t.launch) continue;   // same launch: usually co-flying
    cand.push(i);
  }
  const steps = Math.floor(hours * 3600 / stepSec);
  const t0 = start.getTime();
  const tpos = [];
  for (let s = 0; s <= steps; s++) {
    const p = sat.propagate(t.satrec, new Date(t0 + s * stepSec * 1000)).position;
    tpos.push(p && isFinite(p.x) ? p : null);
  }
  const distAt = (i, ms) => {
    const a = sat.propagate(t.satrec, new Date(ms)).position;
    const b = sat.propagate(cat[i].satrec, new Date(ms)).position;
    if (!a || !b || !isFinite(b.x)) return Infinity;
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  };
  const events = [];
  const coarseLimit = Math.max(thresholdKm * 4, 15 * stepSec);   // relative speeds up to 15 km/s
  for (let c = 0; c < cand.length; c++) {
    const i = cand[c];
    let prev = Infinity, prev2 = Infinity;
    for (let s = 0; s <= steps; s++) {
      const a = tpos[s];
      let d = Infinity;
      if (a) {
        const b = sat.propagate(cat[i].satrec, new Date(t0 + s * stepSec * 1000)).position;
        if (b && isFinite(b.x)) d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      }
      // local minimum at s-1
      if (s >= 2 && prev <= prev2 && prev <= d && prev < coarseLimit) {
        let lo = t0 + (s - 2) * stepSec * 1000, hi = t0 + s * stepSec * 1000;
        const g = 0.6180339887;
        let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo);
        let f1 = distAt(i, x1), f2 = distAt(i, x2);
        for (let k = 0; k < 30; k++) {
          if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = distAt(i, x1); }
          else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = distAt(i, x2); }
        }
        const tm = (lo + hi) / 2, dm = distAt(i, tm);
        if (dm < thresholdKm) events.push({ idx: i, time: tm, d: dm });
      }
      prev2 = prev; prev = d;
    }
    if (onProgress && c % 50 === 0) onProgress(c / cand.length);
  }
  // keep only the closest approach per object; objects that never get more
  // than 200 m away are docked or co-flying, not conjunctions
  const best = new Map(), far = new Set();
  for (const ev of events) {
    if (ev.d >= 0.2) far.add(ev.idx);
    if (!best.has(ev.idx) || ev.d < best.get(ev.idx).d) best.set(ev.idx, ev);
  }
  const coLocated = [...best.keys()].filter(i => !far.has(i)).length;
  const out = [...best.values()].filter(ev => far.has(ev.idx)).sort((p, q) => p.d - q.d);
  return { candidates: cand.length, events: out, coLocated };
}
