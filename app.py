import base64
import csv
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import streamlit as st


ROOT = Path(__file__).resolve().parent
DASHBOARD = ROOT / "dashboard"
WEATHER = ROOT / "data" / "dongshi_daily_weather.csv"
HERO = DASHBOARD / "orchard-morning.webp"
SHARE_QR = DASHBOARD / "share-qr.png"

st.set_page_config(page_title="山城果記｜東勢果園觀察日誌", page_icon="🌿", layout="wide")
st.html("""
<style>
  [data-testid="stAppViewContainer"] { background: #ecf2e9; }
  [data-testid="stMainBlockContainer"] { max-width: none; padding: 0; }
  [data-testid="stHeader"] { background: transparent; height: 0; }
  [data-testid="stToolbar"] { display: none; }
</style>
""")


def read_weather():
    with WEATHER.open(encoding="utf-8", newline="") as file:
        return [
            [row["date"], *(float(row[key]) if row[key] else None for key in ("mean", "high", "low", "rain"))]
            for row in csv.DictReader(file)
        ]


def image_data(path, mime):
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def source(name):
    return (DASHBOARD / name).read_text(encoding="utf-8")


journal = st.components.v2.component(
    "dongshi_orchard_journal",
    html=source("index.html"),
    css=source("styles.css"),
    js=source("app.mjs"),
)
journal(
    key="orchard_journal",
    # A list keeps the small, static payload in Streamlit's JSON transport.
    data=[
        datetime.now(timezone(timedelta(hours=8))).date().isoformat(),
        read_weather() if WEATHER.exists() else [],
        image_data(HERO, "image/webp") if HERO.exists() else None,
        json.loads(source("i18n.json")),
        {"url": source("share-url.txt").strip(), "qr": image_data(SHARE_QR, "image/png")},
        {phase: image_data(DASHBOARD / f"forecast-sky-{phase}.webp", "image/webp") for phase in ("day", "night")},
    ],
)
