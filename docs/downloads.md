# Downloads

The images were read from the author's own modules. They remain the property of their owners and are published
for research and interoperability. Check the sha256 before using one.

## 6 911 221, SW 11

| File | Size | sha256 | What |
|---|---|---|---|
| [`dump-1.bin`](https://github.com/emdzej/tv-module-wiki/raw/main/dump-1.bin) | 262 144 | `55c0b0c8da18527979f88ae0cf8f2ba5e416c5c4c12a878dbeb47ff3182cfb67` | the AM29F200BB, read through the bootstrap loader |
| [`dump-2.bin`](https://github.com/emdzej/tv-module-wiki/raw/main/dump-2.bin) | 262 144 | same | a second read from a separate power-up, identical |
| [`full.asm`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/full.asm) | | | the disassembly, 1,086 functions |
| [`translations.csv`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/texts/translations.csv) | | | the on-screen texts in DE, EN, FR, IT and ES |

## 6 945 298, SW 12

| File | Size | sha256 | What |
|---|---|---|---|
| [`flash.bin`](https://github.com/emdzej/tv-module-wiki/raw/main/86945298/flash.bin) | 1 048 576 | `7f5cf76a0f50a29fd6656106a74165fcd02928f9747eb56a063a439dff1e0384` | the flash, read over the I-Bus with job 06 mode 02; a second full read is byte-identical |
| [`eeprom.bin`](https://github.com/emdzej/tv-module-wiki/raw/main/86945298/eeprom.bin) | 506 | `190e2e5014ce54c6d6d49d610dd3b4527c8bee1f5e9290b065a2920161944a4f` | EEPROM ids 0x000-0x1F9, job 06 mode 03 |
| [`full.asm`](https://github.com/emdzej/tv-module-wiki/blob/main/86945298/analysis/full.asm) | | | the disassembly |

::: warning The SW 12 image has a hole
0x00E000-0x00FFFF is FF in `flash.bin` but was not read: at those addresses segment 0 shows the chip's internal
RAM and registers, not the flash. See [Reading the flash](/sw12/reading).
:::

## Tools

The analysis scripts are in [`tools/`](https://github.com/emdzej/tv-module-wiki/tree/main/tools) and the
bootstrap-loader scripts in [`bsl/`](https://github.com/emdzej/tv-module-wiki/tree/main/bsl). The disassembler
they use is a separate project.
