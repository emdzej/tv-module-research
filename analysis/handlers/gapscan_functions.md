# Gapscan functions with no support ("evidence none") and the 0x02BB1A variable callers

Source: `full.asm`, `heuristic_review.txt`, `dump-1.bin`. Addresses are logical (24-bit). **fact** = read from the listing or the dump bytes; **guess** = inference. Conventions as in `DISASSEMBLY.md` sections 3-8 (DPP pages, far data pointers `off16, page16`).

## 1. Result in short

None of the 23 is data. All 23 are real code bytes, but **only 2 are real function entries** (020EE8, 003000). The other 19 are artefacts of how the gapscan pass cut the bytes:

| Class | Count | Addresses |
|---|---|---|
| A. Stub of a `JMPI` jump table (9 aligned stubs, 3 start 2 bytes into a stub: 030B5E, 030B6E, 03A40A) | 12 | 030B58 030B5E 030B6E 031B36 0391B8 03927A 03945E 03A3F8 03A40A 03A41C 03C43C 03D440 |
| B. Starts 2 bytes inside the operand of a `CALLS` that belongs to a real tiny function (the real function is missing from `full.asm`; the decode then realigns on the next real instruction) | 7 | 02DF58 02DF7C 0338A4 0342B0 03AFFC 03C70A 03F42C |
| C. Real function, but not reachable by a direct call | 2 | 020EE8 (timer callback registered by immediates), 003000 (unused 32-bit multiply library routine) |
| D. Tail or continuation of another function | 2 | 000E00 (epilogue of the RAM loader's main routine, listed at the flash address instead of the RAM address), 037B00 (straight-line continuation of 037A96) |

(12 + 7 + 2 + 2 = 23.) Section 13 of `DISASSEMBLY.md` is updated accordingly.

Method for each address: raw bytes around it, the previous function's last instruction, a search of `full.asm` for `CALLS/JMP*` to it, a search of the dump for the far pointer `off16, seg16`, a search for the two-immediate pattern `MOV R8,#off; MOV R9,#seg` (code pointers handed to the callback scheduler), and the `JMPI` sites (`9c04`) in `full.asm`.

## 2. Class A: `JMPI` stub tables (12 addresses, 8 tables)

Each `JMPI cc_UC,[R4]` is preceded by `R4 = index * stride + table`, with the table starting 2 bytes after the `JMPI` (fact). The addresses in the heuristic list are exactly those table starts or the middle of a stub. The case bodies the stubs jump to **are** all decoded in `full.asm` (every target below was checked), only the stubs themselves are partly missing (030B5C, 030B60, 030B64, 030B6C, 03A408, 03A414, 03A418 are not instruction starts in the listing). They are real, they are not functions.

| Table (JMPI at) | Stride, entries | Selector | Case targets (index: target) | Enclosing function | Heuristic address = |
|---|---|---|---|---|---|
| 0x030B56 | 4 (JMPA), 7 | RAM 0x85EA (< 7) | 0-2: 030B74, 3-5: 030BAE, 6: 030BE0 | 030B16 (referenced by data pointer 0x192FE, inside the descriptor of screen id 0x08 at 0x192F0, fact) | 030B58 = stub 0; 030B5E = stub 1 + 2; 030B6E = stub 5 + 2 |
| 0x031B34 | 2 (JMPR), 7 | RAM 0xFCE2 (< 7) | 0: 031B62, 1: 031B44, 2: 031B5A, 3: 031B52, 4-6: 031B4C | 031B10 (pointer 0x375B6, fact) | 031B36 = stub 0 |
| 0x0391B6 | 2 (JMPR), 10 | `R14 & 0xF` (< 0xA) | 391CC 391D4 391FA 391DC 391E0 391E4 391E8 391EC 391F0 391F8 | 038EB8 | 0391B8 = stub 0 |
| 0x039278 | 2 (JMPR), 12 | `R14 & 0xF` (< 0xC) | 39292 3929A 392A2 392AA 392D4 392B2 392B6 392BA 392BE 392C2 392CA 392CE | 038EB8 | 03927A = stub 0 |
| 0x03945C | 4 (JMPA), 9 | `(R14 & 0xF) - 2` (< 9) | 39482 394CC 39516 39538 396C0 396E2 39704 39732 3977A | 038EB8 | 03945E = stub 0 |
| 0x03A3F6 | 4 (JMPA), 11 | `R15 & 0x1F` (< 0xB) | 0: 3A424, 1-4: 3A4AC, 5: 3A524, 6-7: 3A64C, 8: 3A804, 9: 3A6F4, 10: 3A77C | 03A374 | 03A3F8 = stub 0; 03A40A = stub 4 + 2; 03A41C = stub 9 |
| 0x03C43A | 2 (JMPR), 7 | `RAM[0xD192+i] + 0x60` (< 7) | 3C44A 3C46A 3C48A 3C4AA 3C45A 3C47A 3C49A | 03C41C | 03C43C = stub 0 |
| 0x03D43E | 4 (JMPA), 7 | `R15` (< 7) | 0: 03D45C, 1-6: 03D544 | 03D3A4 | 03D440 = stub 0 |

Roles of the enclosing functions (the stub tables inherit them):

| Function | Role | Evidence | Confidence |
|---|---|---|---|
| 038EB8 | Handler of the I-Bus event record `68 23 -> 03:8EB8` (SRC 0x68, CMD 0x23) at 0x19C9C. 746 instructions, one caller (0x039904). Reads `rx_peek(3,4,5)`, tests data0 for 0x62, masks it with 0xE0, then dispatches on the low nibble of data0 through the three tables above. | record in the 6-byte event table (0x19C96...); the same table has `68 21`, `68 24`, `68 36`, `68 37`, `68 46`, `68 02`, `68 A5`, `F0 47` records | fact for "handler of SRC 0x68 CMD 0x23"; guess that SRC 0x68 is the radio and the cases are display modes (0x23 = text update) |
| 03A374 | Handler of `68 A5 -> 03:A374` (0x19CC4). Copies 6 bytes from RAM 0x8612, requires `req[4]` in {0x60, 0x61, 0x62}, then dispatches on `R15 & 0x1F`, 11 field numbers. | record at 0x19CC2 (fact), the 0x60-0x62 test (fact) | fact for the dispatch; guess that it is the "screen text with field number" frame |
| 03D3A4 | Handler of `C8 A5 -> 03:D3A4` (0x1C088, SRC 0xC8). Same shape: copies 6 bytes from 0x8670, `req[4]` tests (0xF1, 0xF2, ...), dispatches on a 0..6 value. | record at 0x1C088 (fact) | fact for the dispatch; guess that 0xC8 is the telephone (the text tables mention TELEPHONE and DIRECTORY) |
| 03C41C | **Character translation of a text buffer.** Loops i = 0..0x25 over RAM 0xD192+i (page 3 offset 0x1192) and replaces display codes 0xA0-0xA6 by Latin-1 codes: 0xA0 -> 0xDF, 0xA1 -> 0xC4, 0xA2 -> 0xD6, 0xA3 -> 0xDC, 0xA4 -> 0xE4, 0xA5 -> 0xF6, 0xA6 -> 0xFC (the case bodies at 3C44A-3C4B4 store these constants). | read from the listing | fact for the mapping; guess that these are the BMW text codes for sharp s and the German umlauts (the Latin-1 values are the ones for ss, A, O, U, a, o, u with umlaut). Called once, from 0x03C4DA. |
| 030B16 | State machine over RAM 0x85EA (state 0-6) and 0x85F0/0x85EF (sub-step and counter) that builds frames on the stack and sends them with `0x02CCEC` (`send_3B_frame`), using templates in page 6 such as `05 6A 34 96 23 00` (0x197A2) and `05 6A 34 96 03 00` (0x1979C) and value ramps `01 03 05 07 05 03 01` (0x198B3), `21 23 25 27 25 23 21` (0x198BA), `20 22 24 26 28 2A 28 26 24 22` (0x1988C). It copies 5 bytes from 0x85E2 and 3 words from 0x85D2 to its stack frame on entry. | listing | fact for the mechanics; guess: frames of the form LEN, DST 0x6A, CMD 0x34, 0x96/0x16 + level look like an audio-processor (DSP) level or equalizer display being stepped through; the screen is id 0x08 (descriptor at 0x192F0) |
| 031B10 | Short key/event step: copies 5 bytes from 0x85D8 to the stack, maps `RAM 0xFCE2` (screen class 0-6) to the next state in 0x85EA (class n gives state n for 1-6; class 0 calls 0x02C262 and `0x02BBD4(8)`), adds the state to byte 3 of the stack frame, sends it with `0x02CCEC`, calls 0x0312F6 and `0x02BBD4(8)`. Pointer in the handler table 0x375B6. | listing | fact for the mapping; guess for the purpose |

The three stub tables inside 038EB8 are selected by the blocks of that function (`data0 & 0xE0` = 0x00, 0x80, 0xE0, ...); I did not read every case body, so the meaning of the individual cases is not decoded.

## 3. Class B: mid-instruction starts (7 addresses)

In each case the bytes in front of the address are a complete tiny function whose `CALLS` operand the gapscan start cut in half. The heuristic function therefore decodes the operand bytes as a bogus instruction (it often swallows the `RETS` too), then realigns on the next real instruction. All the real functions here were already listed as real in `handlers/peripherals.md` section 7 (0x02DF52, 0x02DF78, 0x0338A0, 0x0342AE, 0x03AFF6, 0x03C704, 0x03F426), but **they are missing from `full.asm`** because the heuristic start was accepted first. The real functions are fact (dump bytes and data pointers).

| Heuristic addr | Bogus decode | Real code (fact) | Role | Confidence |
|---|---|---|---|---|
| 02DF58 | `BFLDH SSCEIC` = operand `1A BB` + `DB 00` | **02DF52** `MOV R8,#0x28; CALLS 0x02BB1A; RETS` (pointer 0x3743A). Then **02DF5C** (pointer 0x3743E): `R4 = RAM[0xFCE2]; RL5 = byte at page 3 offset 0x0C0A + R4 (RAM 0xCC0A+i); if RL5 == 0x29 then BCLR 0xFD0A.5; R8 = RL5; CALLS 0x02BB1A; RETS`. | 02DF52: "go to TV screen 0x28" event handler. 02DF5C: "switch to the screen recorded for the current screen class" (see section 5, caller 5). | fact for code; guess for names |
| 02DF7C | same operand | **02DF78** `MOV R8,#0xA; CALLS 0x02BB1A; RETS` (pointer 0x3744E). Then **02DF80** (pointer 0x37442): `MOVB 0x8639,#7; CALLS 0x02BBD4(7); CALLS 0x02C1EC; CALLS 0x02CD78(0x3B, 0xF0, 0x02, 1)`. | 02DF78: "go to screen 0x0A" handler. 02DF80: "set 0x8639 = 7, show screen 7, send the 4F-style frame to 0xF0 (BMBT)". The handlers sit in the 6-byte-slot table 0x37432-0x37460 (pointers 02:DF52, 02:DF5C, 02:DF80, 02:C262, 02:DFA2, 02:DF78). | fact for code; guess for roles |
| 0338A4 | `MOV R11,[R11+#0xDB]` = operand `D4 BB` + `DB 00` | **0338A0** `MOV R8,#0xC; CALLS 0x02BBD4; RETS` (pointer 0x0376CC). | "show screen 0x0C" handler | fact / guess |
| 0342B0 | `ADDCB DPP0,0x02DA` then `MOV R11,...` | **0342AE** `MOV R8,#0x13; CALLS 0x02BBD4; RETS` (pointer 0x03777A). | "show screen 0x13" handler | fact / guess |
| 03AFFC | `MOVBZ CC7IC,#0xDB` = operand `C2 C3` + `DB 00` | **03AFF6** `CALLS 0x03B058; CALLS 0x03C3C2; RETS` (pointers 0x03785C, 0x0378DC). Real code resumes at **03B000**: `MOVB 0xD7DD,#0x42; MOVB 0xD7DE,#2; MOVB 0xD7DF,#0xA; CALLS 0x03B42A; RETS` (RAM 0xD7DD-0xD7DF through page 3). | 03B000 stores three constant bytes and calls 0x03B42A. Purpose unknown. | fact for code; role unknown |
| 03C70A | `SCXT CC9IC,#0xDB` = operand `D6 C5` + `DB 00` | **03C704** `MOVBZ R8,0x868F; CALLS 0x03C5D6; RETS` (pointer 0x01C690 in a 6-byte record `C8 C0 04 C7 03 00`). Real code resumes at **03C70E**: `R10=0x9F4, R11=7, R8=0x11BA, R9=3; CALLS 0x01FF30; R8=0x17; CALLS 0x03B702; RETS`. | 03C704: record handler for SRC 0xC8 CMD 0xC0. 03C70E: draws something (0x01FF30 with a string pointer in page 3 offset 0x11BA) and calls 0x03B702(0x17). | fact for code; guess for roles |
| 03F42C | `MOV R11,[R11+#0xDB]` = operand `D4 BB` + `DB 00` | **03F426** `MOV R8,#0x1E; CALLS 0x02BBD4; RETS` (no pointer found: `peripherals.md` calls it probably real, unreferenced). Real code resumes at **03F430**: `SUB R0,#6; copy 5 bytes from RAM 0x86BC to the stack; MOVB [R0+1],0xFCE2; ...` | 03F426: "show screen 0x1E". 03F430 is a function with a prologue (5-byte frame copy, same idiom as 030B16 and 031B10). | fact for code; role unknown for 03F430 |

Consequence for `full.asm`: **two direct callers of 0x02BB1A are missing**, which is why the listing shows 35 `CALLS 0x02:0xBB1A` and `helpers.md` says 37. The dump has `DA 02 1A BB` at 37 places; the two missing are 0x02DF56 (R8 = 0x28) and 0x02DF7A (R8 = 0x0A).

## 4. Classes C and D

| Addr | Verdict | Evidence | Role | Confidence |
|---|---|---|---|---|
| 000E00 | (d) real code in the wrong address space. The RAM-loader image (flash 0x600-0x20FF) runs at 0xC500, so flash 0xE00 is RAM 0xCD00. The bytes `ADD R0,#0x10A; POP R15; POP R14; POP R13; RET` are the **epilogue of the loader's main routine**, in the 12 bytes between `JMPA 0x00C618` at 0xCCFC and `loader_flash_erase` at 0xCD0C. The prologue at 0xC606 is `ADD R0,#0xFEF6` (= -0x10A), so the frame size matches. | RAM listing 00CCFC-00CD0C has a 12-byte hole; no jump into it, because the main routine loops forever through 0xC618 | Dead compiler epilogue. Not a function. The same applies to 0x0010A6: it is the duplicate decode of 0xCFA6. | fact |
| 003000 | (c) real function, unused. `MULU` sequence computing the low 32 bits of `(R5:R4) * (R7:R6)` into `R5:R4`: `R5 = lo(R5*R6) + lo(R7*R4) + hi(R4*R6)`, `R4 = lo(R4*R6)`. It sits in the compiler runtime at the start of the page (3018 is a 32-bit unsigned division, 30AA a signed one, 30E0 the far-call trampoline, 30E6 a far-pointer helper). | no `CALLS 0x3000` anywhere (checked in the raw bytes: no `DA 00 00 30`), no pointer. 0x3018 and 0x30AA have one caller each. | 32-bit multiply library routine, linked but never used. | fact for what it computes; fact that nothing references it |
| 020EE8 | (c) real function, **timer callback**. Registered by `020AEC: R10=5, R11=9, R8=0xEE8, R9=2, CALLS 0x01EEF0`. Body: `if RAM 0xBD44 != 2 { CALLS 0x020C8E; R8=0xEE8,R9=2; CALLS 0x01EF98 (cancel) }; RETS`. So it polls until the video mode byte 0xBD44 is not 2, runs 0x020C8E once and removes itself. 0x01EEF0/0x01EF98 are the register/cancel pair for the second callback table at 0xC726. | the two-immediate pattern at 020AEC and 020EF4 (fact); a second registration `R8=0x136E` (020ED2) is a different callback | A deferred "refresh after the mode settles" callback. 0x020C8E picks a 13-byte record (index `RAM 0xFCCA`) from the table at 0x848A, loads a code pointer from the table at 0x8486 and calls it through the 0x30E0 trampoline, then calls 0x01F062(2), 0x01F062(4), 0x020B34 and 0x02177A(4, 0x16, 0x25). | fact for the callback mechanism; guess for the purpose |
| 037B00 | (d) continuation. The bytes before it are `MOV R10,#0; EXTP #6,#2; MOV R9,0x1AEE; MOV R8,0x1AEC` of function 037A96 (not a return), so `CALLS 0x03DB78; JMPR 0x037B50` is the next two instructions of 037A96. The listing split 037A96 at 037AFF because the heuristic function claimed 037B00 first. 037B06 (also a heuristic start) is the target of the `JMPR` at 037AB4 in the same function. | straight-line flow (fact) | Part of a screen-0x26 routine (it first requires `0x851F == 0x26`; `0x03DB78` is the string writer `i2cB_write_long` per `hardware_layer.md`). | fact for the continuation; guess for the role |

## 5. The variable-argument callers of 0x02BB1A

`0x02BB1A(R8 = screen code)` (see `helpers.md` 1.7). There are **37** raw callers (`DA 02 1A BB` at 37 places): 31 pass a constant, **6 pass a variable**. The earlier note counted "nine"; I can only find the six below (five RAM bytes and one register). Constants: 0x0D x13, 0x28 x8, 0x29 x8, 0x26 x1 (037F70), 0x0A x1 (02DF7A, hidden).

**Screen codes.** The table of screen descriptors at flash 0x13906 (38 far data pointers, ids 0x00-0x26, each descriptor's id at +4) covers 0x00-0x26. 0x27, 0x28 and 0x29 are not in it (0x27 appears as a "none/idle" value, 0x28 and 0x29 as the two TV screens, `0x02BB1A` special cases, fact). `0x02BBD4(id)` (the default path of 0x02BB1A) stores the id in 0x851F (current screen) and saves the previous one in a stack-like slot, so every value below is a value of 0x851F or a constant.

The shared decision tree (it appears in 0x02D9BE, 0x037FA2, 0x03CE2A, 0x03D918) on a saved screen id `v`:

- `v` in {0, 1, 2, 4, 5, 0x0E, 0x0F, 0x11, 0x12, 0x24, 0x25}: group A (the "plain" screens).
- `v` = 0x10 or 7: special (7 sends the 0x3B frame `0x02CD78(0x3B,0xF0,2,1)` first).
- `v` = 0x28 or 0x29: re-enter the TV screen with `BB1A(0x0D)` then `BB1A(v)` (with `0xFD0A.3` set around the first call).
- every other `v`: default.

| # | Call site | Variable | Writers of the variable (all stores found in `full.asm`) | Values that reach the call | Confidence |
|---|---|---|---|---|---|
| 1 | 0x02D9C2 (R8 loaded at 02D9BE) | RAM 0x8514, "screen to return to" (guess) | 0x0D (02D27C, 02DA0A, 038D9C, 038DAE, 03CA2C); copy of 0x863D when `0x851F == 0x26` (02D8E2); copy of 0x851F otherwise (02D8EC); 0x28 when `0xBD44 == 2` (02D904); copy of 0x8639 (039FE8) | `v` in {0, 1, 2, 4, 5, 0x0E, 0x0F, 0x11, 0x12, 0x24, 0x25} only (the switch at 02D984-02D9BC sends every other value elsewhere: 0x28 and 0x29 take the 0x0D-then-v path, 7 sends the frame, 0x10 and all others call `0x02BBD4(v)` directly, not 0x02BB1A). After the call it sends `0x02CCEC` with the frame at 0x13A2A (R8 = 0x3A2A, page 4) and clears `0xFD08.14`. | switch: fact; meaning "return to previous screen after an overlay": guess |
| 2 | 0x02DF72 (R8 = RL5) | RL5 = `RAM[0xCC0A + RAM[0xFCE2]]`, code in 02DF5C | RAM table 0xCC0A is a per-screen-class "screen id" slot, filled with 0x27 at 02DE4C-02DE5C and with the id word of the entered screen at 02E458 / 02E5CA. 0xFCE2 is the class (0-6 here, looked up from the RAM table 0xCBBA indexed by screen id, written at 02BD2E) | any screen id 0x00-0x26 stored by 02E458, or 0x27 (default). If the value is 0x29, `0xFD0A.5` is cleared first. Values are RAM-filled, so not recoverable from the flash alone. | the flow: fact; the value set: guess (RAM tables, not seen filled in the flash image) |
| 3 | 0x038048 (R8 at 038044) | RAM 0x863D, "screen before the 0x26 overlay" (guess) | copy of 0x851F (037F0A; taken when `rx_peek(5) & 0xC0 == 0`, `0xFD0A.5` is clear and `0xFD08.8` is set), 0x28 (037F50), argument R13 of 038CFA (038D10, any screen id), copy of 0x8639 (03A10C), 1 (03A168, 03A1DC), 0x24 (03A460, 03A498), 0x0D (03CA1E) | Inside the timer callback 037F7E (the callback that `0x02BB1A` code 0x28 and `0x02BBD4` cancel): group A values go to `0x038CFA`, not here. Reaching 038048: 7 (after the frame), 0x10 and every value outside group A, 0x28, 0x29: so {3, 6, 7, 8-0x0D, 0x10, 0x13-0x23, 0x26, 0x27} among the stored values. | fact for the structure; the value set is derived from the store list (guess for completeness) |
| 4 | 0x03A118 (R8 at 03A114) | RAM 0x8639 | 0x0D (02D276, 02D588, 0305AC, 0306CA, 030702, 03805C, 038DF6, 038E68, 03A0E4, 03CA3A); 0x851F (02CBFE); 0x8514 (02D974, 038DB8); 7 (02DF82); 0x29 (038D8C); 0x8643 (038DC8); self copy (038DE2) | Executed when `0x851F - 0x1E` is not in 0..2 and `0x851F != 0x26` (03A0E8-03A0F8). Value is 0x0D, 7, 0x29 or an earlier screen id. If `0x851F == 0x26` the value goes to 0x863D instead (03A108-03A10C). | fact for the condition; value set: guess |
| 5 | 0x03CE64 (R8 at 03CE60) | RAM 0x8691 | 0x8514 (03CB3E), 0x28 / 0x29 chosen by `0xFD44 == 2` (03CB58, 03CB62), R15 (a screen id handed in, 03CB46, 03CB70 and the matching stores at 03CC1C-03CCE4), 0x27 (03CE6C, reset after the call) | If `0x8691 == 0x27` it calls `0x02BBD4(0x0D)` instead and returns. Otherwise `BB1A(0x8691)`; for group A values it first sends `0x02CCEC` with the frame at 0x1CC45 (R8 = 0xC45, page 7) and clears `0xFD08.14`. Value = R15 (any id), 0x8514, 0x28 or 0x29. | fact for the flow |
| 6 | 0x03D952 (R8 at 03D94E) | RAM 0x869B | 0x8514 (03D828), 0x28 / 0x29 (03D846, 03D850), copy of 0x8691 (03D85A), R13 (a screen id handed in, 03D834, 03D862, 03D878), 0x0D (02D282) | Guarded by `0x869D == 1` and a change test of 0x86A5. Same group-A frame (`0x02CCEC` with the frame at 0x1CC45 (R8 = 0xC45, page 7), clear `0xFD08.14`), then `BB1A(0x869B)` and `0x869D = 0`. Value = R13 (any id), 0x8514, 0x8691, 0x28 or 0x29. | fact for the flow |

Summary of the value ranges (fact for the code, guess for the semantics): every variable argument is a screen id from the set 0x00-0x29 (never above 0x29: all stores found are constants up to 0x29 or copies of 0x851F, 0x8514, 0x8639, 0x8643, 0x8691, 0x863D). The pattern in callers 1, 3, 5, 6 is the same: a saved screen id is replayed through 0x02BB1A after an overlay (screen 0x26 and the 0x27 state) ends, with the TV screens 0x28/0x29 re-entered through `BB1A(0x0D)` first. The saved ids are produced from 0x851F, so the effective set is the set of ids that the menus (0x02D8xx-0x02E1xx, 0x0344xx, 0x037Fxx, 0x03A0xx, 0x03CAxx, 0x03D8xx) switch to. Limits: I enumerated the stores that name these addresses directly. A store through a pointer register or an indexed write would not show up in `grep`; I saw none.

## 6. What stays open

- The meaning of the individual cases of the three tables inside 038EB8 (data0 & 0xF of a radio text frame) and the two A5 handlers (03A374, 03D3A4) is not decoded.
- 030B16 sends frames with DST 0x6A, CMD 0x34; the 0x6A = DSP reading is a guess from the usual BMW address table and the shape of the frames. The screen id 0x08 descriptor (0x192F0) was not tied to its text.
- Which function pointer fills the table 0xCC0A (caller 2) at run time.
- 03B000 (three constants to RAM 0xD7DD-0xD7DF then 0x03B42A) and 03F430 are unnamed.
- Because `full.asm` is generated by `tools/analyze.py` (not edited here), the missing real functions 02DF52, 02DF78, 0338A0, 0342AE, 03AFF6, 03C704, 03F426 stay absent from the listing until the gapscan accepts a start at the real address first (denying the seven bogus starts would be enough; I did not change any tool or listing).
