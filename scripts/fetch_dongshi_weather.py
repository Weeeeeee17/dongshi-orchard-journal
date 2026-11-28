"""Refresh the public CODiS daily observations bundled with the dashboard."""

import argparse
import csv
import os
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import requests


URL = "https://codis.cwa.gov.tw/api/station"
STATION = "C0F850"
OUTPUT = Path(__file__).resolve().parents[1] / "data" / "dongshi_daily_weather.csv"
FIELDS = ("date", "mean", "high", "low", "rain")
TAIPEI = timezone(timedelta(hours=8))


def measured(value, minimum, maximum):
    if isinstance(value, (float, int)) and minimum <= value <= maximum:
        return value
    return None


def fetch_days(session, start, end):
    response = session.post(
        URL,
        data={
            "date": f"{start}T00:00:00.000+08:00",
            "type": "report_month",
            "stn_ID": STATION,
            "stn_type": "auto_C0",
            "more": " ",
            "start": f"{start}T00:00:00",
            "end": f"{end}T00:00:00",
            "item": " ",
        },
        timeout=30,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload.get("data"), list):
        raise ValueError("Unexpected CODiS response")
    rows = []
    for record in (entry for block in payload["data"] for entry in block["dts"]):
        day = date.fromisoformat(record["DataDate"][:10])
        if not start <= day <= end:
            continue
        temperature = record.get("AirTemperature") or {}
        precipitation = record.get("Precipitation") or {}
        values = {
            "mean": measured(temperature.get("Mean"), -50, 60),
            "high": measured(temperature.get("Maximum"), -50, 60),
            "low": measured(temperature.get("Minimum"), -50, 60),
            "rain": measured(precipitation.get("Accumulation"), 0, 3000),
        }
        if any(value is not None for value in values.values()):
            rows.append({"date": day.isoformat(), **values})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat)
    parser.add_argument("--end", type=date.fromisoformat)
    args = parser.parse_args()

    rows = {}
    if OUTPUT.exists():
        with OUTPUT.open(encoding="utf-8", newline="") as file:
            rows = {row["date"]: row for row in csv.DictReader(file)}
    start = args.start or (date.fromisoformat(max(rows)).replace(day=1) if rows else date(2016, 1, 1))
    end = args.end or (datetime.now(TAIPEI).date() - timedelta(days=1))
    if start > end:
        parser.error("--start must be on or before --end")

    updated = 0
    with requests.Session() as session:
        while start <= end:
            batch_end = min(end, start + timedelta(days=179))
            batch = fetch_days(session, start, batch_end)
            rows.update((row["date"], row) for row in batch)
            updated += len(batch)
            print(f"{start} to {batch_end}: {len(batch)} observed days", flush=True)
            start = batch_end + timedelta(days=1)

    if not updated:
        raise SystemExit("CODiS returned no observed days. The existing snapshot was preserved.")
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="", dir=OUTPUT.parent, delete=False,
        ) as file:
            temporary = Path(file.name)
            writer = csv.DictWriter(file, fieldnames=FIELDS)
            writer.writeheader()
            writer.writerows(rows[day] for day in sorted(rows))
        os.replace(temporary, OUTPUT)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


if __name__ == "__main__":
    main()
