"""Walker set-up for TV module 86945298 HW02 SW12 (1 MB image) using the local c166dis library.
usage: python3 -I cov.py   (dump: ../../86945298/flash.bin, or TV_DUMP=path)"""
import sys, struct, re, os
sys.path.insert(0, os.environ.get("C166DIS", os.path.expanduser("~/Projects/my/bimmerz/c166dis")))
from c166dis.cfg import Image, Walker

DUMP = os.environ.get("TV_DUMP", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "86945298", "flash.bin"))
buf = open(DUMP, "rb").read()
# File offset = CPU address for segments 0x00-0x0F (937 of 998 far-call targets land on function starts).
# 0x00E000-0x00FFFF is on-chip RAM/SFRs in running mode (and FF in the file: not read), so it is left unmapped.
img = Image(buf, [(0, 0xDFFF, 0), (0x10000, 0xFFFFF, 0x10000)])

DENY = set()

def code_ok(a):
    if a in DENY:
        return False
    o = img.off(a)
    return o is not None and o + 1 < len(buf) and not (buf[o] == buf[o+1] and buf[o] in (0x00, 0xFF))

# Diagnostic job handlers: the compare chain on the job byte at 0x0860C0 (job -> handler label)
DIAG_JOBS = {0x01: 0x086190, 0x04: 0x0861A0, 0x05: 0x0861B0, 0x06: 0x086218, 0x07: 0x086228, 0x0B: 0x086256,
             0x0E: 0x086266, 0x0F: 0x08626E, 0x11: 0x08627E, 0x14: 0x086310, 0x1B: 0x086320, 0x1C: 0x08732C,
             0x30: 0x088A16, 0x9B: 0x088BA2, 0x9C: 0x088CD2, 0x9D: 0x088DFC, 0x9F: 0x088E52, 0x00: 0x086134}

def far_call_targets():
    """CALLS seg:off targets (seg 0-F) that start after a return or with PUSH / MOV [-R0]."""
    out = set()
    for m in re.finditer(rb"\xda(.)(..)", buf, re.S):
        s = m.group(1)[0]; o = int.from_bytes(m.group(2), "little"); f = s << 16 | o
        if s < 0x10 and 0x200 <= f < len(buf) and not (0xE000 <= f < 0x10000) and \
           (buf[f-2:f] in (b"\xdb\x00", b"\xcb\x00") or buf[f] in (0xEC, 0x88)):
            out.add(f)
    return out

def seeds():
    s = [0x6000]                                       # reset: vector 0 is JMPS 00:6000
    s += [i for i in range(0, 0x200, 4) if buf[i] == 0xFA and buf[i+1] < 0x10]
    s += list(DIAG_JOBS.values())
    s += sorted(far_call_targets())
    return s

def build():
    w = Walker(img, code_ok)
    w.run(seeds())
    return w

if __name__ == "__main__":
    w = build()
    print("insns", len(w.insns), "funcs", len(w.funcs), "bytes", len(w.owner), "invalid", len(w.invalid))
