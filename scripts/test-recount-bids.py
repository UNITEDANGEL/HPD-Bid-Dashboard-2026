"""Sent bids counted by themselves once a day (scripts/recount_bids.py)."""
import base64
import datetime
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import recount_bids as r  # noqa: E402

utc = datetime.timezone.utc
at = lambda *a: datetime.datetime(*a, tzinfo=utc)  # noqa: E731

# Once per New York day: 11 PM and 1 AM New York are two days, though both are the 30th in UTC.
stats = {"generatedAt": "2026-12-30T04:00:00.000Z"}  # 11 PM on the 29th
assert r.counted_today(stats, at(2026, 12, 30, 4, 30))
assert not r.counted_today(stats, at(2026, 12, 30, 6, 0))
assert not r.counted_today({}, at(2026, 12, 30, 6, 0))

one = {"price": 300, "sentAt": 1000, "how": "name", "revised": False}
two = {"price": 280, "sentAt": 2000, "how": "name", "revised": True}
a = {"emails": {"m1": {"sentAt": 1000, "found": 1}}, "bids": {"ER00001": [one]}}
b = {"emails": {"m2": {"sentAt": 2000, "found": 1}}, "bids": {"ER00001": [two, one], "ER00002": [two]}}
m = r.merge(a, b)
assert set(m["emails"]) == {"m1", "m2"}
assert m["bids"]["ER00001"] == [one, two], "each send once, oldest first"
assert m["bids"]["ER00002"] == [two]
assert a["bids"]["ER00001"] == [one], "the lists given are not changed"

noon = int(at(2026, 12, 29, 17).timestamp() * 1000)
assert r.since_date({"emails": {"m": {"sentAt": noon}, "old": {"sentAt": 1000}}}) == "2026/12/26"

assert r.shrunk({"total": {"bids": 1788}}, {"total": {"bids": 900}})
assert not r.shrunk({"total": {"bids": 1788}}, {"total": {"bids": 1795}})
assert not r.shrunk({}, {"total": {"bids": 5}})

key = base64.b64encode(os.urandom(32)).decode()
blob = r.pack(m, key)
assert r.unpack(blob, key) == m
assert b"ER00001" not in blob, "no job or price readable in the saved list"

# The scheduled fetch runs it and saves both files; the readable list is never committed.
with open(os.path.join(ROOT, ".github", "workflows", "run-fetcher.yml"), encoding="utf-8-sig") as f:
    flow = f.read()
assert flow.index("python scripts/recount_bids.py") < flow.index("- name: Commit fetcher output")
assert "git add public/data/bid_win_stats.json data/master/bid-history.json.enc" in flow
assert "bid_history.json" not in flow
print("recount bids: all checks passed")
