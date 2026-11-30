// Live 3D orbit map: three.js globe + SGP4 positions from the worker.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
import { esc, ago, setStatus } from './data.js';

const RE = 6378.137;
// Colours come from CSS variables so the whole scheme lives in style.css
const cssVar = (n, d) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d;
let C;

export const orbit = { meta: [], counts: {}, hist: [], decay: [], pairs: null, screen: null, ready: false, selected: -1 };
const listeners = new Set();
export const onOrbit = fn => listeners.add(fn);
const emit = () => listeners.forEach(fn => fn(orbit));

let worker, renderer, scene, camera, earth, points, geom, colors, selMarker, track;
let lastPos = null, simTime = Date.now(), speed = 1, lastFrame = performance.now(), busy = false, lastTick = 0;
let show = { active: true, debris: true };
const cam = { theta: 0.6, phi: 1.15, r: 3.6 };

// Greenwich mean sidereal time (radians)
function gmst(ms) {
  const jd = ms / 86400000 + 2440587.5, d = jd - 2451545.0;
  const deg = 280.46061837 + 360.98564736629 * d;
  return ((deg % 360) + 360) % 360 * Math.PI / 180;
}
// ECI km -> scene units (y is north)
const toScene = (x, y, z, out, i) => { out[i] = x / RE; out[i + 1] = z / RE; out[i + 2] = -y / RE; };

export function initOrbit(groups) {
  window.__avStarted = true;
  C = { active: new THREE.Color(cssVar('--ice', '#8fd3ff')), debris: new THREE.Color(cssVar('--coral', '#ff6b57')), sel: new THREE.Color(cssVar('--ink', '#ffffff')) };
  const rimC = new THREE.Color(cssVar('--globe-rim', '#73b3ff'));
  const fig = document.getElementById('globe');
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  fig.appendChild(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 0.01, 200);

  earth = new THREE.Group();
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.995, 64, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(cssVar('--globe', '#0e1a2c')) }));
  earth.add(globe);
  // atmosphere rim
  const rim = new THREE.Mesh(new THREE.SphereGeometry(1.04, 64, 48), new THREE.ShaderMaterial({
    transparent: true, side: THREE.BackSide, depthWrite: false, uniforms: { c: { value: rimC } },
    vertexShader: 'varying vec3 n;void main(){n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 c;varying vec3 n;void main(){float i=pow(0.72-dot(n,vec3(0,0,1.)),3.);gl_FragColor=vec4(c,1.)*i*0.6;}',
  }));
  scene.add(rim);
  earth.add(graticule());
  scene.add(earth);
  loadCoastlines();

  geom = new THREE.BufferGeometry();
  points = new THREE.Points(geom, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  scene.add(points);

  selMarker = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.05, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(cssVar('--ink', '#ffffff')), side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false }));
  selMarker.visible = false; scene.add(selMarker);
  track = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color(cssVar('--ink', '#ffffff')), transparent: true, opacity: 0.45 }));
  track.visible = false; scene.add(track);

  const resize = () => {
    const w = fig.clientWidth, h = fig.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(fig); resize();
  bindControls(fig);

  worker = new Worker(new URL('./orbit-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onWorker;
  worker.onerror = e => { setStatus('tle', { state: 'offline', source: 'CelesTrak', note: 'Orbit engine failed to start: ' + (e.message || 'worker error') }); };
  worker.postMessage({ type: 'init', groups });
  requestAnimationFrame(frame);
}

function graticule() {
  const g = new THREE.Group(), m = new THREE.LineBasicMaterial({ color: new THREE.Color(cssVar('--globe-grid', '#23354f')), transparent: true, opacity: 0.7 });
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts = []; for (let lon = 0; lon <= 360; lon += 4) pts.push(ll(lat, lon, 1.001));
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
  }
  for (let lon = 0; lon < 360; lon += 30) {
    const pts = []; for (let lat = -90; lat <= 90; lat += 4) pts.push(ll(lat, lon, 1.001));
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
  }
  return g;
}
function ll(lat, lon, r) {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
  const x = Math.cos(a) * Math.cos(b), y = Math.cos(a) * Math.sin(b), z = Math.sin(a);
  return new THREE.Vector3(x * r, z * r, -y * r);
}
// Natural Earth land outlines (world-atlas TopoJSON), decoded without a library
async function loadCoastlines() {
  try {
    let topo;
    try { topo = await (await fetch('data/land-110m.json')).json(); }
    catch { topo = await (await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json')).json(); }
    const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
    const verts = [];
    for (const arc of topo.arcs) {
      let x = 0, y = 0, prev = null;
      for (const [dx, dy] of arc) {
        x += dx; y += dy;
        const v = ll(y * sy + ty, x * sx + tx, 1.002);
        if (prev) verts.push(prev.x, prev.y, prev.z, v.x, v.y, v.z);
        prev = v;
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    earth.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: new THREE.Color(cssVar('--globe-coast', '#6f8fb8')) })));
  } catch { /* globe still works with the graticule */ }
}

function onWorker(e) {
  const m = e.data;
  if (m.type === 'meta') {
    Object.assign(orbit, { meta: m.meta, counts: m.counts, hist: m.hist, decay: m.decay, ready: true });
    const n = m.meta.length;
    geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    colors = new Float32Array(n * 3); recolor();
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    requestPositions(true);
    emit();
  } else if (m.type === 'pos') {
    busy = false; lastPos = m;
    const arr = geom.attributes.position.array;
    for (let i = 0; i < orbit.meta.length; i++) {
      if (m.ok[i]) toScene(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2], arr, i * 3);
      else arr[i * 3] = arr[i * 3 + 1] = arr[i * 3 + 2] = 0;
    }
    geom.attributes.position.needsUpdate = true;
    geom.computeBoundingSphere();
    if (m.pairs) { orbit.pairs = { ...m.pairs, time: m.time }; emit(); }
  } else if (m.type === 'progress') {
    const el = document.getElementById('screen-progress'); if (el) el.style.transform = `scaleX(${m.p})`;
  } else if (m.type === 'screen') {
    orbit.screen = { ...m, time: Date.now() }; emit();
  } else if (m.type === 'track') {
    const pts = new Float32Array(m.pts.length);
    for (let i = 0; i < m.pts.length; i += 3) toScene(m.pts[i], m.pts[i + 1], m.pts[i + 2], pts, i);
    track.geometry.dispose(); track.geometry = new THREE.BufferGeometry();
    track.geometry.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    track.visible = true;
  } else if (m.type === 'error') {
    console.error('orbit worker', m.message);
    if (m.for === 'screen') { orbit.screen = { error: m.message }; emit(); }
  }
}

