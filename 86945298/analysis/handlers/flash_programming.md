# 86945298 SW12: flash programming over diagnosis

Source: `../full.asm`. **Fact** = read from the listing, **(guess)** = interpretation. **Nothing here has been run on the module.** Do not send jobs 0x11, 0x07 (after 0x11) or 0x1C to it on the strength of this note: the address arithmetic of the target area is not settled (section 4).

## 1. No separate loader

Unlike SW11 (job 0x11 jumps into a RAM loader with its own command set), SW12 programs its flash from the running application: the diagnosis handler switches into a programming session and the flash drivers are copied into internal RAM (0xF60E, 0x200 bytes) and run from there while the flash is in command mode.

## 2. Entering the session: job 0x11 (0x08627E)

- Sets RAM 0xC08068 = 1.
- Sends message 0x197 to the task whose mailbox id is at page 0x302 offset 0x28C9 (**(guess)**: tells the other tasks to stop using the flash / SDRAM copy).
- Replies `ED 03 <src> A0`.
- Sets the diagnosis handler's session flag ([R0+0x2C] = 1).

## 3. Writing: job 0x07 in the session (0x09D8C8)

With the session flag set, job 07 goes to `0x09D8C8` instead of the EEPROM write (`eeprom.md` section 5). Request bytes (req[i] = byte i of the received frame):

| Byte | Use |
|---|---|
| 5 | bank offset, added to the base in RAM 0xC080D5 (2 after job 0x11's first write) |
| 6, 7 | address bits 15-8, 7-0 |
| 8 | count (must be even; odd counts set error bit 1) |
| 9... | data |

Special case: count 2 with bytes 6, 7 and 9 zero sets the base 0xC080D5 = byte 10 (bank select). Target segment = base + byte 5, with 0x0F added in the driver call; a target above segment 0x11 sets error bit 2. The data is copied to a buffer (`0x04FFE8`) and written as words by `0x0983DA`, which loads the program driver into internal RAM (`0x0986BC` for SST-style chips, `0x098582` for AMD-style, chosen by `0x098BEA`), sets REDIR1 (0xF1CA) for the segment-0xFF command window, and programs. The running byte count is kept in 0xC080CC/CE. Reply `ED 03 3F A0` (or an error status).

## 4. Erasing

`0x09D56E` erases a range built from segment 0x11 and a count of 0xF (**(guess)**: 15 sectors of 64 KB from CPU 0x110000, the same 960 KB the boot fallback copies into SDRAM, `boot_memory_interrupts.md` section 2). The erase drivers (`0x0989B2`, `0x098A84`) are loaded into internal RAM by `0x0987E0`. Callers:

| Caller | Reached from |
|---|---|
| `0x09D8AE` | diagnostic job 0x1C, one sub-job (label 0x08879C) |
| `0x09D7A6` | the end of the programming write (`0x09D8C8`) |
| `0x09D6C2` | `0x09CDB4`, called from the start-up timer set-up (0x022FA8): an erase-related step at every start, condition not traced |

**Settled since (`patching.md` section 1):** the write target is `tester address + 0x0F0000`, an update slot from CPU 0x110000 in a second megabyte that this board does not have. Earlier note: where the target area really is. On this 1 MB board CPU 0x110000 and up reads FF over diagnosis, and the SDA 6000 mapping (CPU 0x018000+ = static memory 0x008000+, `boot_memory_interrupts.md` section 1) puts CPU 0x110000 at static address 0x100000, past the end of a 1 MB flash. Either the design expects a second 1 MB (a larger flash or a second device, the "S2" chip select of the SDA 6000), or the segment arithmetic in section 3 is mis-read. Until that is settled, an update through this path cannot be predicted to land anywhere useful, or harmless.

## 5. Flash chip identification (0x098BEA)

Runs one of two autoselect routines from internal RAM (`0x098CC8` with the `555 / 2AA` command addresses, `0x098D5E` with `5555 / 2AAA`) and compares the manufacturer code with **0xBF (SST)**: SST sets 0xC081DE = 1 (SST-style program driver), anything else uses the AMD-style driver. 0xC081DF = 1 marks the chip as identified. So the board may carry an AMD Am29F800B-class part or an SST part; the boot driver's 19-sector loop fits the Am29F800BB.

## 6. Recovery

The boot code checks for the image marker `03 30 32 31` before starting the application, and has a fallback that runs an image from the second area (`boot_memory_interrupts.md` section 2). The boot segment 0x000000-0x007FFF holds its own flash driver. Whether a failed update leaves a module that still starts depends on which sectors the update erases; with the target area unsettled this is **not known**.
