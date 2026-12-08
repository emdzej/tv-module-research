# tv-module-research

Reverse-engineering notes, firmware dump and tooling for a BMW TV/video module
(board 37137.010, Loewe firmware, Infineon SAF-C165-LM, AMD AM29F200BB flash).

The repo is research and documentation first. The tooling is what was needed to read
the flash and to turn the dump into a documented disassembly.

> **Private repo.** It contains the firmware dump (`dump-1.bin`, `dump-2.bin`) and vendor
> manuals (`ref/`). Keep it private unless you have the right to publish them.

## Where to start

| Path | What |
|---|---|
| `GOALS.md` | Project goals (analysis, audio-source lock, I-Bus, OSD, free space, flash over I-Bus, reverse-camera override) with status. |
| `notes.md` | Hardware notes: chip inventory, pins, bootstrap-loader entry, bench log, how the flash was read. |
| `analysis/DISASSEMBLY.md` | The main document: architecture, boot flow, the RAM flash loader, interrupts, I-Bus receive/dispatch/transmit, diagnostic jobs, hardware buses, data regions, confidence and what remains. |
| `analysis/full.asm` | The disassembly (48,262 instructions, 1,080 functions). Named functions carry a name on the header line. |
| `analysis/handlers/` | Detailed write-ups: I-Bus commands, diagnostic jobs, hardware layer, OSD format, peripherals. |
| `analysis/functions.txt`, `handlers.md`, `tables.txt`, `regions.txt`, `gaps.txt`, `strings.txt`, `sfr_usage.txt` | Generated indexes. |
| `dump-1.bin`, `dump-2.bin` | Two identical reads of the 256 KB flash (sha256 `55c0b0c8da18527979f88ae0cf8f2ba5e416c5c4c12a878dbeb47ff3182cfb67`). |
| `bsl/` | Node scripts that read the flash through the C165 bootstrap loader (see `bsl/PLAN.md`). They use MiniMon and a local `probe` checkout by absolute path, so they need adjusting on another machine. `npm install` in `bsl/` first. |
| `runs/` | Logs of the bench runs. |
| `ref/` | Instruction set manual (PDF and text) and chip datasheets (`ref/datasheets/`: TDA8376, TEA6420, SDA5273, MEGATEXT display register manual). |
| `tools/` | The analysis scripts. |

## Reproduce the analysis

The scripts use the [c166dis](https://github.com/emdzej/c166dis) disassembler. Clone it
next to this repo, or point `C166DIS` at it:

```sh
git clone https://github.com/emdzej/c166dis ~/Projects/my/bimmerz/c166dis   # default location
python3 -I tools/analyze.py analysis      # regenerates everything in analysis/ except handlers/ and DISASSEMBLY.md
python3 -I tools/cov.py                   # quick coverage report
```

`TV_DUMP=/path/to/other.bin` analyses another image (the entry points and tables are
specific to this firmware).

## Status

Every undecoded non-blank run of 32 bytes or more is data (none is inside the code areas).
The undecoded part of the image is data: OSD display lists, label tables in five languages,
the I-Bus command table and the tuner tables. Section 13 of `analysis/DISASSEMBLY.md` lists what is
still open. Interpretations are marked as guesses in the documents.

---

**Designed and built in Poland by [Michał Jaskólski](https://emdzej.pl)**
