> **Owner confirmation:** the reverse camera is triggered by shorting a pin on the module connector to ground; no I-Bus message is involved. This matches the active-low PCF8574A 0x70 bit 7 below. Goal P2 is to add an I-Bus toggle (ORed with the pin), so users can skip wiring the trigger.

# Backup-camera input and audio-source lock (goals 11 and 2)

Source: `full.asm`, `dump-1.bin` (read only), the other files in `analysis/handlers/`. Addresses are logical flash addresses (equal to the dump file offsets for everything cited here). RAM is written as the operand in the listing (`0x844C` = physical 0xC44C, `0xFDxx.n` = bit n of that word). **Fact** = read from the listing or the dump. **(guess)** = interpretation. Nothing in the dump or in any existing file was changed; the patches below are a design. The encodings of every hook and cave were round-tripped through the local disassembler (decoded back to the intended instruction), and every "original bytes" value was compared with the dump.

Terms used: `S` = RAM 0x844C (audio/source state 0, 1, 2), `A` = `0xFD00.3`, `V` = `0xFD04.8`, `M` = (`0xFD00.11` or `0xFD02.7`), `B1`/`B0` = `0xBD47` bits 1 and 0 (installation variant, EEPROM id 3, see `ibus_commands.md`).

---

# Part A: backup camera / reverse switch

## A.0 Result in five lines

1. **Fact:** the C165 has no reverse-gear or camera pin. The only inputs that can trigger an "external video" mode are **bit 7 (0x80) of the PCF8574A at I2C address 0x70**, read back into RAM `0x847E`, active low.
2. **Fact:** that bit is evaluated by `0x035406` and sets the flag **`0xFD04.3`** (the one and only `BSET` of it is at 0x035436). `0xFD04.3` makes the TDA8376 select an external (S-VHS style) input, forces the decoder to a fixed standard, mutes output 1 of the TEA6420 (unless the user AV flag `0xFD04.8` is set, which takes precedence in `0x01EB9E`) and tells the monitor with a `4F 11 xx` frame. Gate: coding byte `0x845E != 0` (EEPROM id 0x052, default 3), module powered (`0x8447 != 0`), `0xFD06.5` clear.
3. **Fact:** no I-Bus message and no diagnostic job sets `0xFD04.3`. The I-Bus only carries gear/handbrake (CMD 0x13) and speed (CMD 0x18) for the TV driving lock, never a camera request.
4. **Design:** two hooks and two small caves (0x035410 and 0x023C20, caves in the blank area at 0x009E00 and 0x009E80) let an I-Bus CMD 0x4E with data0 low bits = 7 / 6 switch a virtual reverse flag on / off, ORed with the real pin. A pure test patch is a single NOP at 0x035414.
5. **Without any patch** the diagnostic job 0x1C sub 0x04 (value 3) plus sub 0x03 shows the S-VHS "AV" input, which is the same picture path as the camera mode with the default coding 3 (TDA register 0 = 0xF3 in both cases). It does not set `0xFD04.3`. It is persistent when the module saves its settings afterwards (A.5).

## A.1 Every place that reads a pin, an expander bit or a flag related to reverse / camera / external video

### A.1.1 C165 port pins (fact, complete)

The listing touches only P2, P3 and P6 (`sfr_usage.txt`; no ADC, no P0/P1/P4/P5 access by name). Every read:

| Pin | Where read | Role |
|---|---|---|
| P6.5, P6.7 | bus A routines 0x01DCB8, 0x01DE10, 0x01DF74 | I2C SDA in / SCL in |
| P3.8, P3.15 | 0x01E2F2, 0x01E3D0 | OSD bus B data in / ready |
| P3.11 | 0x02B988 | I-Bus RXD idle test |
| P2.9, P2.11 | 0x02B0BE-0x02B4B2, 0x025EA4 (job 0x1B sub 0x05) | bus C data / clock in |
| P2.13 | 0x023B1A (main loop), 0x025EA4 | bus C ready line; the main loop calls 0x01FBFA when it is low (nav mode) |

None of them is a reverse or camera input. The CC14 interrupt handler `0x02FE82` only sets `0xFD04.10` ("expander changed, re-read"; the line is probably the PCF8574A `INT` output, guess).

### A.1.2 PCF8574A expanders (fact)

Shadows: 0x70 = `0x845C | 0x847E` (`0x845C` = 0xC0, so bits 6 and 7 are always written as 1 = input), 0x72 = `0x847B`, 0x74 = `0x8478`, 0x76 = `0x8477`.

Read-back routines: `0x0200E4` (0x70 into 0x847E), `0x020126` (0x72 into 0x847B), `0x020168`, `0x0201AA`. Callers of `0x0200E4`: the main loop at **0x023B36**, diagnostic job 0x1B sub 0x40 (0x0262F2), and three output-test helpers (0x0267A8, 0x0267EC, 0x02685A). Callers of `0x020126`: 0x02227E, 0x0262F6 (job 0x1B sub 0x40). The value read from 0x72 is never tested bit by bit anywhere (every other 0x847B access is a write).

The tests on the read-back byte `0x847E` (all of them, by `ANDB ... 0x847E` with an immediate mask):

