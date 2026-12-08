# Open items and why they stay open

Every byte of the 262,144-byte image is classified (`regions.txt`): code 140,544, data 62,208, text 22,272, blank 37,120. The "54 % decoded" figure counts instruction bytes only; the rest is data, text or blank, not unread code. The 7 undecoded runs of 32 bytes or more (`gaps.txt`) are all data: the OSD display lists, the tables and text in 0x10000-0x1D9CB, and the init tables at 0x36000/0x37000. They are documented in `osd_format.md`, `texts/`, `peripherals.md` and DISASSEMBLY.md section 4.

The items below cannot be settled from the dump or from the documents in `ref/`. Each one lists what is known, why the dump cannot answer it, and the exact input that would close it.

| # | Item | What is known (where) | Why the dump cannot answer it | What closes it |
|---|---|---|---|---|
| 1 | MEGATEXT bit positions inside the 5-byte display words, M3L register and command numbers | field names and widths, address formats, block layout, command 0x11 block copy (`megatext_registers.md`) | the Display Register Control Routines manual lists fields only and refers to other Siemens documents | the MEGATEXT (SDA 5273) user/hardware manual, or a logic capture of bus B combined with a screen photo per write |
| 2 | OSD colour RGB values (CLUT contents) | colour byte layout, values used, CLUT selector guess (`osd_colours.md`, `megatext_registers.md`) | the firmware never writes a CLUT; the chip's default CLUT lives in the chip's ROM | the MEGATEXT manual, or a screen capture of each colour value on the bench |
| 3 | Which board signal each TEA6420 input carries | the bytes written per state (`datasheet_decode.md`, `camera_and_audio_source.md` part B) | wiring is not in the firmware | board netlist, or a continuity check from the TEA6420 input pins to the connector |
| 4 | Which connector pin feeds PCF8574A 0x70 bit 7 (camera trigger) | the trigger logic (`camera_and_audio_source.md` part A) | wiring is not in the firmware | continuity check from PCF8574A pin P7 to the connector |
| 5 | Identity of the bus C slave (0x92/0x93) | protocol, polling conditions, frame format (`helpers.md` section 4) | the slave's firmware is not in this dump | read the part marking near P2.9-P2.13, or a logic capture with 0xBD47.1 = 1 |
| 6 | Reverse-gear value in the IKE 0x13 message | the firmware only tests gear nibble 0xB (`camera_and_audio_source.md`) | the firmware does not use the reverse value, so it does not encode it | an I-Bus capture in the car while selecting reverse |
| 7 | Loader checksum replies (`1C F0`/`F1`) on a real module | computed for this dump: F1 = 0xAB66 over 0x0000-0x3FFF, F0 = 0x3F57 over 0x4000-0x3FFFF (`DISASSEMBLY.md` section 5) | the computation is from the code and needs one bench run to confirm | one RAM-loader session on the bench module (read-only commands) |
| 8 | Accent mapping of incoming radio/phone text codes 0xA0-0xFF | the RAM table at 0x02C328 is built at run time (`texts/other_strings.md`) | the table is filled from received data, not from flash | an I-Bus capture of a radio or phone text with accents, or the emulator |
| 9 | 0x10 prefix on raw display-list addresses, the -75 offset in 0x0299FA, four partly decoded init blocks | `megatext_registers.md` | depends on item 1 | as item 1 |
| 10 | Meaning of the four 30-byte picture-profile sets | ids, defaults, RAM destinations (`helpers.md` 1.2) | the RAM destinations are not read by any code that names them | the TDA8376 register traffic per profile on the bench, or the emulator |
| 11 | I-Bus command meanings beyond what the handlers show | handler code (`ibus_commands.md`) | names of BMW messages are a convention outside the firmware | the BMW I-Bus message tables, or captures in the car |

None of these blocks the patch work in `GOALS.md` (P1-P4): items 3, 4 and 6 must be measured before P2 and P4 are written to a module, and item 7 before any flash write.
