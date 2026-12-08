"""Coverage report for the TV module dump using the local c166dis library.
usage: python3 -I cov.py [extra hex entries...]   (dump: ../dump-1.bin, or TV_DUMP=path)"""
import sys, struct
import os
# c166dis: https://github.com/emdzej/c166dis (override the location with C166DIS=/path)
sys.path.insert(0, os.environ.get("C166DIS", os.path.expanduser("~/Projects/my/bimmerz/c166dis")))
from c166dis.cfg import Image, Walker

DUMP = os.environ.get("TV_DUMP", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dump-1.bin"))
buf = open(DUMP, "rb").read()
# flash is the code space; file 0x600-0x20FF is copied to RAM 0xC500-0xDFFF at start-up
# (code at 0x500), so RAM-resident code is mapped from there.
img = Image(buf, [(0, 0xC4FF, 0), (0xC500, 0xDFFF, 0x600), (0xE000, 0x3FFFF, 0xE000)])

# 0x66A is the end of the loader's reply-template data (ED 03 3F A0 00 ...), not code.
DENY = {0x00066A}

def code_ok(a):
    if a in DENY:
        return False
    o = img.off(a)
    return o is not None and o + 1 < len(buf) and not (buf[o] == buf[o+1] and buf[o] in (0x00, 0xFF))

EXTRA = [0x02DF52, 0x02DF78, 0x0338A0, 0x0342AE, 0x03AFF6, 0x03C704, 0x03F426]  # real functions the gapscan starts sat 2 bytes inside (gapscan_functions.md)

def seeds():
    s = [0x200, 0x546, 0x366]
    s += [i for i in range(0, 0x200, 4) if buf[i] == 0xFA]
    for i in range(0, 0x80, 4):                       # interrupt handler pointers
        off, seg = struct.unpack_from("<HH", buf, 0x10000 + i)
        s.append(seg << 16 | off)
    s.append(0x23744)                                  # app entry (far pointer at 0x010080)
    p = 0x10084                                       # I-Bus command -> handler records: cmd, 0, off16, seg16
    while buf[p] != 0 or p == 0x10084:
        off, seg = struct.unpack_from("<HH", buf, p + 2)
        s.append(seg << 16 | off)
        p += 6
    off, seg = struct.unpack_from("<HH", buf, p + 2)  # the cmd 0 default entry
    s.append(seg << 16 | off)
    p = 0x12C6C                                       # diagnostic job -> handler records, 0xFD ends
    while True:
        off, seg = struct.unpack_from("<HH", buf, p + 2)
        s.append(seg << 16 | off)
        if buf[p] == 0xFD:
            break
        p += 6
    s += [0xC50A]                                      # first routine of the RAM image (loader port/ASC0 set-up copy)
    s += [0xC940 + 4 * i for i in range(8)]           # RAM-loader sub-command JMPA table (file 0xA40)
    s += EXTRA
    return s

def build():
    w = Walker(img, code_ok)
    w.run(seeds())
    return w

if __name__ == "__main__":
    EXTRA += [int(x, 16) for x in sys.argv[1:]]
    w = build()
    print("insns", len(w.insns), "funcs", len(w.funcs), "bytes", len(w.owner), "invalid", len(w.invalid))
    for pc, why in sorted(w.invalid.items())[:20]:
        print("  invalid %06X %s" % (pc, why))
    for base in range(0, 0x40000, 0x2000):
        nonff = sum(1 for o in range(base, base+0x2000) if buf[o] != 0xFF)
        dec = sum(1 for o in range(base, base+0x2000) if o in w.owner)
        print("%05X nonFF %4d decoded %4d" % (base, nonff, dec))