| Mask | Function | What it does | Fact / guess |
|---|---|---|---|
| 0x40 | `0x035304` (called from the main loop, 0x023B3C) | Debounced key: short press gives UI event 1 (or 4), a hold gives 3 then 2 (or 6 then 5) through `0x022BC2`; blocked while `0x8460 != 0` | behaviour fact; "a push button, probably the TV/AV key" is a guess. **Not** the camera line |
| **0x80** | **`0x035406`** (called from the main loop, 0x023B40) | **Active-low external-video trigger**, see A.2 | behaviour fact; "reverse camera" is the guess |

Writes to 0x847E (outputs, not inputs): bit 0 power hold, bit 4 routing enable, bit 5 "vehicle moving" (CMD 0x18, `0x0241F6`), start-up pattern at 0x023792-0x0237C8.

The main loop (0x023B02-0x023B44) polls like this: `ibus_dispatch` if a frame is waiting, then if `0xFD04.10` is set: `0x0200E4`, clear `0xFD04.10`, `0x035304`, `0x035406`. So a pin change is seen only after the CC14 interrupt (or any other code that sets `0xFD04.10`, for example CMD 0x11 or the expander read-back itself when the value changed).

## A.2 How the module decides to show the camera input (fact)

`0x035406` (flash 0x35406-0x35442):

```
035406  MOVB RL4,0x845E ; JMPR Z -> return            ; coding 0 = feature off
03540C  MOVB RL4,#0x80 ; ANDB RL4,0x847E              ; test PCF8574A 0x70 bit 7
035414  JMPR NZ -> 035420                              ; pin HIGH: leave / stay out of the mode
035416  MOVB RL4,0x8447 ; JMPR Z -> 035420             ; module off: leave
03541C  JNB 0xFD06.5 -> 035432                          ; pin LOW, powered, no nav overlay: ENTER
035420  JNB 0xFD04.3 -> return                          ; leave: if set, BCLR 0xFD04.3 and call 0x035444(0)
035432  JB  0xFD04.3 -> return                          ; enter: BSET 0xFD04.3 (0x035436) and call 0x035444(1)
```

So: **pin low AND `0x845E != 0` AND `0x8447 != 0` (ignition state 1 or 2) AND `0xFD06.5` clear (no CMD 0x47 overlay) => `0xFD04.3` = 1.** If `0xFD06.5` is set while the flag is on, the flag is dropped (falls into 0x035420).

`0x845E` is EEPROM id **0x052** (settings table record at flash 0x1312E+..., default 3, min 0, max 3, RAM pointer 0x845E). It is the "which TDA input does the external video use" coding.

### A.2.1 Entering: `0x035444(R8 = 1)` (fact)

1. If `0xBD47 & 8` and `(0xFD49 & 0xF) == 2` and (`0xBD47.1` set, or the screen id `0x851F = 7`): sends the 5-byte frame at flash 0x13F12 (`3B 04 F0 4F 12` + xor) to the BMBT.
2. If `0xFD49 == 1`: calls 0x020C8E (and 0x0226FA when `0xBD48` is 7 or 8; 0x0218C4 when `0xFD04.5` is set); otherwise clears `0xFD06.12` and `0xFD06.11`.
3. `0x01E726(0)` if `0xFD02.14` else `0x01E726(3)` (TDA register 1, decoder mode), then builds the BMBT frame from RAM template 0x86A7 = `ED 05 F0 4F 11 00`, data1 = 2 if `0xFD02.14` else 1, `| 0x10` if `0xFD08.4`, and sends it with `0x01DB58`. So the monitor is told `ED 05 F0 4F 11 01|02[|10]`.
4. `0x01E78A(5)` (rebuilds TDA register 0 with the `0xFD04.3` branch, A.3), `0x020246` (routing, A.3), `0xFD02.7` set (output 1 muted) and `0x01EB6E` (audio refresh), `0x021214` (OSD "no signal" callback set-up).

### A.2.2 Leaving: `0x035444(R8 = 0)` (fact)

`0xFD02.7` cleared, `0xFD00.11` set (output 1 stays muted until the sync-lock poll 0x01EA4C clears it), then either `0x023C5E(1,0)` with `0xBD49 = 0xFF` (if `0xBD49 == 1`) or `0x01E726(0x8481)`, `0x01E78A(0x8458)`, `0x023EE0(0x8439)`, `0x020246`, then the usual `ED 05 F0 4F 12 xx` refresh to the BMBT.

## A.3 What `0xFD04.3` changes (all readers, fact)

