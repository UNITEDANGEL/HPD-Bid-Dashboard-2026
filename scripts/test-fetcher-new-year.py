"""The fetcher's output and the merge agree on the file name in any year, and a 2027 job gets into the list."""
import ast, json, os, re, shutil, subprocess, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, "FetchrMatcherV5.py"), encoding="utf-8-sig").read()
fn = next(n for n in ast.parse(src).body if isinstance(n, ast.FunctionDef) and n.name == "get_export_paths")
body = ast.get_source_segment(src, fn).replace("-> Tuple[str, str]", "")
assert "now()" not in body, "the file name must not follow the calendar"
ns = {"os": os, "OUT_DIR": "mereged_data_csv_2025"}
exec(body, ns)
out = ns["get_export_paths"]()[1].replace("\\", "/")
merge = open(os.path.join(ROOT, "safe-merge-7day-fetch.js"), encoding="utf-8-sig").read()
assert re.search(r'incomingPath = "\./([^"]+)"', merge).group(1) == out, out
with tempfile.TemporaryDirectory() as t:
    os.makedirs(f"{t}/data"); os.makedirs(f"{t}/mereged_data_csv_2025"); shutil.copy(os.path.join(ROOT, "safe-merge-7day-fetch.js"), t)
    json.dump([{"OMO": "ER00001", "AwardDate": "12/30/26"}], open(f"{t}/data/COA_Fetcher_2026.json", "w"))
    json.dump([{"OMO": "ER00002", "AwardDate": "01/02/27", "AwardAmount": "488.00"}], open(f"{t}/{out}", "w"))
    subprocess.run(["node", "safe-merge-7day-fetch.js"], cwd=t, check=True, capture_output=True)
    assert [r["OMO"] for r in json.load(open(f"{t}/data/COA_Fetcher_2026.json"))] == ["ER00001", "ER00002"]
print("PASS the fetcher works past New Year")
