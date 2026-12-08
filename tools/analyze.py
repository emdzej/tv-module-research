"""Full analysis of the TV module flash dump -> analysis/ outputs.
Uses the local c166dis library (owner's own, unpublished; do not publish).
usage: python3 -I analyze.py OUTDIR
Outputs: full.asm, functions.txt, tables.txt, strings.txt, regions.txt, sfr_usage.txt"""
import sys, os, re, struct, math
from collections import Counter, defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cov
from c166dis.isa import format_insn
from c166dis.cfg import Walker

buf = cov.buf
out = sys.argv[1]
os.makedirs(out, exist_ok=True)

w = cov.build()
base_funcs = len(w.funcs)

# --- growth passes, repeated until nothing changes:
#   1. neighbour slots of far-pointer tables that point at known functions
#   2. immediate far-pointer pairs (MOV Rn,#off ; MOV Rn+1,#seg) in code
#   3. code that follows a decoded function end (RET/JMP) in an undecoded gap
def datapos(p):
    return p not in w.owner and (p + 3) not in w.owner

tables = {}                 # table slot address -> target
imm = {}                    # code address of the pair -> target
follow = set()              # function starts found after a terminator
TERM = ("ret", "jmp", "stop")
def pass_tables():
    n = 0
    funcs = set(w.funcs)
    for p in range(0, len(buf) - 3, 2):
        if not datapos(p):
            continue
        off, seg = struct.unpack_from("<HH", buf, p)
        if seg > 3 or (seg << 16 | off) not in funcs:
            continue
        for stride in (4, 6):
            for k in (-3, -2, -1, 1, 2, 3):
                q = p + k * stride
                if q < 0 or q + 3 >= len(buf) or not datapos(q):
                    continue
                o2, s2 = struct.unpack_from("<HH", buf, q)
                t = s2 << 16 | o2
                if s2 > 3 or o2 & 1 or t < 0x200 or buf[t] == 0xFF or t in w.insns:
                    continue
                if w.try_entry(t, limit=600):
                    tables[q] = t
                    n += 1
    return n
def pass_imm():
    n = 0
    pcs = sorted(w.insns)
    for i in range(len(pcs) - 1):
        a, b = w.insns[pcs[i]], w.insns[pcs[i + 1]]
        if a.mnem == "MOV" and b.mnem == "MOV" and len(a.ops) == 2 and len(b.ops) == 2 \
           and a.ops[0][0] == "r" and b.ops[0][0] == "r" and b.ops[0][1] == a.ops[0][1] + 1 \
           and a.ops[1][0] == "imm" and b.ops[1][0] == "imm":
            off, seg = a.ops[1][1] & 0xFFFF, b.ops[1][1] & 0xFFFF
            t = seg << 16 | off
            if seg <= 3 and off >= 0x100 and not off & 1 and t < 0x40000 and buf[t] != 0xFF and t not in w.insns:
                if w.try_entry(t, limit=600):
                    imm[pcs[i]] = t
                    n += 1
    return n
def pass_follow():
    n = 0
    for pc in sorted(w.insns):
        i = w.insns[pc]
        if i.flow in TERM and not (i.flow == "jmp" and i.cond not in (None, 0) and False):
            nx = pc + i.size
            if nx not in w.insns and nx not in w.owner and cov.code_ok(nx) and nx & 1 == 0 and buf[nx] != 0xFF:
                if w.try_entry(nx, limit=3000, accept=lambda sub: len(sub.insns) >= 3):
                    follow.add(nx)
                    n += 1
    return n
def pass_jmpi():
    # JMPI cc,[Rx] jumps into a table of stubs that starts right after it: 4-byte JMPA (ea 00 lo hi)
    # or 2-byte JMPR cc_UC (0d disp). Each stub is its own entry; the run ends at the first other byte pair.
    n = 0
    for pc in sorted(w.insns):
        i = w.insns[pc]
        if i.mnem != "JMPI":
            continue
        p = pc + i.size
        seg = pc & 0xFF0000
        cnt = 0
        while p < len(buf) - 3 and cnt < 128:
            if buf[p] == 0xEA and buf[p + 1] == 0x00:
                sz = 4
            elif buf[p] == 0x0D:
                sz = 2
            else:
                break
            if p not in w.insns:
                if not w.try_entry(p, limit=3000):
                    break
                n += 1
            jtab.add(p)
            p += sz; cnt += 1
    return n
