// AI Console. Two modes:
//  1. Built-in engine (default): matches the question to a topic and answers
//     with numbers from the live datasets on this page, tailored to the
//     visitor's career goal. No API key, works for everyone.
//  2. AI model: if CONFIG.AI_ENDPOINT is set, questions go to that backend
//     (see backend/README.md) with a summary of the live data as context.
import { CONFIG } from './config.js';
import { esc, status, ago } from './data.js';

export const GOALS = {
  student: 'Curious student',
  astronaut: 'Astronaut',
  engineer: 'Aerospace engineer',
  scientist: 'Astrophysicist / space scientist',
  data: 'Data scientist / AI engineer',
  ops: 'Mission operator',
  policy: 'Space law & policy',
  pilot: 'Pilot / air traffic',
};

const fmt = (n, d = 0) => Number(n).toLocaleString('en-AU', { maximumFractionDigits: d, minimumFractionDigits: d });

// What each kind of career would care about, per topic
const ANGLE = {
  orbit: {
    student: 'Try clicking any dot on the globe: every one is a real object with a real orbit you can look up.',
    astronaut: 'Crewed stations like the ISS manoeuvre to dodge debris, and crews have sheltered in their spacecraft during close passes. Debris is part of astronaut safety training.',
    engineer: 'Engineers design shielding (Whipple shields) and plan for end of life, so satellites deorbit instead of becoming debris.',
    scientist: 'Debris also affects science: streaks from satellites already contaminate telescope images.',
    data: 'This is a data problem at heart: tens of thousands of objects, noisy observations and probabilities. That is why ESA has run machine-learning challenges on collision risk.',
    ops: 'Operators receive conjunction warnings and decide whether to manoeuvre. Every manoeuvre costs fuel and mission life.',
    policy: 'Guidelines such as the UN debris mitigation guidelines and ESA’s zero-debris approach decide how long a dead satellite may stay in orbit.',
    pilot: 'Space traffic management borrows ideas from air traffic control: known positions, separation rules and conflict alerts.',
  },
  neo: {
    student: 'One lunar distance (LD) is about 384,400 km. Anything under 1 LD passes closer than the Moon.',
    astronaut: 'Future crews could visit near-Earth asteroids: some are easier to reach than the Moon’s surface in delta-v terms.',
    engineer: 'NASA’s DART mission in 2022 showed an impactor can change an asteroid’s orbit. Planetary defence is engineering.',
    scientist: 'Asteroids are leftovers from the formation of the Solar System. Samples from Bennu and Ryugu are being studied right now.',
    data: 'Survey telescopes find asteroids by spotting moving dots across many images. That pipeline is a big data and machine-learning job.',
    ops: 'Planetary defence coordination centres run exercises on what to do if an impact is predicted.',
    policy: 'Who decides on a deflection mission? The International Asteroid Warning Network and SMPAG coordinate this between countries.',
    pilot: 'Bright fireballs from small asteroids are regularly reported by pilots; those reports help scientists recover meteorites.',
  },
  air: {
    student: 'Each dot on the airspace map is a real aircraft broadcasting its position by ADS-B.',
    astronaut: 'Many astronauts started as pilots: flight experience is valued in astronaut selection.',
    engineer: 'eVTOL design is a hot field: batteries, electric motors, noise and certification are all open engineering problems.',
    scientist: 'Weather and wind at low altitude matter much more for small electric aircraft than for airliners.',
    data: 'Conflict detection means predicting where every aircraft will be in the next few minutes, the same maths as orbital conjunctions.',
    ops: 'Future air taxi networks will need operations centres that look a lot like mission control.',
    policy: 'CASA certifies aircraft and Airservices Australia manages the airspace. Both are working on rules for eVTOLs.',
    pilot: 'Air traffic controllers and pilots will share this low airspace with eVTOLs and drones.',
  },
  general: {
    student: 'Ask me anything: start with “what is Kessler syndrome?” or “what’s the closest asteroid this week?”',
    astronaut: 'Astronauts usually have a STEM degree plus professional experience as an engineer, scientist, doctor or pilot.',
    engineer: 'Australian universities offering aerospace and space engineering include UNSW, Sydney, RMIT, Adelaide and QUT.',
    scientist: 'Australia hosts world-class astronomy facilities, from Parkes to the SKA-Low site in Western Australia.',
    data: 'Python, statistics and machine learning are core skills across space data jobs.',
    ops: 'Mission operations roles exist in Australia at satellite operators and ground station companies.',
    policy: 'The Australian Space Agency is an associate member of the Inter-Agency Space Debris Coordination Committee (IADC).',
    pilot: 'Urban air mobility will create new pilot and remote operator roles.',
  },
};

