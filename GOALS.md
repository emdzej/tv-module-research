# Goals

1. Full analysis and disassembly of the firmware dump, everything documented (`analysis/DISASSEMBLY.md` and `analysis/handlers/`). Status: code coverage complete; open items are listed in DISASSEMBLY.md section 13.
2. **Prevent the module from switching the audio source from the current one to TV, when that is wanted** (so the car keeps playing the current source, for example radio or the navigation audio, while the module is on or in the background). Status: not started beyond locating the code (below).
3. Keep the repository (`emdzej/tv-module-research`, private) and the c166dis tool up to date.

Further goals (added later; each is a documented deliverable of the analysis):

4. I-Bus command handling: full list of handled commands and what each does. Status: handler table decoded, per-command meanings partly guessed from the usual BMW table (`analysis/handlers/ibus_commands.md`).
5. OSD handling: how the firmware draws text and menus. Status: display lists, bus B writers and the cell model documented; chip registers need the MEGATEXT software manual (`osd_format.md`, `sda5273_datasheet.md`).
6. OSD colours: Status: colour plane format known (background bits 6-4, foreground bits 3-1), palette meaning for the SDA5273 not documented in the short-form datasheet (`osd_format.md`).
7. OSD translations: Status: five-language (DE, EN, FR, IT, ES) label tables located, 22-byte records (`DISASSEMBLY.md` section 8, `osd_format.md`). To do: a full text export per language.
8. Program space left for new features without a full rewrite (see "Free space" below).
9. Is a rewrite possible (see "Rewrite feasibility" below).
10. Reading and writing flash through I-Bus commands (see "Flash access over the I-Bus" below).
11. Overriding the backup-camera (reverse) switch through the I-Bus. Status: not started; needs the camera/reverse input found in the I/O code (port pin or PCF8574A bit) and the I-Bus message that carries reverse gear, then a patch point.

## Goal 2: where to start

The audio source is chosen by the TEA6420 matrix (I2C bus A, address 0x98), see `analysis/handlers/datasheet_decode.md` section 2 and `analysis/handlers/peripherals.md` section 2.3.

- Writer: 0x01EC6C writes the two TEA6420 bytes (output 2 first, 0x20, then output 1) from the state bytes 0x843B and 0x843F. 0x01EB4A initialises the state, 0x01EB6E is the mute/unmute path, 0x01EB9E/0x01EC46 mute (input code 5) before a change.
- Decision inputs: the flags `0xFD02.7` (mute during tuning), `0xFD00.11` (after lock), `0xFD04.8`, `0xBD47` bits 0-3 (bus-driven mode and start-up state), and 0x844C.
- Start-up values: 0x843B = 3 (input 4) and 0x843F = 5 (mute).
- Open facts needed first: which board signal each TEA6420 input is wired to (not visible in the code; needs the netlist or a measurement, so which input is "TV audio" is unknown), and which I-Bus/diagnostic commands make the module ask for the audio source.
- Candidate approaches (to be evaluated, not decided): (a) patch 0x01EC6C or its callers so the TV input code is never written while another source is active; (b) patch the condition that sets 0x843B to the TV input; (c) change the source-select message the module sends on the I-Bus. A flash patch also needs the loader checksums recomputed (`1C F0/F1`) and the app header kept valid.
- Constraint: do not touch the boot sector; test on the bench module through the RAM loader only after the change is verified in an emulator or against a dump.

## Free space (goal 8)

Blank (0xFF) runs of at least 64 bytes in dump-1.bin, total 38,912 bytes (15% of the image):

| Range | Bytes | Note |
|---|---|---|
| 0x09D4A-0x0FFFF | 25,270 | largest block; segment 0, after the OSD data, inside the 0x8000-0xFFFF 32 KB flash sector (that sector also holds OSD data, so changing it means erase and rewrite of the whole sector) |
| 0x36118-0x36FFF | 3,816 | between the app header/init table at 0x36000 and the second init table at 0x37000 (parts are part of the start-up tables; check before use) |
| 0x0329A-0x03FFF | 3,430 | inside the boot sector (0x0000-0x3FFF), which the loader refuses to write |
| 0x023C8-0x02FFF | 3,128 | boot sector as well |
| others | < 900 each | small gaps, partly boot sector |

Usable for new code without touching the boot sector: about 25 KB at 0x09D4A-0x0FFFF plus the gap around 0x36118. New code in segment 0 is called with CALLS 0x00:addr; note that the RAM loader copy of flash 0x600-0x20FF lives in segment 0 too and must stay. Hook points must be patched by overwriting existing instructions with a jump to the new code. Caveat: flash can only be written 1-to-0 without an erase, so a patch to a used sector needs a read-erase-rewrite of that sector (the loader has `1C F2` erase and `07 02` write).

## Rewrite feasibility (goal 9)

Assessment (guess until tested): a full rewrite is possible but not needed. The hardware layer is fully understood (bus A I2C chips with datasheets, bus B OSD chip protocol only partly, bus C unknown slave, I-Bus UART, flash loader), so a replacement firmware is conceivable. The risks are the undocumented OSD register map and the bus C companion. Patching with a hook into the 25 KB free block is far cheaper and reversible, and the RAM loader in the boot sector means a bad flash cannot brick the module (the boot sector is never erased by `F2`; avoid `F3`).

## Flash access over the I-Bus (goal 10)

Much of this already exists in the firmware (`analysis/handlers/diag_jobs.md`, `DISASSEMBLY.md` section 10): diagnostic job 0x06 reads any address 0-0x7FFFF, job 0x07 writes RAM and EEPROM, job 0x11 jumps to the RAM loader, whose commands `06 02` read flash, `07 02` write flash, `1C F2` erase, `1C F0/F1` checksum, `F7` baud are all framed as I-Bus messages (`3F LEN ED cmd ... XOR`). No authentication is needed. What is missing: a tool that drives these commands, and a decision on whether to add own commands to the application (job table at 0x12C6C, free space above) for flash read/write without entering the loader.