BULK = [(0x4000, 0x9E00), (0x10000, 0x1DA00), (0x36000, 0x37B00)]   # known data areas: not scanned
gapfound = set()
def pass_gaps():
    # undecoded runs inside the code areas: try every even offset, first accepted walk wins
    n = 0
    o = 0
    while o < len(buf):
        if o in w.owner or buf[o] == 0xFF or any(a <= o < b for a, b in BULK):
            o += 1; continue
        s0 = o
        while o < len(buf) and o not in w.owner and not any(a <= o < b for a, b in BULK) \
              and not (buf[o:o + 8] == b"\xff" * 8):
            o += 1
        if o - s0 < 8:
            continue
        p = s0 + (s0 & 1)
        while p < o - 2:
            if p not in w.owner and cov.code_ok(p) and w.try_entry(p, limit=3000, accept=lambda sub: len(sub.insns) >= 4):
                gapfound.add(p); n += 1
                while p < o and p in w.owner:
                    p += 2
                continue
            p += 2
    return n
jtab = set()
rounds = 0
while rounds < 80:
    rounds += 1
    b = pass_jmpi(); g = pass_gaps(); a = pass_tables(); c = pass_follow() + g   # pass_imm disabled: MOV Rn,#off ; MOV Rn+1,#x is a DPP page (page*0x4000) for data pointers, so it cannot be told from a code segment
    print("round", rounds, "tables", a, "jmpi", b, "follow", c, "insns", len(w.insns))
    if a + b + c == 0:
        break

# --- listing
names = {0x0: "reset", 0x200: "start", 0x546: "boot_check", 0x24A: "init_table_walk",
         0x366: "enter_ram_loader", 0x500: "copy_loader_to_ram", 0x30E0: "far_jump_trampoline",
         0xC600: "ram_loader_main", 0x23744: "app_main", 0x2FE20: "isr_asc0_rx", 0x2B62E: "ibus_rx_byte"}
names.update({0x1FD28: "ibus_tx_begin", 0x1FD2E: "ibus_tx_push", 0x1FD3E: "ibus_tx_send", 0x1FDF0: "ibus_send_byte",
              0x1DB58: "ibus_send_frame", 0x1E326: "i2cB_send_byte", 0x1E0B8: "i2cA_prim_1E0B8", 0x1DE10: "i2cA_prim_1DE10",
              0x1D9CC: "ibus_dispatch", 0x2B864: "rx_peek", 0x2B8C2: "rx_next_frame", 0x24B4A: "diag_dispatch",
              0x278D6: "i2cB_write2", 0x3DB78: "i2cB_write_long", 0x1E42A: "i2cB_send_msg", 0x3D95E: "osd_cell_addr"})
p = 0x10084
while True:                                           # I-Bus command table
    cmd = buf[p]
    off, seg = struct.unpack_from("<HH", buf, p + 2)
    names.setdefault(seg << 16 | off, "ibus_cmd_%02X" % cmd)
    if cmd == 0: break
    p += 6
p = 0x12C6C
while True:                                           # diagnostic job table
    job = buf[p]
    off, seg = struct.unpack_from("<HH", buf, p + 2)
    names.setdefault(seg << 16 | off, "diag_job_%02X" % job)
    if job == 0xFD: break
    p += 6
for i in range(8):
    names[0xC940 + 4 * i] = "loader_sub_%X" % (0xF0 + i)
names.update({0xCF32: "loader_flash_program", 0xCFF4: "loader_reply", 0xD17E: "loader_rx_wait", 0xCD0C: "loader_flash_erase"})
with open(os.path.join(out, "full.asm"), "w") as f:
    f.write("; TV module flash dump, recursive-descent listing (logical addresses)\n")
    f.write("; 0xC500-0xDFFF is the RAM image copied from flash 0x600-0x20FF at start-up\n")
    for pc in sorted(w.insns):
        i = w.insns[pc]
        if pc in w.funcs:
            f.write("\n; ---- function %06X %s  (%d callers)\n" % (pc, names.get(pc, ""), len(w.callers.get(pc, ()))))
        elif pc in w.leaders:
            f.write("%06X:\n" % pc)
        f.write("  %06X  %-10s %s\n" % (pc, i.raw.hex(), format_insn(i)))