const CAREER = {
  student: 'Keep doing maths and physics, build things (like this site!), and enter challenges such as the Australian Virtual Astronaut Challenge. Projects you can show matter as much as marks.',
  astronaut: 'Australia has no astronaut corps of its own; Australians fly through partner agencies. Katherine Bennell-Pegg, sponsored by the Australian Space Agency, completed ESA astronaut training in 2024. The usual path is a STEM degree, several years of professional experience, excellent health, and applying when ESA or NASA open selection.',
  engineer: 'Study aerospace, mechanical or electrical engineering, join a student rocketry or CubeSat team, and look for internships at Australian space companies. Hands-on projects (like a rocket test stand) stand out.',
  scientist: 'A physics or astrophysics degree, then honours and a PhD, is the research path. Australian centres include ICRAR in Perth, CSIRO Space & Astronomy and many university groups.',
  data: 'Learn Python, statistics and machine learning, then apply them to real space data such as CelesTrak, NASA or ESA open datasets. A project that trains a model on public data is a strong portfolio piece.',
  ops: 'Engineering or IT degrees lead into satellite operations. Learn orbital mechanics basics, Linux and scripting; companies running ground stations and satellites hire operators and flight dynamics engineers.',
  policy: 'Study law, international relations or public policy and add space law electives. Space sustainability and debris rules are a fast-growing area.',
  pilot: 'Start with a recreational or private pilot licence, then commercial training; air traffic control trains through Airservices Australia. Drone and eVTOL operations are new pathways.',
};

const KB = {
  kessler: 'Kessler syndrome is a chain reaction: collisions create fragments, fragments cause more collisions, and some orbits become unusable. ESA’s 2025 Space Environment Report warns that even with no new launches the amount of debris would keep growing, because fragmentation adds objects faster than they re-enter.',
  regimes: 'LEO (low Earth orbit) is below about 2,000 km: the ISS, Starlink and most Earth-observation satellites. MEO is between LEO and GEO: navigation satellites such as GPS and Galileo at about 20,000–23,000 km. GEO is about 35,786 km above the equator, where one orbit takes a day so satellites seem to hover. HEO means highly elliptical orbits.',
  speed: 'In LEO, objects move at about 7.5 km/s. Two objects can meet at over 10 km/s, so even a 1 cm fragment can destroy a satellite. ESA estimates more than 1.2 million debris objects larger than 1 cm, but only around 40,000 objects are tracked.',
  tle: 'Positions here come from Two-Line Element sets (TLEs) published by CelesTrak, based on US Space Force tracking. Your browser runs the SGP4 model on each one to work out where it is right now. TLE positions can be off by a kilometre or more, and the error grows in the days after the TLE was issued, so this is for awareness and learning, not for operational collision warnings.',
  screening: 'Conjunction screening checks one satellite against every object whose altitude range overlaps it. It samples every 60 seconds over the next 24 hours, then refines each near miss to find the exact closest time and distance. Professional services add covariance (uncertainty) to turn a miss distance into a collision probability.',
  ai: 'Right now Astral Vision uses deterministic physics (SGP4) and analytics on live data, plus this question engine. The roadmap adds machine learning: for example, training a model on ESA’s public conjunction data to predict which close approaches become high-risk. Researchers already do this: ESA released a real dataset of conjunction data messages for a machine-learning competition.',
  about: 'Astral Vision is a student-built space situational awareness platform. It maps real satellites and debris, screens for close approaches, follows asteroids passing Earth, and applies the same tracking logic to the low airspace that future eVTOL air taxis will use. Everything on this page is computed from public data.',
  prediction: 'Nobody can honestly say exactly how many collisions will happen in five years: it depends on launches, manoeuvres and fragmentation events. What I can do is screen a satellite against the catalogue for the next 24 hours. Pick an object on the globe and press “Screen next 24 h”. For long-term trends, ESA’s Space Environment Report models the future number of catastrophic collisions.',
};

// --- live context -------------------------------------------------------
let ctx = { orbit: null, neo: null, air: null };
export function setContext(part, value) { ctx[part] = value; }