function recolor() {
  for (let i = 0; i < orbit.meta.length; i++) {
    const o = orbit.meta[i];
    const vis = o.debris ? show.debris : show.active;
    const c = i === orbit.selected ? C.sel : o.debris ? C.debris : C.active;
    const k = vis ? 1 : 0;
    colors[i * 3] = c.r * k; colors[i * 3 + 1] = c.g * k; colors[i * 3 + 2] = c.b * k;
  }
  if (geom.attributes.color) geom.attributes.color.needsUpdate = true;
}

function requestPositions(pairs = false) {
  if (busy || !orbit.ready) return;
  busy = true; lastTick = simTime;
  worker.postMessage({ type: 'pos', time: simTime, pairs });
}

function frame(now) {
  const dt = now - lastFrame; lastFrame = now;
  simTime += dt * speed;
  if (speed === 1 && Math.abs(simTime - Date.now()) < 5000) simTime = Date.now();
  if (Math.abs(simTime - lastTick) > (speed > 1 ? 250 * Math.min(speed, 4) : 1000)) requestPositions();
  earth.rotation.y = gmst(simTime);
  camera.position.set(cam.r * Math.sin(cam.phi) * Math.cos(cam.theta), cam.r * Math.cos(cam.phi), cam.r * Math.sin(cam.phi) * Math.sin(cam.theta));
  camera.lookAt(0, 0, 0);
  if (orbit.selected >= 0 && geom.attributes.position) {
    const a = geom.attributes.position.array, i = orbit.selected * 3;
    selMarker.position.set(a[i], a[i + 1], a[i + 2]); selMarker.lookAt(camera.position); selMarker.visible = true;
  }
  renderer.render(scene, camera);
  const clock = document.getElementById('sim-clock');
  if (clock) clock.textContent = new Date(simTime).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  requestAnimationFrame(frame);
}

