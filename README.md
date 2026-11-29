# Astral Vision

A student-built space situational awareness platform. Live site: https://astralvisionofficial.github.io

## What it does

- **Orbit map**: a 3D globe of every active satellite plus the four biggest debris clouds, positioned in real time with the SGP4 model from CelesTrak orbital elements.
- **Close-approach screening**: pick any satellite and check it against the catalogue for the next 24 hours. It also shows the closest pairs right now, orbits that are decaying, and the most crowded altitude bands.
- **Asteroids**: NASA's list of asteroid close approaches for the next 7 days.
- **AI Console**: answers questions using the live numbers on the page, tailored to a career goal. It can optionally connect to a real AI model (see `backend/`).
- **Airspace**: real low-altitude aircraft over Australian cities from the OpenSky Network, with concept eVTOL corridors and a proximity check. A simulated demo mode works when live data isn't available.

Every dataset is labelled **Live**, **Cached**, **Simulated** or **Offline**. Nothing is presented as real unless it is.

## How the data works

`.github/workflows/update-data.yml` runs `scripts/fetch_data.py` every 6 hours. It saves CelesTrak and NASA data into `data/`, and the site loads those files first. If a file is missing or older than 24 hours, the browser fetches the source live instead.

To set it up:
1. Get a free NASA API key at https://api.nasa.gov.
2. In the repo on GitHub, add it as a secret called `NASA_API_KEY` (Settings → Secrets and variables → Actions).
3. Run the workflow once by hand (Actions → Update space data → Run workflow).

## Files

| Path | What it is |
|---|---|
| `index.html`, `css/style.css` | The page |
| `js/main.js` | Wires everything together |
| `js/data.js` | Loading data, with cached → live → offline fallback and status labels |
| `js/analytics.js` | Orbit maths: shapes, regimes, shells, decay, closest pairs, screening |
| `js/orbit-worker.js` | Runs SGP4 in a background thread so the page stays smooth |
| `js/orbit.js` | The three.js globe |
| `js/neo.js` | Asteroid module |
| `js/console.js` | AI Console engine and knowledge base |
| `js/evtol.js` | Airspace module |
| `js/config.js` | Settings: NASA key, AI endpoint, contact email |
| `backend/` | Optional AI backend (Supabase Edge Function) |

## Run it locally

```
python3 -m http.server 8000
```
Then open http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block modules and workers on `file://`.

## Accuracy

Positions come from public TLEs and can be off by a kilometre or more. Astral Vision is an educational project, not an operational collision-warning or air traffic service.

## Data credits

CelesTrak · NASA NeoWs / JPL · The OpenSky Network · Natural Earth · OpenStreetMap contributors and CARTO · three.js · satellite.js · Leaflet
