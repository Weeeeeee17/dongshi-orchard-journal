"""Package the same dashboard as a standalone GitHub Pages site in docs/."""

import csv
import hashlib
import json
import shutil
from html import escape
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DASHBOARD = ROOT / "dashboard"
DOCS = ROOT / "docs"
WEATHER = ROOT / "data" / "dongshi_daily_weather.csv"


def main():
    DOCS.mkdir(exist_ok=True)
    fragment = (DASHBOARD / "index.html").read_text(encoding="utf-8")
    messages = json.loads((DASHBOARD / "i18n.json").read_text(encoding="utf-8"))
    messages_markup = json.dumps(messages, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    share_url = (DASHBOARD / "share-url.txt").read_text(encoding="utf-8").strip()
    pages_assets = (
        "app.mjs", "pages.mjs", "orchard-morning.webp", "forecast-sky-day.webp", "forecast-sky-night.webp",
        "share-qr.png", "favicon.png", "climate.html",
    )
    digest = hashlib.sha256(WEATHER.read_bytes())
    for name in (*pages_assets, "index.html", "styles.css", "i18n.json", "share-url.txt"):
        digest.update((DASHBOARD / name).read_bytes())
    digest.update((DASHBOARD / "climate-1976-2025.json.gz").read_bytes())
    version = digest.hexdigest()[:12]
    (DOCS / "index.html").write_text(
        f"""<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#ecf2e9">
  <meta name="description" content="記下東勢果園的田間觀察，依日期、月份或季節回看東勢測站的氣溫和降雨。">
  <title>山城果記｜東勢果園觀察日誌</title>
  <link rel="canonical" href="{escape(share_url, quote=True)}">
  <link rel="icon" type="image/png" sizes="64x64" href="./favicon.png?v={version}">
  <link rel="stylesheet" href="./styles.css?v={version}">
  <script type="application/json" id="orchard-messages">{messages_markup}</script>
  <script type="module" src="./pages.mjs?v={version}"></script>
</head>
<body>
""" + fragment + "</body>\n</html>\n",
        encoding="utf-8", newline="\n",
    )
    style = (DASHBOARD / "styles.css").read_text(encoding="utf-8")
    (DOCS / "styles.css").write_text(
        'body { margin: 0; background: #ecf2e9; }\n'
        '#orchard-journal {\n'
        '  --hero-image: url("./orchard-morning.webp");\n'
        '  --forecast-day-image: url("./forecast-sky-day.webp");\n'
        '  --forecast-night-image: url("./forecast-sky-night.webp");\n'
        '}\n\n' + style,
        encoding="utf-8", newline="\n",
    )
    for name in pages_assets:
        shutil.copyfile(DASHBOARD / name, DOCS / name)

    with WEATHER.open(encoding="utf-8", newline="") as file:
        rows = [
            [row["date"], *(float(row[key]) if row[key] else None for key in ("mean", "high", "low", "rain"))]
            for row in csv.DictReader(file)
        ]
    (DOCS / "weather.json").write_text(json.dumps(rows, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    import gzip
    with gzip.open(DASHBOARD / "climate-1976-2025.json.gz", "rb") as source:
        (DOCS / "climate-1976-2025.json").write_bytes(source.read())
    (DOCS / ".nojekyll").touch()
    print(f"Built {DOCS} with {len(rows)} daily observations")


if __name__ == "__main__":
    main()