# --- function index
pcs = sorted(w.insns)
funcs = sorted(w.funcs & set(w.insns))
with open(os.path.join(out, "functions.txt"), "w") as f:
    f.write("addr    insns bytes callers origin  name   (origin: seed/call = reached from code or vector tables; table = only via a data pointer neighbour)\n")
    for a in funcs:
        n = 0; size = 0; pc = a; calls = set()
        while pc in w.insns and n < 5000:
            i = w.insns[pc]; n += 1; size += i.size
            calls |= {t for t in i.targets if i.flow == "call"} if False else set()
            if i.flow in ("ret", "stop") or (i.flow == "jmp" and False):
                break
            pc += i.size
        org = "table" if (a in set(tables.values()) and not w.callers.get(a)) else ("imm" if a in set(imm.values()) and not w.callers.get(a) else ("follow" if a in follow and not w.callers.get(a) else ("gapscan" if a in gapfound and not w.callers.get(a) else "call/seed")))
        f.write("%06X %5d %5d %7d %-9s %s\n" % (a, n, size, len(w.callers.get(a, ())), org, names.get(a, "")))
with open(os.path.join(out, "tables.txt"), "w") as f:
    f.write("far-pointer table slots whose target decodes as code (found by neighbour extension)\n")
    for q, t in sorted(tables.items()):
        f.write("%05X -> %06X\n" % (q, t))

# --- strings
with open(os.path.join(out, "strings.txt"), "w") as f:
    for m in re.finditer(rb"[\x20-\x7e]{5,}", buf):
        f.write("%06X  %s\n" % (m.start(), m.group().decode()))

# --- regions
def ent(b):
    c = Counter(b); n = len(b)
    return -sum(v / n * math.log2(v / n) for v in c.values())
BL = 0x100
runs = []
for base in range(0, len(buf), BL):
    blk = buf[base:base + BL]
    ff = blk.count(0xFF) / BL
    dec = sum(1 for o in range(base, base + BL) if o in w.owner) / BL
    asc = sum(1 for x in blk if 0x20 <= x < 0x7f) / BL
    if ff > .95: k = "blank"
    elif dec > .6: k = "code"
    elif asc > .6: k = "text"
    else: k = "data"
    if runs and runs[-1][2] == k: runs[-1][1] = base + BL
    else: runs.append([base, base + BL, k])
with open(os.path.join(out, "regions.txt"), "w") as f:
    for s, e, k in runs:
        f.write("%05X-%05X %6d %s\n" % (s, e - 1, e - s, k))
tot = Counter()
for s, e, k in runs: tot[k] += e - s

# --- SFR usage
sfr = defaultdict(int)
for pc, i in w.insns.items():
    txt = format_insn(i)
    for m in re.finditer(r"\b(S0\w+|SSC\w*|T[2-6]\w*|P\d\w*|DP\d|ADC\w*|CC\d+\w*|CAPREL|CC\w+IC|PECC\d|WDT\w*|XP\dIC|EXICON|SYSCON|BUSCON\d|ADDRSEL\d)\b", txt):
        sfr[m.group(1)] += 1
with open(os.path.join(out, "sfr_usage.txt"), "w") as f:
    for k, v in sorted(sfr.items()):
        f.write("%-10s %d\n" % (k, v))

print("insns", len(w.insns), "funcs", len(w.funcs), "(from %d)" % base_funcs, "decoded bytes", len(w.owner),
      "table", len(tables), "jmpi", len(jtab), "follow", len(follow), "gapscan", len(gapfound), "rounds", rounds)
print("regions bytes:", dict(tot))


# --- per-function profiles for the named handlers -> handlers.md
def extent(a):
    seen = set(); st = [a]
    while st:
        pc = st.pop()
        while pc in w.insns and pc not in seen:
            seen.add(pc)
            i = w.insns[pc]
            if i.flow == "cjmp":
                st += list(i.targets)
            if i.flow == "jmp":
                st += list(i.targets); break
            if i.flow in ("ret", "ijmp", "stop"):
                break
            pc += i.size
    return sorted(seen)