| Reader | Effect |
|---|---|
| `0x01E78A` (0x01E826-0x01E898) | TDA8376 register 0 (RAM 0x8445): upper nibble cleared, then by `0x845E`: 1 -> `|0x30` (INC IND = 11, PIP input S-VHS), 2 -> `|0xC0` (INA INB = 11, main input S-VHS), 3 -> `|0xF0` (both). Register 1 (RAM 0x847C) forced to **0x92** (50 Hz, PAL 4.4) if `0xFD02.14`, else **0x51** (60 Hz NTSC) for 2 and 3. With the base 0x03 and coding 3 the byte is **0xF3**, identical to the `0xFD04.8` AV mode of `01E78A(1)` |
| `0x020246` | routing: jumps to state A (`0xFD02.14` set: 0x72 = bits 4 and 1 set; block 0x02024E) or B (clear: bits 4, 1, 0; block 0x02028A), 0x70 bit 4 cleared. Same routing as the TV states for `0xBD48` = 4 and 6 (`peripherals.md` 2.5) |
| `0x023EE0` (0x023EFA) | jumps to 0x02402E instead of the normal path (not read further) |
| `0x035C28` (0x035C48) | the "TV only when stationary" lock screen is **skipped** when the flag is set and `0x845E` is 2 or 3 (with coding 1 the lock still applies) |
| `0x0212A0` (timer callback, 0 direct callers) | returns early (guess: this is the "no signal" text) |
| `0x021946`, `0x0219C0` (CMD 0x49 / 0x48) | BMBT knob and key frames ignored when `0x845E` is 2 or 3 |
| `0x02CD78` | no 4F frames to the BMBT while set (also when `0x8447 == 0`) |
| `0x0246F8` (CMD 0x02) | answers with `ED 05 F0 4F 11 01|02` instead of the cached 4F values |
| `0x01EAE2` | the OSD register 0x53 update derived from contrast and brightness is skipped |
| `0x023C5E` (0x023ED0) | at the end of every mode switch re-runs `0x035444(1)` if the module is on |
| TEA6420 | **not read** by `0x01EB9E`; only through `0xFD02.7` (set on entry, so output 1 = mute code 5 unless `0xFD04.8` is set, which wins) |

The 0x12F2D video-state table (`helpers.md` section 3) and the 0x12D1C OSD register table have 11 states (0..10) indexed through `0x029396` / `0x029554` from `0xBD48`. **There is no camera state**: `0x035444` never calls `0x029396`, so the OSD chip keeps the profile of the last TV/menu state (fact). Fast blanking (TDA register 0x11 bits 7-6) stays as it was.

## A.4 I-Bus messages and diagnostic jobs that touch the same area (fact unless marked)

`ibus_dispatch` (0x01D9CC) looks the command up by CMD only (table 0x10084). The DST byte is only used to decide whether the frame is also relayed to bus C (`0x01FBA2`) or to the second-level dispatcher (`0x02CECA`); a handler runs whatever the DST is. The SRC must pass the receive filter (list in DISASSEMBLY.md section 9: ED FF BF E7 7F BB 3B 80 C8 68 F0 1C).

| CMD | Handler | Relation to camera / video source |
|---|---|---|
| 0x13 | 0x024266 | `data1 bit0` clear: `0xFD04.0` = 1. Set: `0xFD04.0` = 1 if `data0 bit0` or `(data1 & 0xF0) == 0xB0`, else 0. Then `0x0241DA` (driving lock). The firmware treats 0xB as "parked". **Reverse is not decoded**: every other nibble clears `0xFD04.0` (guess from outside tables: the nibble holds the gear selector; not verified here) |
| 0x18 | 0x0241F6 | speed zero / non-zero -> `0xFD04.13` and `0x847E.5` |
| 0x4F | 0x023B4A | data0 low nibble 1, 2, 4, 8, 9 -> `0x023C5E` (video mode) or `0x02BB1A` (nibble 1 -> code 0x28 -> TV screen and `S = 1`, nibble 4 -> code 0x29) |
| 0x4E | 0x023C10 | data0 & 7 = 0 / 1 / 4 -> `S` = 0 / 1 / 2, then `0x01EB6E` (audio only). Values 2, 3, 5, 6, 7 do nothing (only the audio refresh) |
| 0x47 | 0x0355C8 | data0 bit 1 sets/clears the overlay flag `0xFD06.5`, which **switches the camera mode off** (A.2) |
| 0x15 | 0x021BFA | display-option change, may reset the module |
| 0xBB / CMD 0x4D | 0x02D8A2 (second-level table 0x13770, record `BB 4D`) | data0 bit 1 -> screen 0x29 handling, bit 2 -> `0xFD00.3` and the bytes 0x8523/0x8522 (audio state 2). Runs only when `0xFD08.10` is set |
| diag 0x3F ... job 0x1C | 0x0255D2 | sub 0x03: `0xBD48 = req[7]`, `0x023C5E(req[5], req[6])`. Sub 0x04: req[5] = 1..4 sets `S`, `V`, `0xFD02.7`, `0xFD00.11`. Sub 0x00: raw I2C write to any bus A device (including 0x70 and 0x98). Sub 0x40: loads the four expander shadows. Sub 0x60: raw TEA6420 bytes. Sub 0x05 / job 0x1B sub 0x05: reads P2.9/.11/.13. None of them sets `0xFD04.3` |

`0xFD04.3` is written in exactly one place (BSET at 0x035436, BCLR at 0x035424). So the only way to the camera mode is the PCF8574A pin, or a patch.

## A.5 Message-only override that works without patching (AV input, not the real camera mode)