function findSat(re) { const m = ctx.orbit?.meta || []; return m.findIndex(o => re.test(o.name)); }
function satLine(i) {
  const o = ctx.orbit.meta[i];
  return `${esc(o.name)} (NORAD ${esc(o.norad)}) is in ${o.regime}, ${fmt(o.perigee)}–${fmt(o.apogee)} km up, inclined ${fmt(o.inc, 1)}°, going around once every ${fmt(o.period, 1)} minutes. Its TLE was issued ${ago(o.epoch)}.`;
}
const dataNote = name => {
  const s = status[name];
  if (!s) return '';
  return s.state === 'offline' ? ` (Note: ${esc(s.note || 'data unavailable')})` : ` <span class="muted">Source: ${esc(s.source)}, ${esc(s.state)}${s.updated ? ', ' + ago(s.updated) : ''}.</span>`;
};

const TOPICS = [
  { k: 'greet', re: /^(hi|hello|hey|g'?day|yo)\b|what can you (do|answer)|^help\b/i, topic: 'general', a: () => 'Hi! I answer from the live data on this page. Ask how many objects are tracked, what is closest right now, which orbits are decaying, about this week’s asteroids, or low-altitude air traffic. I can also explain ideas like Kessler syndrome, and give career advice for your goal.' },
  { k: 'predict', re: /(next|in) \d+ years|future collision|how many collisions|will .*collide|predict/i, topic: 'orbit', a: () => KB.prediction },
  { k: 'kessler', re: /kessler|chain reaction|cascade/i, topic: 'orbit', a: () => KB.kessler },
  { k: 'decay', re: /decay|re-?ent|fall(ing)? (back|down)|burn up|come down/i, topic: 'orbit', a: () => {
    const o = ctx.orbit; if (!o?.ready) return 'The orbit data is still loading. Try again in a moment.';
    const d = o.decay.slice(0, 5).map(i => `${esc(o.meta[i].name)} (perigee ${fmt(o.meta[i].perigee)} km)`);
    return `${fmt(o.decay.length)} tracked object${o.decay.length === 1 ? ' has' : 's have'} a perigee below 300 km, where atmospheric drag pulls them down within weeks to months. Lowest right now: ${d.join(', ') || 'none'}.` + dataNote('tle');
  } },
  { k: 'closest', re: /closest|near(est)? miss|collision|conjunction|close (call|approach)(?!.*asteroid)|crash/i, not: /asteroid|\bneo\b|\brocks?\b|comet/i, topic: 'orbit', a: () => {
    const o = ctx.orbit; if (!o?.pairs) return 'I’m still computing positions. Ask again in a few seconds.';
    const p = o.pairs.pairs[0]; if (!p) return 'No pairs found within 150 km at this moment.';
    const lines = o.pairs.pairs.slice(0, 3).map(q => `${esc(o.meta[q.a].name)} and ${esc(o.meta[q.b].name)}: ${fmt(q.d, 1)} km`);
    let s = `Right now the closest separate objects are ${lines.join('; ')}. ${fmt(o.pairs.within10)} pairs are within 10 km of each other at this instant`;
    s += o.pairs.coLocated ? `, not counting ${fmt(o.pairs.coLocated)} pairs under 200 m apart, which are usually docked spacecraft or satellites not yet separated.` : '.';
    if (o.screen?.events) {
      const t = o.meta[o.screen.idx]; const e = o.screen.events[0];
      s += e ? ` Your last screening of ${esc(t.name)} found ${o.screen.events.length} approaches under 25 km in the next 24 hours; the closest is ${esc(o.meta[e.idx].name)} at ${fmt(e.d, 2)} km.` : ` Your last screening of ${esc(t.name)} found no approaches under 25 km in the next 24 hours.`;
    }
    return s + ' These are TLE-based estimates that can be off by a kilometre or more.' + dataNote('tle');
  } },
  { k: 'iss', re: /\biss\b|space station|tiangong/i, topic: 'orbit', a: q => {
    const i = /tiangong|css/i.test(q) ? findSat(/CSS \(TIANHE\)|TIANHE/) : findSat(/^ISS \(ZARYA\)/);
    if (i < 0) return 'I can’t find that station in the loaded data yet.';
    return satLine(i) + ' Search for it above the globe to highlight it and screen it for close approaches.' + dataNote('tle');
  } },
  { k: 'selected', re: /this (satellite|object|one)|selected|it(’|')?s orbit|that (satellite|object)/i, topic: 'orbit', a: () => {
    const o = ctx.orbit; if (!o || o.selected < 0) return 'Click an object on the globe first, then ask about it.';
    return satLine(o.selected) + (o.meta[o.selected].debris ? ' It is a debris fragment.' : '');
  } },
  { k: 'count', re: /how many|number of|count|tracked|catalog/i, not: /asteroid|neo|aircraft|plane|evtol/i, topic: 'orbit', a: () => {
    const o = ctx.orbit; if (!o?.ready) return 'The catalogue is still loading.';
    const c = o.counts, total = o.meta.length, deb = o.meta.filter(m => m.debris).length;
    const parts = Object.entries(c).map(([k, v]) => `${k} ${fmt(v.active + v.debris)}`).join(', ');
    return `This map has ${fmt(total)} objects loaded: ${fmt(total - deb)} active satellites and ${fmt(deb)} fragments from the four biggest debris clouds (Fengyun-1C, Cosmos 2251, Iridium 33 and Cosmos 1408). By orbit: ${parts}. Space surveillance networks track about 40,000 objects in total (ESA, 2025), so the debris here is only part of the full picture.` + dataNote('tle');
  } },
  { k: 'shells', re: /crowded|busiest|busy|shell|altitude|congest|density/i, not: /aircraft|plane|evtol/i, topic: 'orbit', a: () => {
    const o = ctx.orbit; if (!o?.ready) return 'The catalogue is still loading.';
    const top = o.hist.slice().sort((a, b) => (b.active + b.debris) - (a.active + a.debris))[0];
    const topD = o.hist.slice().sort((a, b) => b.debris - a.debris)[0];
    return `The most crowded band is ${top.from}–${top.to} km, with ${fmt(top.active + top.debris)} objects (mostly active satellites, many of them Starlink). The band with the most debris fragments is ${topD.from}–${topD.to} km, with ${fmt(topD.debris)}.` + dataNote('tle');
  } },
  { k: 'rocket', re: /rocket bod|upper stage|spent stage/i, topic: 'orbit', a: () => 'A rocket body is the spent upper stage of a launch vehicle, left in orbit after releasing its satellite. They are big (often several tonnes), so collisions involving them create lots of fragments. Modern rules ask launchers to deorbit upper stages, and ESA’s 2025 report notes more rocket bodies are now complying. This map shows active satellites and the major debris clouds; rocket bodies aren’t loaded yet.' },
  { k: 'regimes', re: /\b(leo|meo|geo|heo)\b|low earth orbit|geostationary|types? of orbit/i, topic: 'orbit', a: () => KB.regimes },
  { k: 'speed', re: /how fast|speed|velocity|dangerous|small (piece|debris)|how big/i, not: /asteroid|aircraft/i, topic: 'orbit', a: () => KB.speed },
  { k: 'neo', re: /asteroid|neo\b|near.earth|\brocks?\b|comet|hazardous|hit (the )?earth|impact/i, topic: 'neo', a: q => {
    const n = ctx.neo; if (!n?.ready || !n.list.length) return 'The NASA asteroid feed hasn’t loaded.' + dataNote('neo');
    const L = n.list, haz = L.filter(a => a.hazardous).length;
    const closest = L.reduce((m, a) => a.ld < m.ld ? a : m, L[0]);
    const big = L.reduce((m, a) => (a.dmax || 0) > (m.dmax || 0) ? a : m, L[0]);
    let s = `NASA lists ${fmt(L.length)} asteroid close approaches in the next 7 days. The closest is ${esc(closest.name)} at ${fmt(closest.ld, 2)} lunar distances (${fmt(closest.km)} km). The largest is ${esc(big.name)}, roughly ${fmt(big.dmin)}–${fmt(big.dmax)} m across. ${fmt(haz)} are in NASA’s “potentially hazardous” class, which is about their size and orbit, not a predicted impact.`;
    if (/hit|impact|danger|threat/i.test(q)) s += ' None of these close approaches is an impact: each one has a known miss distance.';
    return s + dataNote('neo');
  } },
  { k: 'air', re: /evtol|air ?taxi|aircraft|plane|airspace|drone|flight|helicopter|corridor/i, topic: 'air', a: () => {
    const a = ctx.air; if (!a?.updated) return 'The airspace monitor hasn’t loaded yet. Scroll down to Airspace.';
    const sim = a.simulated ? ' This is simulated demo traffic.' : '';
    return `Over ${esc(a.cityName)} I can see ${fmt(a.all.length)} airborne aircraft, ${fmt(a.low.length)} of them at or below ${fmt(a.ceiling)} m, the layer eVTOLs will use. ${fmt(a.nearCorr)} low aircraft are within 1 km of a concept corridor, and the proximity check flags ${fmt(a.flags.length)} pair${a.flags.length === 1 ? '' : 's'} closer than 1.5 km and 150 m. Near airports that is often normal traffic; the point is showing that the same conflict logic works for satellites and aircraft.${sim}` + dataNote('air');
  } },
  { k: 'how', re: /how (does|do) (this|it|you) work|tle|sgp4|where.*data|data source|accurate|accuracy/i, topic: 'orbit', a: () => KB.tle },
  { k: 'screen', re: /screen|check (a|my) satellite/i, topic: 'orbit', a: () => KB.screening },
  { k: 'ai', re: /\bai\b|machine learning|\bml\b|neural|model/i, topic: 'general', a: () => KB.ai },
  { k: 'career', re: /career|job|become|study|uni|university|degree|pathway|how do i get|work in space/i, topic: 'general', a: (q, g) => CAREER[g] },
  { k: 'about', re: /astral vision|what is this|who (made|built)/i, topic: 'general', a: () => KB.about },
];

let history = [];
let lastTopic = null;

export function localAnswer(q, goal) {
  let t = TOPICS.find(t => t.re.test(q) && !(t.not && t.not.test(q)));
  if (!t && /more|why|explain|go on|elaborate/i.test(q) && lastTopic) t = lastTopic;
  if (!t) return { text: 'I’m not sure about that one yet. Try a suggestion below, or ask about debris, asteroids, orbits, airspace or careers.', topic: 'general' };
  lastTopic = t;
  const text = t.a(q, goal);
  const angle = t.k !== 'career' && ANGLE[t.topic]?.[goal];
  return { text: text + (angle ? `<span class="angle"><b>For a future ${esc(GOALS[goal].toLowerCase())}:</b> ${angle}</span>` : ''), topic: t.topic };
}

export function contextSummary() {
  const o = ctx.orbit, n = ctx.neo, a = ctx.air;
  const lines = [];
  if (o?.ready) {
    lines.push(`Objects loaded: ${o.meta.length} (${o.meta.filter(m => m.debris).length} debris). By regime: ${JSON.stringify(o.counts)}.`);
    if (o.pairs?.pairs[0]) lines.push('Closest pairs now: ' + o.pairs.pairs.slice(0, 3).map(p => `${o.meta[p.a].name} / ${o.meta[p.b].name} ${p.d.toFixed(1)} km`).join('; '));
    lines.push('Decaying (perigee < 300 km): ' + o.decay.length);
    if (o.selected >= 0) lines.push('User selected: ' + o.meta[o.selected].name);
  }
  if (n?.ready) lines.push(`Asteroids next 7 days: ${n.list.length}; closest ${n.list.reduce((m, x) => x.ld < m.ld ? x : m, n.list[0])?.name}.`);
  if (a?.updated) lines.push(`Airspace ${a.cityName}: ${a.all.length} airborne, ${a.low.length} below ${a.ceiling} m${a.simulated ? ' (simulated)' : ''}.`);
  lines.push('Data status: ' + JSON.stringify(status));
  return lines.join('\n');
}

export async function ask(q, goal) {
  history.push({ role: 'user', content: q });
  if (CONFIG.AI_ENDPOINT) {
    try {
      const r = await fetch(CONFIG.AI_ENDPOINT, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, goal: GOALS[goal], history: history.slice(-10), context: contextSummary() }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      const text = esc(d.answer || '').replace(/\n\n/g, '<br><br>');
      history.push({ role: 'assistant', content: d.answer || '' });
      return { text, mode: 'ai' };
    } catch (e) {
      const a = localAnswer(q, goal);
      return { text: a.text + `<span class="muted"> (AI model unavailable: ${esc(e.message)}. Answered by the built-in engine.)</span>`, mode: 'local' };
    }
  }
  const a = localAnswer(q, goal);
  history.push({ role: 'assistant', content: a.text.replace(/<[^>]+>/g, '') });
  return { text: a.text, mode: 'local' };
}

export const SUGGESTIONS = [
  'How many objects are you tracking?',
  'What’s closest to colliding right now?',
  'Which orbits are decaying?',
  'Closest asteroid this week?',
  'What is Kessler syndrome?',
  'How many aircraft are in the eVTOL layer?',
  'How do I become this?',
];