def strat(addr):
    o = addr & 0x3FFFF
    if o + 6 > len(buf): return None
    seg = buf[o:o + 40]
    txt = bytes(c for c in seg.split(b"\x00")[0])
    if len(txt) >= 5 and all(0x20 <= c < 0x7f for c in txt):
        return txt.decode("latin-1")
    return None
sel = [a for a in sorted(names) if a in w.insns and not (0xC940 <= a <= 0xC95F) and a >= 0x200]
with open(os.path.join(out, "handlers.md"), "w") as f:
    f.write("# Handler profiles (generated by tools/analyze.py)\n\nFor each named function: size, direct callees, port/SFR use, RAM variables, constants compared, text referenced.\n")
    for a in sel:
        ex = extent(a)
        callees = Counter(); sfrs = Counter(); ram = Counter(); cmps = []; txts = []
        pcs2 = ex
        for pc in pcs2:
            i = w.insns[pc]
            t = format_insn(i)
            if i.flow == "call":
                for tg in i.targets: callees[names.get(tg, "%06X" % tg)] += 1
            for m in re.finditer(r"\b(P[2356]\.\d+|S0\w+|SSC\w*|T[2-6]\w*|WDTCON)\b", t): sfrs[m.group(1)] += 1
            for m in re.finditer(r"0x([89AB][0-9A-F]{3})\b", t): ram[int(m.group(1), 16)] += 1
            for m in re.finditer(r"0x(FD[0-9A-F]{2})\.(\d+)", t): ram["%s.%s" % (m.group(1), m.group(2))] += 1
            if i.mnem in ("CMPB", "CMP") and len(i.ops) == 2 and i.ops[1][0] == "imm" and len(cmps) < 24:
                cmps.append("%X" % (i.ops[1][1] & 0xFFFF))
        for j in range(len(pcs2) - 1):
            x, y = w.insns[pcs2[j]], w.insns[pcs2[j + 1]]
            if x.mnem == "MOV" and y.mnem == "MOV" and x.ops[1][0] == "imm" and y.ops[1][0] == "imm" and y.ops[0][0] == "r" and y.ops[0][1] == x.ops[0][1] + 1:
                t = (y.ops[1][1] & 3) << 16 | x.ops[1][1] & 0xFFFF
                tx = strat(t)
                if tx and len(txts) < 8: txts.append("%05X %r" % (t, tx.strip()))
        f.write("\n## %06X %s\n- %d insns, %d bytes, %d callers\n" % (a, names[a], len(ex), sum(w.insns[p].size for p in ex), len(w.callers.get(a, ()))))
        if callees: f.write("- calls: " + ", ".join("%s x%d" % kv for kv in callees.most_common(12)) + "\n")
        if sfrs: f.write("- hardware: " + ", ".join("%s x%d" % kv for kv in sfrs.most_common(10)) + "\n")
        if ram: f.write("- RAM/flags: " + ", ".join("%s" % (("0x%04X" % k) if isinstance(k, int) else k) + (" x%d" % v) for k, v in ram.most_common(14)) + "\n")
        if cmps: f.write("- compares with: " + " ".join(cmps) + "\n")
        if txts: f.write("- text: " + "; ".join(txts) + "\n")

