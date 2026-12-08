"""Classify the dump into code / text / table / blank regions and extract strings.
usage: python3 -I regions.py OUTDIR   (imports cov.py from the same dir)"""
import sys, os, re, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.argv = [sys.argv[0]] + sys.argv[1:]
import cov
from collections import Counter
buf = cov.buf
out = sys.argv[1]
w = cov.build()
os.makedirs(out, exist_ok=True)

# strings
with open(os.path.join(out, "strings.txt"), "w") as f:
    for m in re.finditer(rb"[\x20-\x7e]{5,}", buf):
        f.write("%06X  %s\n" % (m.start(), m.group().decode()))

def ent(b):
    c = Counter(b); n = len(b)
    return -sum(v/n*math.log2(v/n) for v in c.values())

BL = 0x100
rows = []
for base in range(0, len(buf), BL):
    blk = buf[base:base+BL]
    ff = blk.count(0xFF)/BL
    dec = sum(1 for o in range(base, base+BL) if o in w.owner)/BL
    asc = sum(1 for x in blk if 0x20 <= x < 0x7f)/BL
    zero = blk.count(0)/BL
    e = ent(blk)
    if ff > .95: k = "blank"
    elif dec > .6: k = "code"
    elif asc > .6: k = "text"
    elif zero > .4: k = "table0"
    else: k = "data"
    rows.append((base, k, dec, asc, ff, e))
# merge runs
runs = []
for r in rows:
    if runs and runs[-1][2] == r[1]:
        runs[-1][1] = r[0] + BL
    else:
        runs.append([r[0], r[0] + BL, r[1]])
with open(os.path.join(out, "regions.txt"), "w") as f:
    for s, e, k in runs:
        f.write("%05X-%05X  %6d  %s\n" % (s, e - 1, e - s, k))
print(len(runs), "runs")
for s, e, k in runs: print("%05X-%05X %6d %s" % (s, e-1, e-s, k))