function bindControls(el) {
  let drag = null, moved = 0;
  const pinch = new Map();
  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; moved = 0; pinch.set(e.pointerId, e); el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => {
    if (pinch.size === 2 && pinch.has(e.pointerId)) {
      const [a, b] = [...pinch.values()]; const d0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      pinch.set(e.pointerId, e);
      const [c, d] = [...pinch.values()]; const d1 = Math.hypot(c.clientX - d.clientX, c.clientY - d.clientY);
      if (d0 > 0) cam.r = Math.min(40, Math.max(1.6, cam.r * d0 / d1)); moved = 99; return;
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
    cam.theta += dx * 0.006; cam.phi = Math.min(3.0, Math.max(0.14, cam.phi - dy * 0.006));
    drag = { x: e.clientX, y: e.clientY };
  });
  const up = e => {
    pinch.delete(e.pointerId);
    if (drag && moved < 6) pick(e);
    drag = null;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', e => { pinch.delete(e.pointerId); drag = null; });
  el.addEventListener('wheel', e => { e.preventDefault(); cam.r = Math.min(40, Math.max(1.6, cam.r * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false });
  el.addEventListener('keydown', e => {
    const k = { ArrowLeft: () => cam.theta -= 0.1, ArrowRight: () => cam.theta += 0.1, ArrowUp: () => cam.phi = Math.max(0.14, cam.phi - 0.1), ArrowDown: () => cam.phi = Math.min(3, cam.phi + 0.1), '+': () => cam.r = Math.max(1.6, cam.r * 0.9), '-': () => cam.r = Math.min(40, cam.r * 1.1) }[e.key];
    if (k) { k(); e.preventDefault(); }
  });
}

// Pick the nearest visible object to the click, in screen pixels
function pick(e) {
  if (!geom.attributes.position) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  const a = geom.attributes.position.array, v = new THREE.Vector3();
  let best = -1, bd = 12 * 12;
  const camDist = camera.position.length();
  for (let i = 0; i < orbit.meta.length; i++) {
    const o = orbit.meta[i]; if (!(o.debris ? show.debris : show.active)) continue;
    v.set(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
    if (v.lengthSq() === 0) continue;
    // hidden behind the Earth?
    if (v.dot(camera.position) / camDist < 0 && Math.sqrt(v.lengthSq() - (v.dot(camera.position) / camDist) ** 2) < 1) continue;
    v.project(camera);
    const sx = (v.x + 1) / 2 * rect.width, sy = (1 - v.y) / 2 * rect.height;
    const d = (sx - mx) ** 2 + (sy - my) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0) select(best);
}

export function select(i) {
  orbit.selected = i; orbit.screen = null;
  recolor();
  worker.postMessage({ type: 'track', idx: i, time: simTime });
  if (i < 0) { selMarker.visible = false; track.visible = false; }
  else if (cam.r > 3 && orbit.meta[i].apogee < 2500) cam.r = 3;
  emit();
}

export function screenSelected(hours = 24) {
  if (orbit.selected < 0) return;
  orbit.screen = { running: true }; emit();
  worker.postMessage({ type: 'screen', idx: orbit.selected, time: Date.now(), hours });
}

export function setShow(kind, on) { show[kind] = on; recolor(); }
export function setSpeed(s) { speed = s; if (s === 1) simTime = Date.now(); }
export function zoomTo(r) { cam.r = r; }
export function refreshPairs() { requestPositions(true); }
export function findObjects(q, max = 8) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const out = [];
  for (let i = 0; i < orbit.meta.length && out.length < max; i++) {
    const o = orbit.meta[i];
    if (o.norad === q || o.name.toLowerCase().includes(q)) out.push(i);
  }
  return out;
}

export function describe(i) {
  const o = orbit.meta[i];
  return { ...o, epochAgo: ago(o.epoch), kind: o.debris ? 'Debris fragment' : 'Active satellite' };
}
export { esc };
