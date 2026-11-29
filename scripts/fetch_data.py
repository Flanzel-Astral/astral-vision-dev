#!/usr/bin/env python3
"""Fetch public space data and save it into data/ for the website.

Run by .github/workflows/update-data.yml every few hours. The site reads these
files first (fast, no rate limits) and falls back to the live APIs in the
browser if a file is missing or out of date.

Sources
  CelesTrak GP data  https://celestrak.org  (TLEs for active satellites and
                     major debris clouds)
  NASA NeoWs         https://api.nasa.gov    (asteroid close approaches)
"""
import datetime as dt
import json
import os
import pathlib
import sys
import time
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
UA = {"User-Agent": "AstralVision/1.0 (educational project; github.com/AstralVisionOfficial)"}

CELESTRAK = "https://celestrak.org/NORAD/elements/gp.php?GROUP={}&FORMAT=tle"
GROUPS = {
    "active": ["active"],
    "debris": ["cosmos-1408-debris", "fengyun-1c-debris", "iridium-33-debris", "cosmos-2251-debris"],
}


def get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001
            print(f"  attempt {i + 1} failed for {url}: {e}", file=sys.stderr)
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"could not fetch {url}")


def now_iso():
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()


def fetch_tles():
    out = {"updated": now_iso(), "source": "CelesTrak GP (celestrak.org)", "groups": {}}
    for key, groups in GROUPS.items():
        parts = []
        for g in groups:
            print(f"CelesTrak {g}")
            text = get(CELESTRAK.format(g))
            if "No GP data found" in text or text.count("\n") < 3:
                print(f"  {g}: no data", file=sys.stderr)
                continue
            parts.append(text.strip())
            time.sleep(2)
        out["groups"][key] = "\n".join(parts)
    if not out["groups"].get("active"):
        raise RuntimeError("active group empty; keeping previous file")
    (DATA / "tle.json").write_text(json.dumps(out, separators=(",", ":")))
    print("wrote data/tle.json")


def fetch_neo():
    key = os.environ.get("NASA_API_KEY") or "DEMO_KEY"
    start = dt.date.today()
    end = start + dt.timedelta(days=7)
    url = f"https://api.nasa.gov/neo/rest/v1/feed?start_date={start}&end_date={end}&api_key={key}"
    print("NASA NeoWs feed")
    feed = json.loads(get(url))
    feed.pop("links", None)
    out = {"updated": now_iso(), "source": "NASA NeoWs (api.nasa.gov)", "start": str(start), "end": str(end), "feed": feed}
    (DATA / "neo.json").write_text(json.dumps(out, separators=(",", ":")))
    print("wrote data/neo.json")


if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    failures = 0
    for job in (fetch_tles, fetch_neo):
        try:
            job()
        except Exception as e:  # noqa: BLE001
            failures += 1
            print(f"{job.__name__} failed: {e}", file=sys.stderr)
    sys.exit(1 if failures == 2 else 0)