Request layout (DISASSEMBLY.md section 10): `3F LEN ED 1C sub d5 d6 d7 xor`. Sequence, no authentication:

1. `3F 05 ED 1C 04 03 xor` : `S = 1`, `0xBD44 = 2`, `V` (AV, S-VHS) set, then audio refresh (TEA6420 both outputs = code 2, A.8).
2. `3F 07 ED 1C 03 01 00 04 xor` : `0x023C5E(1, 0)` with `0xBD48 = 4` (`0xBD48` 5 if the standard needs it); mode nibble 1 reaches `0x01E78A(1)`, which with `V` set loads TDA register 0 = **0xF3**.

Restore: `... 1C 04 02` (clears `V`, `0xFD02.7`, `0xFD00.11`) then `... 1C 03 01 00 04`.

Side effect to know: `V` lives in `0x8474` bit 1 through `0x02ABAE` (save settings, 12 call sites, including ignition off in CMD 0x11). A power cycle after this sequence can leave the module in AV mode (fact from the code paths; not tested). Also the picture is not tied to any pin: it stays until the opposite sequence is sent. This is a fallback for the bench, not a reverse-gear function.

## A.6 What an I-Bus message would have to contain to override the camera decision

The decision is the pin test at 0x035410. Nothing on the bus reaches it today, so any override is a patch that adds a second condition. The design keeps the pin working and ORs a **virtual reverse flag** (one RAM byte) into the same test, so that the existing entry/exit path (`0x035444`) runs unchanged.

Trigger message (proposal, the firmware has no reverse message): **CMD 0x4E** from any SRC, with a DST that passes the receive filter (the filter tests DST only: 0xED, 0xBF, 0xFF and others, see `ibus_commands.md`), `data0 & 7 = 7` = reverse on, `& 7 = 6` = reverse off, e.g. `68 04 ED 4E 07 xx` (xor) on, `68 04 ED 4E 06 xx` off. 0x4E is the right place because its handler already ends with the source refresh `0x01EB6E`, its values 2, 3, 5, 6, 7 are unused today, and it is already accepted from the radio. The alternative is to decode the gear nibble in CMD 0x13 (A.7.4).

Conditions that must still hold after the patch (they are in `0x035406`): `0x845E != 0` (EEPROM id 0x052; set it with diagnostic job 0x07 mode 3 or sub 0x00 of job 0x1C if it is 0), `0x8447 != 0`, `0xFD06.5` clear. The new byte must not be affected by `SRST` surprises: the proposal stores the magic value 0xA5 for "on" so that random RAM at power-up is not read as active.

## A.7 Patch points (design only; do not apply to `dump-1.bin`)

All patches need the application to be rewritten: bytes that set bits (0->1) need a sector erase (loader `1C F2` erases every application sector, then write all, then `1C F4`). Writing into the blank area 0x009E00-0x009FFF needs no erase. Boot sector 0x0000-0x3FFF is untouched. After any patch recompute the loader checksum `1C F0` (the header at 0x36000 is not changed; `1C F1` stays 0xAB66).

### A.7.1 Force the camera mode on (test patch, 2 bytes)

| Address | Original | Replacement | Effect |
|---|---|---|---|
| 0x035414 | `3D 05` (`JMPR cc_NZ, 0x035420`) | `CC 00` (`NOP`) | pin level ignored; mode on whenever `0x845E != 0`, `0x8447 != 0`, `0xFD06.5` clear. Mode off only when those fail |

### A.7.2 Hook 1: OR a virtual flag into the pin test

| Address | Original | Replacement |
|---|---|---|
| 0x035410 | `63 F8 7E 84` (`ANDB RL4, 0x847E`; RL4 = 0x80 loaded before) | `FA 00 80 9E` (`JMPS 0x00:0x9E80`) |

Cave at **0x009E80** (decoded and checked; the `JMPR` offset is written so that it lands on the `JMPS`):

```
009E80  63 F8 7E 84    ANDB RL4, 0x847E          ; original instruction, sets Z when the pin is low
009E84  2D 04          JMPR cc_Z, 0x009E8E        ; pin low: go back with Z set
009E86  F3 F8 67 84    MOVB RL4, 0x8467          ; virtual flag (RAM byte, see below)
009E8A  47 F8 A5 00    CMPB RL4, #0xA5           ; Z set when the flag says "reverse"
009E8E  FA 03 14 54    JMPS 0x03:0x5414          ; back to the JMPR cc_NZ test
```

RL4 is dead at 0x035414 (the next use is a fresh `MOVB RL4, 0x8447`), so clobbering it is safe. RAM byte `0x8467` (physical 0xC467) is never referenced in the listing; verify that no init record at 0x36006 / 0x37000 covers it before use (I did not parse every record). The value 0xA5 = "reverse on", anything else = off.

### A.7.3 Hook 2: CMD 0x4E, values 7 and 6

| Address | Original | Replacement |
|---|---|---|
| 0x023C20 | `09 84 3D 1A` (`ADDB RL4,#4` ; `JMPR cc_NZ, 0x023C58`) | `FA 00 00 9E` (`JMPS 0x00:0x9E00`) |

Cave at **0x009E00** (RL4 = data0 & 7 minus 4 on entry, as in the original):

