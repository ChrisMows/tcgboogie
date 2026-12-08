"""One-time: fill the website's Pokémon price history (pokemon_price_day) for the days before its TCGCSV import began,
from TCGCSV's daily price archives (https://tcgcsv.com/archive/tcgplayer/prices-YYYY-MM-DD.ppmd.7z, ~4 MB a day).

Each archive is downloaded once and kept in data/tcgcsv-archive/ (TCGCSV asks that an archive is never downloaded
twice). For every product of Pokémon English (category 3) and Japanese (85) it takes the lead printing's Near Mint market
price, picked the same way as the website's import (web/lib/pokemon-catalog.js PRINTING_ORDER), and writes
product_id,day,price lines to a .csv.gz. --load then adds them to the live database over SSH: only products the catalog
has, and never over a day the import already saved (ON CONFLICT DO NOTHING). Catalog data only, no member data.

Needs py7zr (pip install py7zr). Run on the PC, after the first full import round:
    python deploy/pokemon_price_backfill.py --days 90            # download + build data/pokemon-backfill.csv.gz
    python deploy/pokemon_price_backfill.py --days 90 --load     # the same, then load it
"""
import argparse
import csv
import gzip
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import date, timedelta

import py7zr

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARCHIVE_DIR = os.path.join(ROOT, "data", "tcgcsv-archive")
OUT = os.path.join(ROOT, "data", "pokemon-backfill.csv.gz")
UA = os.environ.get("TCGCSV_USER_AGENT", "card-collection-sync/1.0")
HOST = "root@2.24.77.223"
KEY = os.path.join(os.path.expanduser("~"), ".ssh", "tcgboogie_vps")
CATEGORIES = ("3", "85")
PRINTING_ORDER = ["Normal", "Holofoil", "1st Edition Holofoil", "1st Edition", "Unlimited Holofoil", "Unlimited", "Reverse Holofoil"]


def lead_price(by_printing):
    """{printing: market} in file order -> the lead printing's market price (None if none has one)."""
    rank = lambda k: PRINTING_ORDER.index(k) if k in PRINTING_ORDER else len(PRINTING_ORDER)  # noqa: E731
    for k in sorted(by_printing, key=rank):  # stable, like the website's sort
        if by_printing[k] is not None:
            return by_printing[k]
    return None


def archive(day):
    """The day's archive on disk, downloaded once."""
    os.makedirs(ARCHIVE_DIR, exist_ok=True)
    path = os.path.join(ARCHIVE_DIR, f"prices-{day}.ppmd.7z")
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    url = f"https://tcgcsv.com/archive/tcgplayer/prices-{day}.ppmd.7z"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as r, open(path + ".part", "wb") as f:
            shutil.copyfileobj(r, f)
    except Exception as e:  # noqa: BLE001
        print(f"  {day}: no archive ({e})")
        return None
    os.replace(path + ".part", path)
    time.sleep(1)  # be gentle
    return path


def day_points(day):
    """[(product_id, price)] for one day."""
    path = archive(day)
    if not path:
        return []
    out = []
    with tempfile.TemporaryDirectory() as tmp:
        with py7zr.SevenZipFile(path) as z:
            names = [n for n in z.getnames() if n.endswith("/prices") and n.split("/")[1] in CATEGORIES]
        with py7zr.SevenZipFile(path) as z:
            z.extract(path=tmp, targets=names)
        for n in names:
            try:
                with open(os.path.join(tmp, n), encoding="utf-8") as f:
                    results = json.load(f).get("results") or []
            except (OSError, ValueError):
                continue
            by = {}
            for p in results:
                by.setdefault(p["productId"], {})[p.get("subTypeName") or "Normal"] = p.get("marketPrice")
            for pid, prices in by.items():
                v = lead_price(prices)
                if v is not None:
                    out.append((str(pid), round(float(v), 2)))
    return out


def build(days, end):
    n = 0
    with gzip.open(OUT, "wt", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        for i in range(days, 0, -1):
            day = (end - timedelta(days=i - 1)).isoformat()
            pts = day_points(day)
            for pid, price in pts:
                w.writerow((pid, day, price))
            n += len(pts)
            print(f"  {day}: {len(pts)} prices")
    print(f"Wrote {n} prices to {OUT}")
    return n


def load():
    """Add the file's prices to pokemon_price_day on the live database (products the catalog has, missing days only)."""
    head = ("\\set ON_ERROR_STOP on\nBEGIN;\nCREATE TEMP TABLE backfill (product_id text, day date, price double precision);\n"
            "COPY backfill FROM STDIN WITH (FORMAT csv);\n")
    tail = ("\\.\nINSERT INTO pokemon_price_day (product_id, day, price)\n"
            "  SELECT b.product_id, b.day, b.price FROM backfill b WHERE EXISTS (SELECT 1 FROM pokemon_product p WHERE p.product_id = b.product_id)\n"
            "  ON CONFLICT (product_id, day) DO NOTHING;\nCOMMIT;\n")
    proc = subprocess.Popen(["ssh", "-i", KEY, "-o", "BatchMode=yes", HOST, "sudo -u postgres psql -d tcgboogie -X -q -f -"],
                            stdin=subprocess.PIPE)
    proc.stdin.write(head.encode())
    with gzip.open(OUT, "rb") as f:
        shutil.copyfileobj(f, proc.stdin)
    proc.stdin.write(tail.encode())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit("Load failed: nothing was added (the whole load is one transaction).")
    print("Loaded: prices added for the days the import didn't have.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--days", type=int, default=90, help="how many days back (default 90)")
    ap.add_argument("--end", default=None, help="last day to fill, YYYY-MM-DD (default: yesterday)")
    ap.add_argument("--load", action="store_true", help="also load the result into the live database")
    ap.add_argument("--load-only", action="store_true", help="load the file built earlier")
    a = ap.parse_args()
    if not a.load_only:
        end = date.fromisoformat(a.end) if a.end else date.today() - timedelta(days=1)
        build(a.days, end)
    if a.load or a.load_only:
        load()


if __name__ == "__main__":
    main()
