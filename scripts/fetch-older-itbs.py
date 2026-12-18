"""18 Dec (owner: "all the jobs ... all the older jobs and their job cards ... going back to my email"): for every award in
data/your_awards.json with no invitation yet in public/private/itb, search Gmail (read only) for HPD's INVITATION TO BID
email and save its PDF to public/documents/itb; then `node scripts/privatize_public_data.mjs` encrypts it into
public/private/itb (the plain copy stays in data/private-itb, not in git). Any year, oldest awards too.
  python scripts/fetch-older-itbs.py [--limit N]
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import FetchrMatcherV5 as F

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "documents", "itb")
os.makedirs(OUT, exist_ok=True)
F.ITB_DOWNLOAD_DIR = OUT
limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else 10000

awards = json.load(open(os.path.join(ROOT, "data", "your_awards.json"), encoding="utf-8"))
have = {f.split("_")[0] for f in os.listdir(os.path.join(ROOT, "public", "private", "itb"))}
have |= {f.split("_")[0] for f in os.listdir(OUT)}
missing = sorted(o for o in awards if o not in have)[:limit]
print(f"awards {len(awards)}, with an invitation {len(awards) - len([o for o in awards if o not in have])}, to look for {len(missing)}")
svc = F.get_gmail_service()
found = 0
for i, omo in enumerate(missing, 1):
    msgs = []
    for q in (f'from:OMOBid@hpd.nyc.gov {omo} has:attachment filename:pdf', f'"Invitation to Bid" {omo} has:attachment filename:pdf'):
        try:
            msgs = svc.users().messages().list(userId="me", q=q, maxResults=5).execute(num_retries=3).get("messages", [])
        except Exception as e:
            print(f"{omo}: search error {e}"); msgs = []
        if msgs: break
    got = False
    for m in msgs:
        try:
            full = svc.users().messages().get(userId="me", id=m["id"], format="full").execute(num_retries=3)
        except Exception:
            continue
        for path, name in F.download_itb_attachments(svc, full):
            base = os.path.basename(path)
            if base.upper().startswith(omo):
                got = True
            else:
                os.remove(path)  # another job's PDF in the same email: not this job's invitation
        if got: break
    found += got
    if i % 25 == 0: print(f"{i}/{len(missing)} looked at, {found} found")
    time.sleep(0.05)
print(f"done: {found} of {len(missing)} invitations found in Gmail")