```
009E00  09 84          ADDB RL4, #4              ; original: restore the value, sets Z when it is 0
009E02  2D 12          JMPR cc_Z, 0x009E28        ; value 0 -> original value-0 code
009E04  47 F8 07 00    CMPB RL4, #7
009E08  3D 07          JMPR cc_NZ, 0x009E18
009E0A  E7 F8 A5 00    MOVB RL4, #0xA5           ; value 7: reverse on
009E0E  F7 F8 67 84    MOVB 0x8467, RL4
009E12  AF 02          BSET 0xFD04.10            ; make the main loop re-read the expander and run 0x035406
009E14  FA 02 58 3C    JMPS 0x02:0x3C58          ; original tail: CALLS 0x01EB6E, RETS
009E18  47 F8 06 00    CMPB RL4, #6
009E1C  3D 03          JMPR cc_NZ, 0x009E24
009E1E  F7 8E 67 84    MOVB 0x8467, ZEROS        ; value 6: reverse off
009E22  AF 02          BSET 0xFD04.10
009E24  FA 02 58 3C    JMPS 0x02:0x3C58          ; other values: original behaviour
009E28  FA 02 24 3C    JMPS 0x02:0x3C24          ; value 0: original code at 0x023C24
```

The cave replaces the `JMPR cc_NZ` (original "other value" exit), so the existing handling of the values 0 (0x023C24), 1 (0x023C2C) and 4 (0x023C50) is untouched.

### A.7.4 Alternative trigger: the gear nibble of CMD 0x13

Replace the first instruction of `0x024266` (`9A 01 1A C0`, `JNB 0xFD02.12`) by `FA 00 xx 9E` (a third cave, not written out) that reads `rx_peek(5) & 0xF0`, compares it with the reverse code, stores 0xA5 / 0 into `0x8467`, does `BSET 0xFD04.10`, then runs the displaced `JNB` and `JMPS 0x02:0x426A`. I do **not** know the reverse code of the nibble in this bus (the firmware only ever compares 0xB). From the usual public I-Bus tables I would expect reverse to be a distinct high nibble of data1, but that must be taken from a bench capture of the real IKE message before using it (guess). Because 0x13 is the IKE sensor frame (SRC 0x80), this variant needs no new message on the bus at all, which is its advantage.

### A.7.5 What I did not find

