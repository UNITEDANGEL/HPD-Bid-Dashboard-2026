"""Your sent bids counted again by themselves, once a day (plan, 29 Dec: "that recount by itself every day").

1. Opens the list of bids already read (data/master/bid-history.json.enc, encrypted: the repository is public).
2. Reads the bid faxes sent since the newest one on it (scripts/fetch_bid_history.py, Gmail Sent, read only).
3. Counts again (scripts/build-bid-win-stats.mjs -> public/data/bid_win_stats.json, totals only) and saves the list.
Runs with every fetch but works only on the first one of the day (New York). If the list can't be opened or the count
comes out much smaller than the last one, nothing is changed.

  python scripts/recount_bids.py [--force]      key: HPD_PRIVATE_DATA_KEY, or data/private/HPD_PRIVATE_DATA_KEY.txt
"""
import argparse
import datetime
import gzip
import json
import os
import subprocess
import sys
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from private_data import decrypt_bytes, encrypt_bytes  # noqa: E402

SAVED = os.path.join(ROOT, "data", "master", "bid-history.json.enc")
LOCAL = os.path.join(ROOT, "data", "private", "bid_history.json")
STATS = os.path.join(ROOT, "public", "data", "bid_win_stats.json")
NEW_YORK = ZoneInfo("America/New_York")


def counted_today(stats, now):
    """The first fetch of each New York day counts; the others leave it."""
    try:
        at = datetime.datetime.fromisoformat(stats["generatedAt"].replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError):
        return False
    return at.astimezone(NEW_YORK).date() >= now.astimezone(NEW_YORK).date()


def merge(a, b):
    """Every email and every send of both lists, once, oldest first."""
    out = {"emails": {**a.get("emails", {}), **b.get("emails", {})}, "bids": {}}
    for store in (a, b):
        for omo, sends in store.get("bids", {}).items():
            have = out["bids"].setdefault(omo, [])
            have.extend(s for s in sends if s not in have)
    for sends in out["bids"].values():
        sends.sort(key=lambda s: s["sentAt"])
    return out


def since_date(store):
    """Three days before the newest email read, so a late one is not missed."""
    newest = max(e["sentAt"] for e in store["emails"].values())
    return (datetime.datetime.fromtimestamp(newest / 1000, NEW_YORK) - datetime.timedelta(days=3)).strftime("%Y/%m/%d")


def shrunk(old, new):
    """A count that lost more than 1 bid in 20 is a failed read, not news."""
    return new.get("total", {}).get("bids", 0) < old.get("total", {}).get("bids", 0) * 0.95


def pack(store, key):
    return encrypt_bytes(gzip.compress(json.dumps(store, sort_keys=True).encode("utf-8")), key)


def unpack(blob, key):
    return json.loads(gzip.decompress(decrypt_bytes(blob, key)))


def private_key():
    key = os.environ.get("HPD_PRIVATE_DATA_KEY", "").strip()
    if key:
        return key
    try:
        with open(os.path.join(ROOT, "data", "private", "HPD_PRIVATE_DATA_KEY.txt"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        sys.exit("HPD_PRIVATE_DATA_KEY is not set: bids not counted")


def read_json(path, fallback):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return fallback


def main(force):
    old = read_json(STATS, {})
    if not force and counted_today(old, datetime.datetime.now(datetime.timezone.utc)):
        print("Sent bids already counted today.")
        return
    key = private_key()
    store = read_json(LOCAL, {"emails": {}, "bids": {}})
    if os.path.exists(SAVED):
        with open(SAVED, "rb") as f:
            store = merge(unpack(f.read(), key), store)
    if not store["emails"]:
        sys.exit("No list of sent bids to start from: nothing changed")
    before = len(store["emails"])
    os.makedirs(os.path.dirname(LOCAL), exist_ok=True)
    with open(LOCAL, "w", encoding="utf-8") as f:
        json.dump(store, f)
    subprocess.run([sys.executable, "scripts/fetch_bid_history.py", "--since", since_date(store)], cwd=ROOT, check=True)
    with open(STATS, "rb") as f:
        kept = f.read()
    try:
        # Its printed summary has dollar totals: kept out of the public run log.
        subprocess.run(["node", "scripts/build-bid-win-stats.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        new = read_json(STATS, {})
        if shrunk(old, new):
            raise ValueError("the new count is much smaller than the last one")
    except (subprocess.CalledProcessError, ValueError) as error:
        with open(STATS, "wb") as f:
            f.write(kept)
        sys.exit(f"Sent bids not counted ({error}): the last count stays")
    store = read_json(LOCAL, store)
    with open(SAVED, "wb") as f:
        f.write(pack(store, key))
    print(f"Sent bids counted: {len(store['emails']) - before} new emails, {new['total']['bids']} bids with an HPD award.")


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--force", action="store_true")
    main(a.parse_args().force)
