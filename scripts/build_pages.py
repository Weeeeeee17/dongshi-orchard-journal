"""Package the same dashboard as a standalone GitHub Pages site in docs/."""

import csv
import json
import shutil
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DASHBOARD = ROOT / "dashboard"
DOCS = ROOT / "docs"


def main():
    DOCS.mkdir(exist_ok=True)
    fragment = (DASHBOARD / "index.html").read_text(encoding="utf-8")
    (DOCS / "index.html").write_text(
        """<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#ecf2e9">
  <meta name="description" content="記下東勢果園的田間觀察，依日期、月份或季節回看東勢測站的氣溫和降雨。">
  <title>山城果記｜東勢果園觀察日誌</title>
  <link rel="stylesheet" href="./styles.css">
  <script type="module" src="./pages.mjs"></script>
</head>
<body>
""" + fragment + "</body>\n</html>\n",
        encoding="utf-8", newline="\n",
    )
    style = (DASHBOARD / "styles.css").read_text(encoding="utf-8")
    (DOCS / "styles.css").write_text(
        'body { margin: 0; background: #ecf2e9; }\n'
        '#orchard-journal { --hero-image: url("./orchard-morning.webp"); }\n\n' + style,
        encoding="utf-8", newline="\n",
    )
    for name in ("app.mjs", "pages.mjs", "orchard-morning.webp"):
        shutil.copyfile(DASHBOARD / name, DOCS / name)

    with (ROOT / "data" / "dongshi_daily_weather.csv").open(encoding="utf-8", newline="") as file:
        rows = [
            [row["date"], *(float(row[key]) if row[key] else None for key in ("mean", "high", "low", "rain"))]
            for row in csv.DictReader(file)
        ]
    (DOCS / "weather.json").write_text(json.dumps(rows, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    (DOCS / ".nojekyll").touch()
    print(f"Built {DOCS} with {len(rows)} daily observations")


if __name__ == "__main__":
    main()