- No port pin, ADC input or PCF8574A bit other than 0x70 bit 7 changes the video input, and no flag named or used as "reverse".
- Which board connector is wired to PCF8574A 0x70 bit 7 (and so what the car's reverse line or the camera trigger really is) cannot be seen in the code. Measure it before relying on the guess.
- What the 4F frame `... 4F 11 01|02` does at the monitor (BMBT) is not known (guess: "external video on").

---

# Part B: audio-source lock (goal 2)

## B.0 Result in five lines

1. **Fact:** only `0x01EC6C` writes the TEA6420; it sends two bytes, output 2 (`0x8468 | 0x843B | 0x20`) then output 1 (`0x8468 | 0x843F`). `0x843B`, `0x843F`, `0x8468` are written by `0x01EB4A` (init), `0x01EB9E` (the only decision function), diagnostic job 0x1C sub 0x60 and the output test (job 0x30, 0x0264F0 / 0x0265C6).
2. **Fact:** output 1 follows the module's own picture (tuner or AV, muted when there is no sync lock or while tuning). Output 2 follows output 1 **only in state `S = 1` with `A` clear**; in every other state it is a fixed non-TV code (input 2 or input 4). So "the module switches to TV" is, in the audio matrix, `S` becoming 1.
3. **Fact:** `S = 1` is set at six code places: CMD 0x4E (value 1), the bus C relay of the same frame (`0x01FCE6`), `screen_switch(0x28)` (`0x02BB66`) and three diagnostic sub-jobs. All six are one byte `18` that can be changed to `08` (clear-only, no sector erase needed).
4. **Fact:** in simple mode (`B1 = 0`) `0x01ED04` also tells the radio about the state with `3B 05 68 4E d0 d1`; that is the I-Bus "source request" side of goal 2 (what the radio does with it is a guess).
5. **Open:** which physical source each TEA6420 input (1-5) is wired to is still unknown (needs the netlist or a bench measurement); the patches below are written so that they do not depend on it.

## B.1 Who writes what (fact)

| Writer | Address | What |
|---|---|---|
| `0x01EC6C` | 0x01EC6C-0x01ED02 (7 callers: 0x01EB64, 0x01EB8A, 0x01EC3E, 0x01EC4C, 0x025C08, 0x026598, 0x02660C) | Two I2C transactions to 0x98 with 5 tries each: out2 byte, out1 byte |
| `0x01EB4A` | 0x01EB4A (1 caller, 0x023780 in the start-up function 0x02374A) | `S = 0`, `A` clear, `0x843F = 5`, `0x843B = 3`, `0x8468 = 0x18`, then `0x01EC6C`: bytes **0x3B** (out2 = input 4) and **0x1D** (out1 = mute) |
| `0x01EB6E` (wrapper, 25 callers) | 0x01EB6E | returns at once while `0x8417 = 1` (settle timer); else `0x01EB9E`; then, if `B1 = 0`, `0x01ED04` (frame to the radio); and if `0x01EB9E` reported a change, `0x01EC6C` once more |
| `0x01EB9E` (decision) | 0x01EB9E-0x01EC6A | computes new `0x843B` (R13), `0x843F` (R14), `0x8468` (R15); if unchanged only rewrites the gain; if changed it first writes out2 = mute (code 5) with the old out1, then stores and returns 1 (the wrapper then writes the final pair) |
| diag job 0x1C sub 0x60 | 0x025BFA / 0x025C04 | `0x843B = req[5]`, `0x843F = req[6]` verbatim, `0x01EC6C` |
| diag job 0x30 | 0x02658E / 0x026594 and restore 0x026602 / 0x026608 | both = 4 (input 5) during the output test, then restored |

Callers of the refresh `0x01EB6E` (each of them can change the audio route): 0x01EA4C (twice, lock poll), 0x01EDEE (settle timer), 0x01F2EC (retune), 0x01F660 (lock callback), 0x01FBFA (bus C), 0x02374A (start-up), 0x023C10 (CMD 0x4E), 0x023C5E (mode switch), 0x0242A0 (CMD 0x11), 0x0255D2 (job 0x1C), 0x02BA86, 0x02BB1A, 0x02BBD4, 0x02CBF2, 0x02D8A2, 0x02E05E, 0x034C80, 0x035444 (camera), 0x0355C8 (CMD 0x47), 0x037F7E, 0x038CFA (three sites), 0x03A33C.

## B.2 The decision function 0x01EB9E, and the bytes written in each state (fact)

```
out1 code c1 (0x843F) = 2 if V  else  5 if M  else  0           (independent of S and A)
out2 code c2 (0x843B) = c1                       if S == 1 and A == 0      ("TV state")
                      = 1                        else, if B1 == 0 or B0 == 1
                      = 3                        else (B1 == 1 and B0 == 0, the bus C / navigation variant)
gain  (0x8468)        = 0 (6 dB)  if S == 1 and A == 0 and 0x8418 != 0xC4 and (0x8481 >> 4) not in {0, 3}
                      = 0x18 (0 dB) otherwise
```

(`M` = `0xFD00.11` "no sync lock for long enough" or `0xFD02.7` "tuning / camera mute"; `V` = `0xFD04.8` = user AV mode; `S`, `A` as defined above.)

Bytes sent (out2 byte = gain | c2 | 0x20, out1 byte = gain | c1; TEA6420 byte format in `datasheet_decode.md` 2.1, input code n = input n+1, 5 = mute):

| State | Condition | out2 code -> byte | out1 code -> byte |
|---|---|---|---|
| Power-up (0x01EB4A) | before the first refresh | 3 (input 4) -> 0x3B | 5 (mute) -> 0x1D |
| Not TV (`S` = 0, or 2, or 1 with `A` set), simple or nav-with-B0 | `B1 = 0` or `B0 = 1` | 1 (input 2) -> 0x39 | tuner OK 0 (input 1) -> 0x18; AV 2 (input 3) -> 0x1A; no lock / tuning 5 -> 0x1D |
| Not TV, nav variant | `B1 = 1`, `B0 = 0` | 3 (input 4) -> 0x3B | same as above |
| TV state, tuner picture | `S = 1`, `A = 0`, not `V`, not `M` | 0 (input 1) -> 0x38 (0x20 with 6 dB) | 0 -> 0x18 (0x00 with 6 dB) |
| TV state, AV picture | `S = 1`, `A = 0`, `V` | 2 (input 3) -> 0x3A (0x22) | 2 -> 0x1A (0x02) |
| TV state, no lock / tuning / camera | `S = 1`, `A = 0`, `M`, not `V` | 5 (mute) -> 0x3D (0x25) | 5 -> 0x1D (0x05) |
| Every change of codes | transition | out2 = 5 -> 0x3D (with the old gain and old out1), then the final pair | |
| diag job 0x30 | output test | 4 -> 0x3C | 4 -> 0x1C |

Reading (guess): out1 is the module's own sound (tuner input 1, AV input 3), out2 is the line towards the car, which carries the module's sound only in `S = 1` and a fixed pass-through (input 2 or 4: for example the navigation voice or a silent loop) otherwise. The gain rule (6 dB for most non-PAL/SECAM classes in the TV state only) is consistent with out2 being the TV sound path.

## B.3 Every condition that leads to the TV input being selected

### B.3.1 `S = 1` (out2 follows the module's sound)

| # | Where (flash) | Condition |
|---|---|---|
| 1 | CMD 0x4E `0x023C10`, `MOVB RL4,#1` at **0x023C46** (store at 0x023C48) | any accepted SRC, any DST, `data0 & 7 = 1`. If `A` was set or `0x8416.7` is set and `S != 1`, the settle timer `0x01EE04` first delays the refresh by `(0x8416 & 0x7F) * 2` ticks. Also clears `A` |
| 2 | Bus C relay `0x01FBFA`, **0x01FCE6** | nav mode (`B1 = 1`, `B0 = 0`, bus C polled when P2.13 is low): a frame read from the slave at 0x92/0x93 with DST 0xBB or 0x68, CMD 0x4E, `data0 & 7 = 1` (same logic as case 1) |
| 3 | `0x02BB1A(0x28)`, **0x02BB66** | called with 0x28 from: CMD 0x4F with `B1 = 0` and `data0 & 0xF = 1` (one of the three sites 0x023BC6/0x023BD0/0x023BD8), diag job 0x1C sub 0x07, and the menu / screen code at 0x02D8A2-0x02E11C, 0x034B9E, 0x037D6E, 0x037F7E-0x03802E, 0x03A118, 0x03CE64, 0x03D952, 0x03EF12 (full caller list in `helpers.md` 1.7). Also sends `3B 05 BB 4F 11 00` |
| 4 | diag job 0x1C sub 0x04 (`0x0255D2`), **0x02580A**, **0x02581E**, **0x02582E** | req[5] = 2, 3, 4 |
| reset | `0x02374A` (0x02393A) | nav mode (`B1 = 1`): `S = 2` at start-up; otherwise `S = 0` from `0x01EB4A` |

`S` is set to 0 by ignition off (CMD 0x11, 0x0242A0), CMD 0x4E value 0, bus C value 0, CMD 0x47, and the screen exits 0x02BA86, 0x02D1CC, 0x037F7E, 0x038CFA, 0x02D8A2 (when `S` was not 1). `S = 2` (and `A` set) comes from CMD 0x4E value 4, bus C value 4, diag sub 0x04 value 1, and 0x02D8A2 (data0 bit 2).

### B.3.2 Out1 carries the module's sound regardless of `S`

c1 = 0 (tuner) whenever `V` and `M` are both clear, i.e. when a picture is locked and not tuning; c1 = 2 when `V` is set (AV). `V` is set by `0x021E4E` (key event through `0x022BC2`, and diag sub 0x10 req[5] = 0), `0x021D7A`, `0x02200E`, restored from EEPROM id 1 bit 1 at power-up (`0x02A9E8` / `0x02A44C`), and diag sub 0x04 value 3. It is cleared by `0x021F86` (leave AV, also sets `0xFD00.11`), `0x020618`, diag sub 0x04 values 2 and 4, `0x02200E`.

`M` sources: `0xFD02.7` is set by every retune (`0x01F2EC`), by the camera mode (`0x0355B4`) and by diag sub 0x04 value 4; cleared by the lock callback `0x01F660`, `0x035444(0)`, diag sub 0x04 value 2. `0xFD00.11` is set when `0x01EA4C` sees no TDA sync lock for `0x845B` polls (and by `0x021F86`, `0x035444(0)`), cleared when lock is seen for `0x847F` polls.

### B.3.3 What the module sends to the radio (I-Bus side of the source change)

`0x01ED04` is called only when `B1 = 0` (from `0x01EB6E`, `0x0242A0` at 0x02469E, `0x02D8A2` at 0x02DA54, `0x0265C6` at 0x02665C). It builds `3B 05 68 4E d0 d1 xor` (template RAM 0x840F = `3B 05 68 4E 00 00 xx`, init record at flash 0x37000) and sends it only when `(d0, d1)` differ from the last pair kept in `0x8516 / 0x8515` (initial 0xFF):

| `S` | `A` | d0 | d1 |
|---|---|---|---|
| 1 | clear | **1** | 0 |
| 1 | set | `0x8523 | 4` | `0x8522` |
| 2 | any | `0x8523 | 4` | `0x8522` |
| 0 | set | `0x8523 | 4` | `0x8522` |
| 0 | clear | 0 (kept unchanged if the current screen `0x8514 = 0x28` or `0x866A = 2`) | 0 |

(guess) 0x4E is the usual audio/video source arbitration pair: the radio's 0x4E tells the module to become the source (the same CMD that `0x023C10` consumes), and the module's `3B -> 68 4E 01 00` tells the radio that the TV sound is now active. Whether the radio switches its own input on receiving it cannot be seen in this firmware; capture a real exchange before assuming it.

## B.4 Patch points that keep the current source (design only)

Patch set 1 is the recommended one. Each item can be used alone.

### B.4.1 Set 1: never enter `S = 1` (six single-byte changes, clear-only)

`MOVB RL4,#1` is `E1 18`; the immediate is the high nibble of the second byte. Changing `18` to `08` makes each site store 0 instead of 1. These bytes only lose bits, so they can be programmed over the existing flash without an erase (the loader's write command `07 02` programs words and verifies; check on a spare chip first).

| Address | Function | Original | Replacement |
|---|---|---|---|
| 0x023C47 | CMD 0x4E, value 1 (`S := 1`) | `18` | `08` |
| 0x01FCE7 | bus C 0x4E, value 1 | `18` | `08` |
| 0x02BB67 | `screen_switch(0x28)` | `18` | `08` |
| 0x025809 | diag 1C sub 0x04, req[5] = 2 | `18` | `08` |
| 0x02581D | diag 1C sub 0x04, req[5] = 3 | `18` | `08` |
| 0x02582D | diag 1C sub 0x04, req[5] = 4 | `18` | `08` |

Result: `S` stays 0, `A` clear: out2 = input 2 (or 4 in the nav variant, code 3), 0 dB, whatever the radio or the menus ask. The module's own picture, tuner and AV selection are unchanged; only the audio route to out2 is locked. The frame to the radio (B.3.3) then says `d0 = 0, d1 = 0` for the "no TV" state, so the radio is not told that TV sound is active (keep or drop with B.4.4). With the CMD 0x4E handler no longer reaching state 1, the settle timer branch is also harmless.

### B.4.2 Set 2: lock `S` inside the decision function instead (one instruction, covers every caller including future ones)

| Address | Original | Replacement |
|---|---|---|
| 0x01EBA8 | `F3 F8 4C 84` (`MOVB RL4, 0x844C`) | `E1 08 CC 00` (`MOVB RL4,#0` ; `NOP`) |

`0x01EB9E` then always takes the `S = 0` branch for out2 and the gain. `0x844C` keeps its real value for `0x01ED04` and the menu code, so the frame to the radio still reports `d0 = 1`. Needs a sector erase (not clear-only).

### B.4.3 Set 3: also silence the module's own sound (out1) (optional)

Use only when the sound of the module's tuner or AV input must never reach any output (for example while the radio is the source). It does not depend on the wiring being known.

| Address | Original | Replacement | Effect |
|---|---|---|---|
| 0x01EC0E | `E0 2E` (`MOV R14,#2`, AV) | `E0 5E` (`MOV R14,#5`) | out1 = mute for AV |
| 0x01EC1E | `E0 0E` (`MOV R14,#0`, tuner) | `E0 5E` | out1 = mute for the tuner |

(0x01EC1A already stores 5.) Together with set 1 or 2, the TEA6420 only ever outputs the fixed pass-through code on out2 and mute on out1. The camera mode (A) mutes out1 anyway.

### B.4.4 Set 4: do not announce "TV sound active" to the radio (simple mode)

| Address | Original | Replacement | Effect |
|---|---|---|---|
| 0x01ED58 | `E1 12` (`MOVB RL1,#1`, d0 in the `S = 1` case) | `E1 02` (`MOVB RL1,#0`) | d0 = 0 (clear-only, in place) |
| or 0x01ED04 | `06 F0 F8 FF` (`ADD R0,#0xFFF8`) | `DB 00 CC 00` (`RETS` ; `NOP`) | `0x01ED04` returns at once: no 3B -> 68 4E frame is ever sent (all 5 callers; sector erase) |

### B.4.5 Not recommended

- Patching `0x01EC6C` (for example `RETS` at its entry): leaves the TEA6420 at its power-on state (out2 = the code written at 0x01EB4A is also never sent), so the chip is not initialised. If the write must be removed, do it only after `0x01EB4A` has run (hook inside `0x01EB8A` and `0x01EC3E`/`0x01EC4C`), and keep the init write.
- Blocking `CMD 0x4E` in the command table (flash 0x10084 + 6 * 7 = 0x100AE): also stops `0x844C`/`0xFD00.3` for the radio's state 2 (value 4), which the `S = 2` pass-through code relies on.

### B.4.6 Flashing notes and checks

- Set 1 and the `E1 12` -> `E1 02` item are clear-only and need no erase; sets 2-3 and the `RETS` variant need the application erased and rewritten (loader `1C F2`, write, `1C F4`), keep the original dump (`dump-1.bin` = `dump-2.bin`) as the restore image. `1C F0` changes after any patch (original 0x3F57), `1C F1` (boot sector) must stay 0xAB66. Do not touch 0x0000-0x3FFF.
- Test order: (1) run the patched image on the bench module through the RAM loader with the TEA6420 outputs scoped; (2) use diagnostic job 0x1C sub 0x04 values 2 and 3 and a CMD 0x4E value 1 frame; (3) check that the bytes on the bus A trace after a refresh are 0x39/0x3B (out2) and 0x18/0x1A/0x1D (out1), never 0x38/0x3A in out2.
- Unverified, so test before trusting: the exact meaning of out2 versus out1 in the car (B.2 "Reading"), and whether the radio reacts to `3B 05 68 4E 01 00`.

---

# Open items

1. Netlist or measurement: what is on TEA6420 inputs 1-5, what out1 and out2 feed, and which connector pin goes to PCF8574A 0x70 bit 7 (and bit 6).
2. Bench capture of the real IKE 0x13 message with the gear in R, and of the radio's 0x4E / the module's `3B 05 68 4E` exchange.
3. Parse every init record at 0x36006 and 0x37000 to confirm that `0x8467` (and any other candidate byte) is really free.
4. The meaning of the second-level table 0x13770 (`BB 4D -> 0x02D8A2`) and of `0xFD08.10` (when it runs) is only partly traced.
5. `0xFD02.14` is used here as "external video is 50 Hz PAL (set) / 60 Hz NTSC (clear)"; its true meaning (EEPROM id 1 bit 3) is inferred from the TDA register values and the routing state, not proven.
