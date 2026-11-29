// Runs SGP4 propagation and screening off the main thread.
import * as sat from 'https://cdn.jsdelivr.net/npm/satellite.js@5.0.0/dist/satellite.es.js';
import * as A from './analytics.js';

let cat = [];

self.onmessage = e => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      const recs = [...A.parseTLE(m.groups.active || '', 'active'), ...A.parseTLE(m.groups.debris || '', 'debris')];
      // the same object can appear in more than one group: keep the first
      const seen = new Set();
      cat = A.buildCatalog(sat, recs.filter(r => { const k = r.l1.slice(2, 7); if (seen.has(k)) return false; seen.add(k); return true; }));
      const meta = cat.map(o => ({
        name: o.name, norad: o.norad, launch: o.launch, debris: A.isDebris(o), regime: o.regime,
        perigee: o.perigee, apogee: o.apogee, inc: o.incDeg, period: o.periodMin,
        epoch: A.epochDate(o.satrec).toISOString(),
      }));
      self.postMessage({
        type: 'meta', meta,
        counts: A.regimeCounts(cat),
        hist: A.shellHistogram(cat, 50, 2000),
        decay: A.decayWatch(cat, 300).map(o => cat.indexOf(o)),
      });
    } else if (m.type === 'pos') {
      const snap = A.positionsAt(sat, cat, new Date(m.time));
      const out = { type: 'pos', time: m.time, pos: snap.pos, ok: snap.ok };
      if (m.pairs) out.pairs = A.closestPairsNow(cat, snap, { top: 10 });
      self.postMessage(out, [snap.pos.buffer, snap.ok.buffer]);
    } else if (m.type === 'screen') {
      const r = A.screenTarget(sat, cat, m.idx, new Date(m.time), {
        hours: m.hours || 24, thresholdKm: m.threshold || 25,
        onProgress: p => self.postMessage({ type: 'progress', p }),
      });
      self.postMessage({ type: 'screen', idx: m.idx, ...r });
    } else if (m.type === 'track') {
      // ground track / orbit path for one object: one period, 120 points
      const o = cat[m.idx]; const pts = [];
      const steps = 120, span = o.periodMin * 60e3;
      for (let i = 0; i <= steps; i++) {
        const p = sat.propagate(o.satrec, new Date(m.time + (i / steps) * span)).position;
        if (p && isFinite(p.x)) pts.push(p.x, p.y, p.z);
      }
      self.postMessage({ type: 'track', idx: m.idx, pts });
    }
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err), for: m.type });
  }
};
