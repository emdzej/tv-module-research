# Draft patch P4 v0 for 86945298 HW02 SW12: keep the current audio source

**Status: draft, not applied, not tested.** Needs a working write route (the bootstrap loader, `../analysis/handlers/patching.md`) and should be tried in an emulator or on the bench first.

## What it does

The module never asks the radio for TV sound (`3B 05 68 4E 01 ..`) any more; the radio keeps its current source when the TV screen opens. If the driver chooses TV as the source on the radio, the radio switches itself (it sends `68 .. .. 4E 01` and the module follows it, `../analysis/handlers/ibus.md` section 3). Other requests (navigation announcement, radio) are unchanged. No option byte in v0: always active.

## Where (from the disassembly)

- The only normal request is the `sound` task's `CALLS 0x09:0x79DC` at **CPU 0x09BEBC**, with the requested source in R8 (loaded from RAM 0xC14037 just before). `0x0979DC` sends `3B 05 68 4E <R8> ..` when R8 differs from the last source sent (0xC13950).
- The other caller (CMD 0x02 handler at 0x06E454) re-sends the last source actually sent; since TV is never sent after the patch, it cannot re-request TV. No change needed there.

## Bytes

CPU address = file offset in `../flash.bin`; physical flash offset = CPU address - 0x10000 (above 0x18000).

| What | CPU | Physical | Sector (Am29F800BB) | Old | New |
|---|---|---|---|---|---|
| cave | 0x018000-0x018009 | 0x008000-0x008009 | SA3 (0x008000-0x00FFFF, blank) | `FF` x 10 | `48 81 3D 01 DB 00 FA 09 DC 79` |
| hook | 0x09BEBC-0x09BEBF | 0x08BEBC-0x08BEBF | SA11 (0x080000-0x08FFFF) | `DA 09 DC 79` | `DA 01 00 80` |

Cave, as disassembled with c166dis:

```
018000  4881       CMP     R8, #1          ; source = TV?
018002  3d01       JMPR    cc_NZ, 0x018006
018004  db00       RETS                    ; yes: do not ask the radio
018006  fa09dc79   JMPS    0x09:0x79DC     ; no: the original request
```

Hook: `09BEBC  da010080  CALLS 0x01:0x8000`.

## Writing it

- The cave goes into the blank sector SA3: program only, no erase.
- The hook is **not clear-only** (`79` -> `80` needs bit 7 set), so sector SA11 has to be read, erased and rewritten with the one word changed. Read it twice first and compare.
- Untouched: the boot sectors, the image header and marker (0x020000-0x0200FF), the stub table (0x021000-0x0211FF), the version string (0x02FFF0) (`patching.md` section 5).
- Back to stock: rewrite SA11 with the original word (the cave can stay).

## Execution

The module runs its application from an SDRAM copy that the boot code makes at every start (REDIR = 0x4004, `../analysis/handlers/boot_memory_interrupts.md` section 2). So a hook written to flash takes effect at the next start. The cave at CPU 0x018000 lies below the redirected range (which starts at CPU 0x020000) and is fetched from flash sector SA3 directly; check that on the bench, since it is the one part of the patch outside the copied image.

## Open before use

- Confirm that CPU 0x018000 executes from flash SA3 (the mapping says CPU 0x018000-0x01FFFF = static 0x008000-0x00FFFF; not yet seen running).
- Test the TV screen, the AV screen and a navigation announcement with the radio on.