# --- gaps.txt: every undecoded non-blank run of 32+ bytes, with a rough class
def classify(blk):
    n = len(blk)
    asc = sum(1 for x in blk if 0x20 <= x < 0x7f) / n
    zero = blk.count(0) / n
    hi = sum(1 for x in blk if x >= 0x80) / n
    pairs = sum(1 for i in range(0, n - 3, 4) if blk[i + 2] in (0, 1, 2, 3, 4, 5, 6, 7) and blk[i + 3] == 0) / max(1, n // 4)
    if asc > .75: return "text"
    if pairs > .5: return "far-pointer table"
    if zero > .45: return "sparse table / zero-heavy"
    if hi > .4 and asc > .3: return "display-list / mixed text"
    if len(set(blk)) < 24: return "bitmap or pattern"
    return "unclassified data"
runs = []
o = 0
while o < len(buf):
    if o in w.owner or buf[o] == 0xFF:
        o += 1; continue
    s0 = o
    while o < len(buf) and o not in w.owner and not (buf[o] == 0xFF and buf[o:o + 8] == b"\xff" * 8):
        o += 1
    if o - s0 >= 32: runs.append((s0, o))
tot = 0
with open(os.path.join(out, "gaps.txt"), "w") as f:
    f.write("undecoded non-blank runs of 32+ bytes: start end bytes class\n")
    for a, b in runs:
        tot += b - a
        why = ""
        if not any(x <= a < y for x, y in BULK):
            sub = Walker(w.img, w.code_ok, w.strict); sub.base = w; sub.limit = 3000
            sub.run([a])
            why = "  walk from start: %d insns, %s" % (len(sub.insns), "; ".join("%06X %s" % kv for kv in list(sub.invalid.items())[:2]) or "clean")
        f.write("%05X %05X %6d  %s%s\n" % (a, b - 1, b - a, classify(buf[a:b]), why))
    f.write("total %d bytes in %d runs\n" % (tot, len(runs)))
print("gaps:", len(runs), "runs", tot, "bytes")

# --- review of heuristic function starts: what supports each one besides a clean decode?
ptr_words = set()
for p in range(0, len(buf) - 3, 2):
    if p in w.owner:
        continue
    off, seg = struct.unpack_from("<HH", buf, p)
    if seg <= 3:
        ptr_words.add(seg << 16 | off)
with open(os.path.join(out, "heuristic_review.txt"), "w") as f:
    f.write("function starts found by a heuristic pass (origin gapscan, follow, table) and the evidence for each\n")
    f.write("addr    origin   insns evidence  (jump = another function jumps in, ptr = a data far pointer names it, after = follows a function end, none = clean decode only)\n")
    cnt = Counter()
    for a in sorted(set(gapfound) | follow | set(tables.values())):
        if a not in w.insns or w.callers.get(a):
            continue
        org = "gapscan" if a in gapfound else ("follow" if a in follow else "table")
        ev = []
        if any(j not in range(a, a + 1) for j in w.jumps_from.get(a, ())): ev.append("jump")
        if a in ptr_words: ev.append("ptr")
        prev = [q for q in (a - 2, a - 4) if q in w.insns and q + w.insns[q].size == a]
        if prev and w.insns[prev[0]].flow in ("ret", "jmp", "stop"): ev.append("after")
        n = len(extent(a))
        cnt[(org, "+".join(ev) or "none")] += 1
        f.write("%06X %-8s %5d %s\n" % (a, org, n, "+".join(ev) or "none"))
    f.write("\nsummary\n")
    for k, v in sorted(cnt.items()):
        f.write("%-8s %-16s %d\n" % (k[0], k[1], v))
print("heuristic review:", dict(cnt))

# --- code-likeness scan of the data areas (candidates only, nothing is merged)
def run_score(start):
    pc = start; n = 0; br = 0; ok = 0; bounds = set(); tg = []
    while n < 400:
        try:
            i = w.img.decode(pc, True)
        except Exception:
            return None
        if not cov.code_ok(pc):
            return None
        bounds.add(pc); n += 1
        if i.flow in ("jmp", "cjmp", "call"):
            for t in i.targets: tg.append(t)
        if i.flow in ("ret", "jmp", "stop", "ijmp"):
            break
        pc += i.size
    else:
        return None
    if n < 24 or len(tg) < 3:
        return None
    good = sum(1 for t in tg if t in bounds or t in w.insns or t in w.funcs)
    return n, len(tg), good / len(tg)
cands = []
for lo, hi in BULK:
    p = lo
    while p < hi:
        if p not in w.owner and buf[p:p + 2] != b"\xff\xff":
            r = run_score(p)
            if r and r[2] >= 0.95:
                cands.append((p, r)); p += 2 * r[0]; continue
        p += 2
with open(os.path.join(out, "data_area_code_candidates.txt"), "w") as f:
    f.write("runs in the data areas that look like code: 24+ clean instructions, 3+ branch/call targets, 95 %+ of them landing on instruction boundaries or known functions (not merged)\n")
    for p, r in cands:
        f.write("%06X insns %d targets %d landing %.2f\n" % (p, r[0], r[1], r[2]))
print("data-area candidates:", len(cands))
